"""Claude chats run by the workbench: each is a `claude -p` process in stream-json mode whose permission prompts
and questions come to the page (--permission-prompt-tool stdio). Chats are saved Claude Code sessions, so a chat
whose process ended picks up again with --resume.

Every chat keeps its own event log (chats/<id>.events.jsonl), which is what the page draws from. What Claude is
writing or thinking right now (--include-partial-messages) is kept apart as `live`, never saved: the finished block
arrives as a normal event a moment later."""

import glob
import json
import os
import re
import shlex
import shutil
import subprocess
import threading
import tempfile
import time
import uuid

import wb_scopes

PERMISSION_MODES = ('default', 'manual', 'acceptEdits', 'auto', 'plan')
CLAUDE_PROJECTS = os.path.expanduser('~/.claude/projects')
TOOL_RESULT_LIMIT = 4000
TOOL_INPUT_LIMIT = 20000
STRIPPED_ENV_PREFIXES = ('CLAUDE_CODE_', 'CLAUDE_PLUGIN_', 'CLAUDECODE', 'CLAUDE_PROJECT_DIR', 'CLAUDE_PID')
# Answering colleagues on GitLab is the user's alone. A scope's `gitlab` (wb_scopes) says how its chats may use it:
# 'kept' (ticket chats) can't post, resolve, approve or edit there: glab is blocked whole (Workbench gives them the
# ticket itself), and they run with an empty glab config and no GitLab token in their environment, so a command that
# slips past the rules (bash -c, curl) has no sign-in to use. 'asks' (general chats) may use glab (filing a ticket from
# an investigation, say), but every call asks you, whatever the permission mode, and can't be allowed for good. 'mrs'
# (ticket chats) is 'asks' except that reading (a ticket, an MR, a GET through glab api) and creating and managing merge
# requests go through without asking; commenting, approving and merging still ask.
GITLAB_TOOLS = ('Bash(glab:*)', 'Bash(/opt/homebrew/bin/glab:*)', 'Bash(/usr/local/bin/glab:*)', 'mcp__gitlab')
GITLAB_TOKEN_ENV = ('GITLAB_TOKEN', 'GITLAB_ACCESS_TOKEN', 'GITLAB_PRIVATE_TOKEN', 'OAUTH_TOKEN', 'GLAB_')
NO_GLAB_CONFIG = os.path.join(tempfile.gettempdir(), 'workbench-no-glab')
UNSIGNED = {'attribution': {'commit': '', 'pr': ''}, 'includeCoAuthoredBy': False}  # no chat puts its name under a commit or merge request
ALWAYS_ASK_GITLAB = {'permissions': {'ask': list(GITLAB_TOOLS)}}
GLAB_UNASKED = {'issue': {'view', 'list', 'show'}, 'repo': {'view'}, 'release': {'view', 'list'}, 'label': {'list'},
                'ci': {'status', 'list', 'get', 'trace'}, 'auth': {'status'},
                'mr': {'view', 'list', 'diff', 'show', 'create', 'new', 'update', 'checkout', 'rebase', 'close', 'reopen'}}
GLAB_API_WRITES = {'-f', '-F', '--field', '--raw-field', '--input'}
MCP_GITLAB_READ = re.compile(r'^mcp__gitlab__(get|list|search)_')
# Anything that could chain, redirect or substitute a second command makes a call more than the one glab command.
SHELL_MARKS = re.compile(r'[;&|<>`$()\n\\]')



def _without_gitlab_sign_in(env):
    os.makedirs(NO_GLAB_CONFIG, exist_ok=True)
    env = {k: v for k, v in env.items() if not k.startswith(GITLAB_TOKEN_ENV)}
    env['GLAB_CONFIG_DIR'] = NO_GLAB_CONFIG
    return env


def _is_gitlab_call(request):
    name = request.get('tool_name') or ''
    command = ((request.get('input') or {}).get('command') or '') if name == 'Bash' else ''
    return name.startswith('mcp__gitlab') or 'glab' in command


def _is_unasked_gitlab_call(request):
    """Whether an 'mrs' chat may make a GitLab call without asking: one plain glab command from GLAB_UNASKED, `glab api`
    without a method other than GET or any fields, or a GitLab MCP get/list/search tool. Anything unsure asks."""
    name = request.get('tool_name') or ''
    if name.startswith('mcp__gitlab'):
        return bool(MCP_GITLAB_READ.match(name))
    command = ((request.get('input') or {}).get('command') or '') if name == 'Bash' else ''
    if not command or SHELL_MARKS.search(command):
        return False
    try:
        words = shlex.split(command)
    except ValueError:
        return False
    if not words or os.path.basename(words[0]) != 'glab':
        return False
    plain = [word for word in words[1:] if not word.startswith('-')]
    if plain[:1] == ['api']:
        return _is_api_get(words[1:])
    return len(plain) >= 2 and plain[1] in GLAB_UNASKED.get(plain[0], ())


def _is_api_get(words):
    for index, word in enumerate(words):
        flag = word.split('=', 1)[0]
        if flag in GLAB_API_WRITES or (flag[:2] in ('-f', '-F') and len(flag) > 2):
            return False
        if flag in ('-X', '--method'):
            method = word.split('=', 1)[1] if '=' in word else (words[index + 1] if index + 1 < len(words) else '')
            if method.upper() != 'GET':
                return False
        elif flag.startswith('-X') and flag[2:].upper() != 'GET':
            return False
    return True


def _trim(text, limit):
    text = text if isinstance(text, str) else json.dumps(text)
    return text if len(text) <= limit else text[:limit] + f'\n… ({len(text) - limit} more characters)'


def _trim_input(value):
    """A tool's input for the page, each long string cut down (a Write's whole file, say)."""
    if isinstance(value, dict):
        return {key: _trim_input(item) for key, item in value.items()}
    if isinstance(value, list):
        return [_trim_input(item) for item in value]
    if isinstance(value, str):
        return _trim(value, TOOL_INPUT_LIMIT)
    return value


def _tool_result_text(content):
    if isinstance(content, str):
        return content
    if isinstance(content, list):
        return '\n'.join(part.get('text', '') for part in content if isinstance(part, dict) and part.get('type') == 'text')
    return ''


class Chat:
    def __init__(self, manager, meta):
        self.manager = manager
        self.meta = meta
        self.events = []
        self.process = None
        self.state = 'stopped'
        self.lock = threading.RLock()
        self.changed = threading.Condition(self.lock)
        self.pending = {}
        self.live = None
        self.live_version = 0
        self.removed = False
        self.turn_open = False
        # Held while a reply's start or end is noted, so a turn's start never runs before the last one's end is done.
        self.turn_lock = threading.Lock()
        self._load_events()

    # Fields

    @property
    def id(self):
        return self.meta['id']

    def _events_path(self):
        return os.path.join(self.manager.folder, f'{self.id}.events.jsonl')

    def _meta_path(self):
        return os.path.join(self.manager.folder, f'{self.id}.json')

    def _load_events(self):
        try:
            with open(self._events_path(), encoding='utf-8') as file:
                self.events = [json.loads(line) for line in file if line.strip()]
        except (OSError, ValueError):
            self.events = []
        for index, event in enumerate(self.events):
            event['seq'] = index + 1

        # A prompt still open when the workbench last stopped can no longer be answered: its process is gone.
        answered = {e.get('requestId') for e in self.events if e['kind'] == 'permission_answered'}
        unanswered = [e for e in self.events if e['kind'] == 'permission' and e['requestId'] not in answered]
        for event in unanswered:
            self.emit('permission_answered', requestId=event['requestId'], behavior='cancelled')

    def save_meta(self):
        with open(self._meta_path(), 'w', encoding='utf-8') as file:
            json.dump(self.meta, file)

    def summary(self):
        with self.lock:
            waiting = sum(1 for e in self.events if e['kind'] == 'permission') - sum(
                1 for e in self.events if e['kind'] == 'permission_answered')
            return {**self.meta, 'state': self.state, 'waiting': max(0, waiting), 'eventCount': len(self.events)}

    def last_at(self):
        """When anything last happened in the chat (its start, if nothing has)."""
        with self.lock:
            return self.events[-1]['at'] if self.events else self.meta['createdAt']

    def waiting_requests(self):
        """The permission prompts and questions waiting for you, with when each was asked."""
        with self.lock:
            asked = {e['requestId']: e for e in self.events if e['kind'] == 'permission'}
            return [{'requestId': request_id, 'tool': request.get('tool_name'), 'input': asked.get(request_id, {}).get('input'),
                     'description': request.get('description'), 'at': asked.get(request_id, {}).get('at')}
                    for request_id, request in self.pending.items()]

    def waiting_ms_since(self, since):
        """How long this chat waited on you (a prompt or question unanswered) since a moment, in milliseconds."""
        with self.lock:
            asked = {}
            total = 0
            now = int(time.time() * 1000)
            for event in self.events:
                if event['kind'] == 'permission':
                    asked[event['requestId']] = event['at']
                elif event['kind'] == 'permission_answered' and event['requestId'] in asked:
                    total += max(0, event['at'] - max(asked.pop(event['requestId']), since))
            total += sum(max(0, now - max(at, since)) for request_id, at in asked.items() if request_id in self.pending)
            return total

    # Events

    def emit(self, kind, **fields):
        with self.lock:
            event = {'seq': len(self.events) + 1, 'at': int(time.time() * 1000), 'kind': kind, **fields}
            self.events.append(event)
            if not self.removed:
                with open(self._events_path(), 'a', encoding='utf-8') as file:
                    file.write(json.dumps(event) + '\n')
            self.changed.notify_all()
        if kind == 'assistant':
            self.manager.on_assistant_text(self, fields.get('text', ''))
        return event

    def set_state(self, state):
        with self.lock:
            if self.state != state:
                self.state = state
                self.emit('state', state=state)

    def events_after(self, seq, live_version, wait_seconds):
        """Events after `seq` and, when it moved on from `live_version`, the block being written now (None when
        there is none). Waits up to wait_seconds for either."""
        with self.lock:
            if len(self.events) <= seq and self.live_version == live_version:
                self.changed.wait(wait_seconds)
            return self.events[seq:], self.live, self.live_version

    def set_live(self, live):
        with self.lock:
            self.live = live
            self.live_version += 1
            self.changed.notify_all()

    def _stream(self, event):
        """One piece of the reply being written: a text or thinking block starting, or more of it."""
        kind = event.get('type')
        if kind == 'content_block_start':
            block_type = (event.get('content_block') or {}).get('type')
            if block_type in ('text', 'thinking'):
                self.set_live({'type': block_type, 'text': ''})
        elif kind == 'content_block_delta' and self.live:
            delta = event.get('delta') or {}
            more = delta.get('text') if delta.get('type') == 'text_delta' else delta.get('thinking') if delta.get('type') == 'thinking_delta' else None
            if more:
                self.set_live({**self.live, 'text': self.live['text'] + more})

    # Process

    def _is_running(self):
        return self.process is not None and self.process.poll() is None

    def instructions(self):
        """Everything this chat is told on top of Claude Code's own prompt, as it would be told now (wb_scopes)."""
        return wb_scopes.instructions(self.meta, self.manager.scope_edits())

    def _start(self):
        args = [self.manager.find_claude(), '-p', '--input-format', 'stream-json', '--output-format', 'stream-json', '--verbose', '--include-partial-messages',
                '--permission-prompt-tool', 'stdio', '--permission-prompts', 'host',
                '--append-system-prompt', self.instructions(),
                '--name', self.meta['title']]
        gitlab = wb_scopes.spec(wb_scopes.name_of(self.meta)).get('gitlab')
        kept_from_gitlab = gitlab == 'kept'
        if kept_from_gitlab:
            args += ['--disallowedTools', *GITLAB_TOOLS]
        args += ['--settings', json.dumps({**UNSIGNED, **(ALWAYS_ASK_GITLAB if gitlab in ('asks', 'mrs') else {})})]
        for plugin in wb_scopes.spec(wb_scopes.name_of(self.meta)).get('plugins', []):
            args += ['--plugin-dir', plugin]
        args += ['--resume', self.id] if self.meta.get('started') else ['--session-id', self.id]
        if self.meta.get('mode', 'default') != 'default':
            args += ['--permission-mode', self.meta['mode']]

        env = {k: v for k, v in os.environ.items() if not k.startswith(STRIPPED_ENV_PREFIXES)}
        if kept_from_gitlab:
            env = _without_gitlab_sign_in(env)
        self.process = subprocess.Popen(args, cwd=self.meta['cwd'], env=env, stdin=subprocess.PIPE,
                                        stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True, encoding='utf-8',
                                        errors='replace', bufsize=1)
        self.meta['started'] = True
        self.save_meta()
        self.set_state('starting')
        self._write({'type': 'control_request', 'request_id': f'init-{uuid.uuid4()}', 'request': {'subtype': 'initialize'}})
        threading.Thread(target=self._read_output, args=(self.process,), daemon=True).start()
        threading.Thread(target=self._read_errors, args=(self.process,), daemon=True).start()

    def _write(self, message):
        try:
            self.process.stdin.write(json.dumps(message) + '\n')
            self.process.stdin.flush()
        except (OSError, ValueError):
            pass

    def _read_errors(self, process):
        tail = []
        for line in process.stderr:
            tail = (tail + [line.rstrip()])[-20:]
        process.wait()
        if process.returncode not in (0, None, -15) and tail:
            self.emit('notice', text='Claude stopped: ' + '\n'.join(tail)[-1500:], isError=True)

    def _read_output(self, process):
        for line in process.stdout:
            try:
                message = json.loads(line)
            except ValueError:
                continue
            try:
                self._handle(message)
            except Exception as error:  # one bad message must not end the chat
                self.emit('notice', text=f'Workbench could not read a message: {error}', isError=True)
        process.wait()
        with self.lock:
            if self.process is process:
                self.turn_open = False
                self._cancel_pending(list(self.pending))
                self.set_live(None)
                self.set_state('stopped')

    def _handle(self, message):
        kind = message.get('type')
        subtype = message.get('subtype')

        if kind == 'control_request':
            request = message.get('request') or {}
            if request.get('subtype') == 'can_use_tool':
                if self._unasked(request):
                    self._write({'type': 'control_response', 'response': {
                        'subtype': 'success', 'request_id': message['request_id'],
                        'response': {'behavior': 'allow', 'updatedInput': request.get('input') or {}}}})
                    return
                self.pending[message['request_id']] = request
                self.emit('permission', requestId=message['request_id'], tool=request.get('tool_name'),
                          input=_trim_input(request.get('input') or {}), description=request.get('description'),
                          canAlways=bool(request.get('permission_suggestions')) and not _is_gitlab_call(request))
            return
        if kind == 'control_cancel_request':
            # Claude withdrew a prompt (its turn was stopped, say): it's no longer waiting on you.
            self._cancel_pending([message.get('request_id')])
            return
        if kind in ('stream_event', 'assistant'):
            # Claude can start a turn by itself (a background task finished), not only when you send.
            self._turn_starts()
            self.set_state('working')
        if kind == 'system' and subtype == 'init':
            self.meta['model'] = message.get('model')
            self.meta['permissionMode'] = message.get('permissionMode')
            self.save_meta()
            self.set_state('working' if self.state == 'working' else 'idle')
            return
        if kind == 'system' and subtype == 'permission_denied':
            self.emit('notice', text=message.get('message') or 'A tool call was denied.')
            return
        if kind == 'system' and subtype == 'compact_boundary':
            self.emit('notice', text='Claude compacted the conversation.')
            return
        if kind == 'stream_event':
            if not message.get('parent_tool_use_id'):
                self._stream(message.get('event') or {})
            return
        if kind == 'assistant':
            if not message.get('parent_tool_use_id'):
                self.set_live(None)
            for block in (message.get('message') or {}).get('content') or []:
                if block.get('type') == 'thinking' and block.get('thinking', '').strip():
                    self.emit('thinking', text=block['thinking'])
                elif block.get('type') == 'text' and block.get('text', '').strip():
                    self.emit('assistant', text=block['text'])
                elif block.get('type') == 'tool_use':
                    self.emit('tool', toolUseId=block.get('id'), name=block.get('name'),
                              input=_trim_input(block.get('input') or {}))
            return
        if kind == 'user':
            for block in (message.get('message') or {}).get('content') or []:
                if isinstance(block, dict) and block.get('type') == 'tool_result':
                    self.emit('tool_result', toolUseId=block.get('tool_use_id'), isError=bool(block.get('is_error')),
                              text=_trim(_tool_result_text(block.get('content')), TOOL_RESULT_LIMIT))
            return
        if kind == 'result':
            self.set_live(None)
            self.turn_open = False
            self.turn_lock.acquire()
            ended = self.emit('turn_end', isError=bool(message.get('is_error')), durationMs=message.get('duration_ms'),
                              costUsd=message.get('total_cost_usd'))
            self.set_state('idle')
            # What the reply changed is noted off this thread: Claude's output keeps being read meanwhile.
            threading.Thread(target=self._turn_ends, args=(ended['seq'],), daemon=True).start()

    # Actions

    def send(self, text, source='you', images=(), blocks=(), refs=(), note=''):
        """Sends a message, with images (their ids, shown in the chat) as `blocks` (the images themselves, for Claude),
        and its @ mentions (`refs`, kept for the chat's links) told to Claude in `note`."""
        self._turn_starts()
        try:
            self._send(text, source, images, blocks, refs, note)
        except Exception:
            self.turn_open = False  # no reply comes: the next message notes the files afresh
            raise

    def _send(self, text, source, images, blocks, refs, note):
        with self.lock:
            if not self._is_running():
                self._start()
            self.emit('user', text=text, source=source, **({'images': list(images)} if images else {}),
                      **({'refs': list(refs)} if refs else {}))
            before = [*blocks, *([{'type': 'text', 'text': note}] if note else [])]
            content = [*before, *([{'type': 'text', 'text': text}] if text else [])] if before else text
            self._write({'type': 'user', 'message': {'role': 'user', 'content': content}})
            self.set_state('working')

    def _turn_starts(self):
        """Once per turn, before Claude can change anything: whoever listens notes how things are."""
        if self.turn_open:
            return
        self.turn_open = True
        with self.turn_lock:
            try:
                self.manager.on_turn(self, 'start')
            except Exception as error:  # noting how things are must never stop the message
                self.emit('notice', text=f'Workbench could not note the files before this reply: {error}', isError=True)

    def _turn_ends(self, ended):
        """After the turn's end (the event `ended`, by its seq): what listeners noted goes out as turn_changes. Runs
        holding turn_lock, taken for it by the reader."""
        try:
            fields = self.manager.on_turn(self, 'end') or {}
            if fields:
                self.emit('turn_changes', of=ended, **fields)
        except Exception as error:  # a listener's failure mustn't lose the turn's end
            self.emit('notice', text=f'Workbench could not note what this reply changed: {error}', isError=True)
        finally:
            self.turn_lock.release()

    def _unasked(self, request):
        return (wb_scopes.spec(wb_scopes.name_of(self.meta)).get('gitlab') == 'mrs'
                and _is_gitlab_call(request) and _is_unasked_gitlab_call(request))

    def answer(self, request_id, behavior, updated_input=None, always=False, message=None, answers=None):
        """Answers a prompt. `answers` (question text → answer) go into a question's full input, not the page's trimmed copy."""
        with self.lock:
            request = self.pending.pop(request_id, None)
            if request is None or not self._is_running():
                return False
            if answers is not None:
                updated_input = {**(request.get('input') or {}), 'answers': answers}
            if behavior == 'allow':
                response = {'behavior': 'allow', 'updatedInput': updated_input if updated_input is not None else request.get('input') or {}}
                if always and request.get('permission_suggestions') and not _is_gitlab_call(request):
                    response['updatedPermissions'] = request['permission_suggestions']
            else:
                response = {'behavior': 'deny', 'message': message or 'The user said no.'}
                if not message:
                    response['interrupt'] = True
            self._write({'type': 'control_response',
                         'response': {'subtype': 'success', 'request_id': request_id, 'response': response}})
            self.emit('permission_answered', requestId=request_id, behavior=behavior, always=always, message=message,
                      **({'answers': answers} if answers is not None else {}))
            if behavior == 'allow' and request.get('tool_name') == 'ExitPlanMode' and self.meta.get('mode') == 'plan':
                self.meta['mode'] = 'default'
                self.save_meta()
                self.emit('mode', mode='default')
            return True

    def _cancel_pending(self, request_ids):
        with self.lock:
            for request_id in request_ids:
                if self.pending.pop(request_id, None) is not None:
                    self.emit('permission_answered', requestId=request_id, behavior='cancelled')

    def interrupt(self):
        with self.lock:
            if self._is_running():
                self._write({'type': 'control_request', 'request_id': f'stop-{uuid.uuid4()}', 'request': {'subtype': 'interrupt'}})
                self._cancel_pending(list(self.pending))
                self.emit('notice', text='Stopped.')

    def set_mode(self, mode):
        with self.lock:
            self.meta['mode'] = mode
            self.save_meta()
            if self._is_running():
                self._write({'type': 'control_request', 'request_id': f'mode-{uuid.uuid4()}',
                             'request': {'subtype': 'set_permission_mode', 'mode': mode}})
            self.emit('mode', mode=mode)

    def close(self):
        with self.lock:
            if self._is_running():
                self.process.terminate()


class ChatManager:
    def __init__(self, folder, find_claude, on_assistant_text, scope_edits, on_turn=None):
        self.folder = folder
        # (chat, 'start' | 'end') → fields for the turn's end: what was changed during a reply, say.
        self.on_turn = on_turn or (lambda chat, when: {})
        self.scope_edits = scope_edits
        self.find_claude = find_claude
        self.on_assistant_text = on_assistant_text
        self.chats = {}
        self.lock = threading.Lock()
        os.makedirs(folder, exist_ok=True)
        for name in os.listdir(folder):
            if name.endswith('.json'):
                try:
                    with open(os.path.join(folder, name), encoding='utf-8') as file:
                        meta = json.load(file)
                    self.chats[meta['id']] = Chat(self, meta)
                except (OSError, ValueError, KeyError):
                    pass

    def create(self, ticket_key, cwd, title, mode='auto', chat_id=None, started=False, history=None, facts='',
               scope='ticket'):
        """A new chat, or (with chat_id, started and history) an existing Claude Code session taken over. `facts` (the
        ticket, the clones) go into the chat's system prompt after its scope's part, so Claude knows them without being told.
        `scope` names its kind in wb_scopes (core's 'workbench', or one the chat.scopes slot brought)."""
        if not wb_scopes.is_known(scope):
            raise ValueError(f'No such chat scope: {scope}')
        meta = {'id': chat_id or str(uuid.uuid4()), 'ticket': ticket_key, 'cwd': cwd, 'title': title,
                'mode': mode if mode in PERMISSION_MODES else 'auto', 'createdAt': int(time.time() * 1000),
                'started': started, 'facts': facts or '', 'scope': scope}
        if history:
            with open(os.path.join(self.folder, f"{meta['id']}.events.jsonl"), 'w', encoding='utf-8') as file:
                file.writelines(json.dumps(event) + '\n' for event in history)
        chat = Chat(self, meta)
        chat.save_meta()
        with self.lock:
            self.chats[chat.id] = chat
        return chat

    def get(self, chat_id):
        return self.chats.get(chat_id)

    def for_ticket(self, ticket_key):
        found = [chat for chat in self.chats.values() if chat.meta.get('ticket') == ticket_key]
        return sorted(found, key=lambda chat: chat.meta['createdAt'], reverse=True)

    def for_scope(self, scope):
        found = [chat for chat in self.chats.values() if chat.meta.get('scope') == scope]
        return sorted(found, key=lambda chat: chat.meta['createdAt'], reverse=True)

    def remove(self, chat_id):
        """Forgets a chat for good: stops its process, deletes its event log and meta, and Claude Code's own log of the
        session (<projects>/<folder>/<id>.jsonl and its <id>/ folder of subagents and tool results)."""
        with self.lock:
            chat = self.chats.pop(chat_id, None)
        if not chat:
            return False
        with chat.lock:
            chat.removed = True
        chat.close()
        for path in (chat._events_path(), chat._meta_path(), *glob.glob(os.path.join(CLAUDE_PROJECTS, '*', f'{chat_id}.jsonl'))):
            try:
                os.remove(path)
            except OSError:
                pass
        for folder in glob.glob(os.path.join(CLAUDE_PROJECTS, '*', chat_id)):
            shutil.rmtree(folder, ignore_errors=True)
        return True

    def all_summaries(self):
        return [chat.summary() for chat in self.chats.values()]

    def any_running(self):
        """Whether Claude is in the middle of a turn in any chat (a chat's process also stays alive while idle)."""
        return any(chat._is_running() and chat.state in ('working', 'starting') for chat in self.chats.values())

    def close_all(self):
        for chat in self.chats.values():
            chat.close()
