"""One agent's history as a CI-style trace, for the Agents view: its turns (your prompt, how long it took, how it ended)
and, inside each, the tool calls it made with their durations and failures. A tool call that started a subagent carries
that subagent's own steps, so subagents nest where they began.

Read from the same logs as wb_agents (~/.claude/projects/<folder>/<session>.jsonl and
<session>/subagents/agent-<id>.jsonl with its .meta.json), as they grow: each file is read once, then only what was added."""

import glob
import json
import os
import re
import threading
import time
from datetime import datetime

import wb_agents

SESSION_ID = re.compile(r'^[0-9a-f-]{8,64}$')
AGENT_ID = re.compile(r'^[0-9a-z]{4,64}$')
INTERRUPTED = '[Request interrupted by user'
FILE_TOOLS = ('Read', 'Edit', 'Write', 'MultiEdit', 'NotebookEdit')
FILE_TYPES = {'.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif', '.webp': 'image/webp',
              '.svg': 'image/svg+xml'}
MAX_FILE_BYTES = 8 * 1024 * 1024
MAX_DEPTH = 4
TEXT_CHARS = 240


def _millis(stamp):
    try:
        return int(datetime.fromisoformat(stamp.replace('Z', '+00:00')).timestamp() * 1000)
    except (AttributeError, TypeError, ValueError):
        return None


def _text(content):
    if isinstance(content, str):
        return content
    return ' '.join(b.get('text', '') for b in content or [] if isinstance(b, dict) and b.get('type') == 'text')


def _prompt(text):
    """What a user message asked, or None when it's not a prompt (reminders, hook output, a compaction summary)."""
    text = text.strip()
    command = re.search(r'<command-name>(.*?)</command-name>', text)
    if command:
        args = re.search(r'<command-args>(.*?)</command-args>', text, re.S)
        return f"{command.group(1)} {args.group(1).strip() if args else ''}".strip()
    if not text or text.startswith('<'):
        return None
    return text


class Trace:
    """One log file parsed into turns as it grows."""

    def __init__(self, path):
        self.path = path
        self.offset = 0
        self.partial = b''
        self.turns = []
        self.steps_by_id = {}
        self.title = None
        self.custom_title = None

    def update(self):
        try:
            size = os.path.getsize(self.path)
        except OSError:
            return
        if size < self.offset:
            self.__init__(self.path)
        if size == self.offset:
            return
        with open(self.path, 'rb') as file:
            file.seek(self.offset)
            data = self.partial + file.read(size - self.offset)
        self.offset = size
        lines = data.split(b'\n')
        self.partial = lines.pop()
        for line in lines:
            if line.strip():
                self._read(line)

    def _turn(self, at):
        if not self.turns:
            self.turns.append({'prompt': None, 'at': at, 'end': at, 'status': 'working', 'steps': []})
        return self.turns[-1]

    def _read(self, line):
        try:
            entry = json.loads(line)
        except ValueError:
            return
        kind = entry.get('type')
        if kind == 'ai-title':
            self.title = entry.get('aiTitle') or self.title
            return
        if kind == 'custom-title':
            self.custom_title = entry.get('customTitle') or self.custom_title
            return
        if kind == 'system' and entry.get('subtype') == 'compact_boundary':
            at = _millis(entry.get('timestamp'))
            if at:
                self._turn(at)['steps'].append({'kind': 'compact', 'label': 'Compacted the conversation', 'at': at})
            return
        if kind not in ('user', 'assistant') or entry.get('isMeta') or entry.get('isCompactSummary'):
            return
        at = _millis(entry.get('timestamp'))
        if at is None:
            return
        message = entry.get('message') or {}
        content = message.get('content')
        if kind == 'user':
            self._read_user(content, at)
        else:
            self._read_assistant(message, content, at)

    def _read_user(self, content, at):
        blocks = content if isinstance(content, list) else []
        for block in blocks:
            if isinstance(block, dict) and block.get('type') == 'tool_result':
                self._finish_tool(block, at)
        text = _text(content)
        if text.lstrip().startswith(INTERRUPTED):
            if self.turns:
                turn = self.turns[-1]
                turn.update(status='interrupted', end=at)
                for step in turn['steps']:
                    if step.get('open'):
                        step.update(open=False, end=at, interrupted=True)
            return
        prompt = _prompt(text) if not any(isinstance(b, dict) and b.get('type') == 'tool_result' for b in blocks) else None
        if prompt:
            self.turns.append({'prompt': prompt[:2000], 'at': at, 'end': at, 'status': 'working', 'steps': []})
        elif self.turns:
            self.turns[-1]['end'] = max(self.turns[-1]['end'], at)

    def _finish_tool(self, block, at):
        step = self.steps_by_id.get(block.get('tool_use_id'))
        if not step or not step.get('open'):
            return
        step.update(open=False, end=at)
        if block.get('is_error'):
            step['error'] = (_text(block.get('content')) or 'Failed').strip()[:TEXT_CHARS * 2]
        turn = self._turn(at)
        turn['end'] = max(turn['end'], at)

    def _read_assistant(self, message, content, at):
        turn = self._turn(at)
        if turn['status'] != 'working':
            turn.update(status='working')
        turn['end'] = max(turn['end'], at)
        for block in content if isinstance(content, list) else []:
            if not isinstance(block, dict):
                continue
            if block.get('type') == 'tool_use':
                name = block.get('name') or 'tool'
                tool_input = block.get('input') or {}
                step = {'id': block.get('id'), 'name': name, 'kind': wb_agents.KINDS.get(name, 'tool'),
                        'label': wb_agents.step_label(name, tool_input), 'at': at, 'open': True}
                path = tool_input.get('file_path') or tool_input.get('notebook_path')
                if name in FILE_TOOLS and isinstance(path, str) and path.startswith('/'):
                    step['file'] = path
                self.steps_by_id[step['id']] = step
                turn['steps'].append(step)
            elif block.get('type') == 'text' and block.get('text', '').strip():
                turn['steps'].append({'kind': 'write', 'label': block['text'].strip()[:TEXT_CHARS], 'at': at})
        if message.get('stop_reason') == 'end_turn' and not any(s.get('open') for s in turn['steps']):
            turn.update(status='done', end=at)


class Traces:
    def __init__(self):
        self.traces = {}
        self.lock = threading.Lock()

    def _trace(self, path):
        trace = self.traces.get(path)
        if trace is None:
            trace = self.traces[path] = Trace(path)
        trace.update()
        return trace

    def session(self, session_id, agent_id=None):
        """The trace of a session, or of one of its subagents, with subagents nested at the calls that started them."""
        if not SESSION_ID.match(session_id or '') or (agent_id and not AGENT_ID.match(agent_id)):
            return None
        found = glob.glob(os.path.join(wb_agents.PROJECTS, '*', f'{session_id}.jsonl'))
        if not found:
            return None
        folder = found[0][:-len('.jsonl')]
        path = wb_agents.subagent_log(folder, agent_id) if agent_id else found[0]
        if not path or not os.path.exists(path):
            return None
        now = int(time.time() * 1000)
        with self.lock:
            subagents = self._subagents(folder)
            trace = self._trace(path)
            turns = self._export(trace, subagents, now, 0)
            title = trace.custom_title or trace.title or next((t['prompt'][:160] for t in trace.turns if t['prompt']), None)
            version = sum(t.offset for t in self.traces.values() if t.path == path or t.path.startswith(folder + os.sep))
        return {'title': title, 'turns': turns, 'now': now, 'version': version}

    def file(self, session_id, agent_id, path):
        """A file the agent read or wrote, as (bytes, content type), or None. Only files that appear in that agent's
        log (or its subagents') are served, so this can't be used to read anything else on the Mac."""
        trace = self.session(session_id, agent_id)
        if trace is None or path not in set(_files(trace['turns'])):
            return None
        return read_file(path)

    def _subagents(self, folder):
        """Each subagent of the session, by the id of the tool call that started it."""
        by_tool = {}
        for meta_path in glob.glob(os.path.join(folder, 'subagents', 'agent-*.meta.json')):
            try:
                with open(meta_path, encoding='utf-8') as file:
                    meta = json.load(file)
            except (OSError, ValueError):
                continue
            if meta.get('toolUseId'):
                by_tool[meta['toolUseId']] = {'meta': meta, 'path': meta_path[:-len('.meta.json')] + '.jsonl',
                                              'id': os.path.basename(meta_path)[len('agent-'):-len('.meta.json')]}
        return by_tool

    def _export(self, trace, subagents, now, depth):
        quiet = now - _last_change(trace.path) > wb_agents.IDLE_AFTER_MS
        turns = []
        for index, turn in enumerate(trace.turns):
            last = index == len(trace.turns) - 1
            status = turn['status']
            if status == 'working' and (not last or quiet):
                status = 'stopped'
            steps = [self._export_step(step, status, subagents, now, depth) for step in turn['steps']]
            turns.append({'prompt': turn['prompt'], 'at': turn['at'], 'end': now if status == 'working' else turn['end'],
                          'status': status, 'steps': steps, 'failures': sum(1 for s in steps if s.get('error'))})
        return turns

    def _export_step(self, step, turn_status, subagents, now, depth):
        out = {k: v for k, v in step.items() if k != 'open'}
        if step.get('open'):
            out['end'] = now if turn_status == 'working' else None
            out['running'] = turn_status == 'working'
        found = subagents.get(step.get('id')) if step.get('kind') == 'delegate' else None
        if found and depth < MAX_DEPTH and os.path.exists(found['path']):
            meta = found['meta']
            sub_turns = self._export(self._trace(found['path']), subagents, now, depth + 1)
            sub_status = 'done' if meta.get('finished') else (sub_turns[-1]['status'] if sub_turns else 'working')
            out['subagent'] = {'id': found['id'], 'title': meta.get('description'), 'type': meta.get('agentType'),
                               'model': meta.get('model'), 'status': sub_status,
                               'steps': [s for t in sub_turns for s in t['steps']]}
        return out


def read_file(path):
    """A file for previewing, as (bytes, content type): images as they are, anything else as text."""
    try:
        if os.path.getsize(path) > MAX_FILE_BYTES:
            return b'This file is too big to preview here.', 'text/plain; charset=utf-8'
        with open(path, 'rb') as file:
            data = file.read()
    except OSError:
        return b"This file isn't there any more.", 'text/plain; charset=utf-8'
    kind = FILE_TYPES.get(os.path.splitext(path)[1].lower())
    if kind:
        return data, kind
    return data.decode('utf-8', 'replace').encode('utf-8'), 'text/plain; charset=utf-8'


def _files(turns):
    for turn in turns:
        yield from _step_files(turn['steps'])


def _step_files(steps):
    for step in steps:
        if step.get('file'):
            yield step['file']
        if step.get('subagent'):
            yield from _step_files(step['subagent']['steps'])


def _last_change(path):
    try:
        return os.path.getmtime(path) * 1000
    except OSError:
        return 0
