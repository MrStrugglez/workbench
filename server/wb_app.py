"""The core App: the data folder, config.json and Settings' values, the chats and their pasted images, the Workbench
chat, and the server slots (wb_slots) through which modules and features add to them: kinds of chat, what a message
carries, what Claude's replies are read for, the folders a chat's file links may read, Settings' values and how
they're saved, the folders Settings may show in Finder, and Claude's agents not to list."""

import json
import os
import re
import threading
import time

import wb_agents
import wb_control
import wb_git
import wb_gitlab
import wb_images
import wb_scopes
import wb_setup
import wb_slots
import wb_trace
import wb_usage
from wb_chats import ChatManager
from wb_shared import NUMBER, Conflict, NotFound, Raw, find_claude, one_shot

TEMP_FOLDERS = ('/tmp/', '/private/tmp/', '/var/folders/', '/private/var/folders/')
UPLOAD_TYPES = {'.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif', '.webp': 'image/webp',
                '.bmp': 'image/bmp', '.pdf': 'application/pdf', '.mp4': 'video/mp4', '.mov': 'video/quicktime'}


class App:
    def __init__(self, data):
        self.data = data
        self.slots = wb_slots.Slots()
        self.images = wb_images.Images(os.path.join(data, 'images'))
        self.chats = ChatManager(os.path.join(data, 'chats'), find_claude, self.on_assistant_text,
                                 lambda: self.config().get('scopeTexts', {}), lambda chat, when: self.slots.merged('chat.turn', chat, when))
        self.config_lock = threading.Lock()
        # Claude's logs, read once per process for everything that reads them
        self.tracker = wb_agents.Tracker()
        self.traces = wb_trace.Traces()
        self.usage = wb_usage.Usage()
        self.started_at = time.time()

    def on_assistant_text(self, chat, text):
        self.slots.call('chat.replied', chat, text)

    def collect_scopes(self):
        """The kinds of chat and what their chats are told, from the chat.scopes and chat.told slots."""
        told = {}
        for answer in self.slots.call('chat.told'):
            for name, text in (answer or {}).items():
                told.setdefault(name, []).append(text)
        wb_scopes.register(self.slots.merged('chat.scopes'), told)

    # config.json and the small JSON files beside it

    def config(self):
        try:
            with open(os.path.join(self.data, 'config.json'), encoding='utf-8') as file:
                config = json.load(file)
        except (OSError, ValueError):
            config = {}
        return config if isinstance(config, dict) else {}

    def write_config(self, config):
        with self.config_lock:
            with open(os.path.join(self.data, 'config.json'), 'w', encoding='utf-8') as file:
                json.dump(config, file, indent=1)

    def settings(self):
        """What the Settings window shows: config.json, with what the settings.values slot adds (what a setting left
        on automatic comes to, say)."""
        return {**self.config(), 'home': os.path.expanduser('~'), **self.slots.merged('settings.values')}

    def save_settings(self, changes):
        """Each settings.save fill puts the changes to its own keys into config (or refuses them with Conflict, and
        nothing is saved); then it's written, and what the fills answered to do afterwards is done."""
        config = self.config()
        afterwards = [done for done in self.slots.call('settings.save', changes, config) if callable(done)]
        self.write_config(config)
        for done in afterwards:
            done()
        return self.settings()

    def reveal(self, body):
        """Opens one of Workbench's own folders in Finder: itself, its data, Claude's logs, or one the folders.shown
        slot gives. The page can't open anything else."""
        path = os.path.realpath(os.path.expanduser(body.get('path') or ''))
        known = {wb_control.ROOT, self.data, os.path.expanduser('~/.claude/projects'), *self.slots.flat('folders.shown')}
        if path not in {os.path.realpath(p) for p in known} or not os.path.isdir(path):
            raise NotFound("That isn't one of Workbench's folders.")
        wb_setup.reveal(path)
        return {'ok': True}

    def reveal_file(self, body):
        """Shows a file a link points to in Finder, selected in its folder; when it's gone, the nearest folder above it
        that's still there. Finder only shows it, so any file on the Mac may be shown."""
        path = os.path.normpath(os.path.expanduser(body.get('path') or ''))
        if not os.path.isabs(path):
            raise NotFound('Only a full path can be shown in Finder.')
        if os.path.exists(path):
            wb_setup.reveal_file(path)
            return {'ok': True, 'shown': path}
        while not os.path.isdir(path):
            path = os.path.dirname(path)
        wb_setup.reveal(path)
        return {'ok': True, 'shown': path, 'gone': True}

    def _load(self, name):
        try:
            with open(os.path.join(self.data, name), encoding='utf-8') as file:
                return json.load(file)
        except (OSError, ValueError):
            return {}

    def _save(self, name, value):
        with open(os.path.join(self.data, name), 'w', encoding='utf-8') as file:
            json.dump(value, file, indent=1)

    # Chats

    def chat(self, chat_id):
        chat = self.chats.get(chat_id or '')
        if not chat:
            raise NotFound('No such chat.')
        return chat

    def deliver(self, chat, body, source='you'):
        """Sends a message's text and pasted images (by id), if it has either, with what the chat.incoming slot says it
        carries (each fill answers (refs to keep with it, a note told to Claude before the text))."""
        text = (body.get('text') or '').strip()
        images = wb_images.Images.clean(body.get('images'))
        if text or images:
            carried = self.slots.call('chat.incoming', body)
            refs = [ref for found, _ in carried for ref in found]
            note = '\n\n'.join(text for _, text in carried if text)
            chat.send(text, source, images, self.images.blocks(images), refs, note)

    def send(self, body):
        chat = self.chat(body.get('chatId'))
        check_send = wb_scopes.spec(wb_scopes.name_of(chat.meta)).get('check_send')
        if check_send:
            check_send(chat)
        self.deliver(chat, body)
        return {'ok': True}

    def answer(self, body):
        answered = self.chat(body.get('chatId')).answer(body['requestId'], body['behavior'], body.get('updatedInput'),
                                                        bool(body.get('always')), body.get('message'), body.get('answers'))
        if not answered:
            raise Conflict('That prompt was already answered or its chat stopped.')
        return {'ok': True}

    def save_image(self, body):
        try:
            return self.images.save(body.get('dataUrl'))
        except wb_images.ImageError as error:
            raise Conflict(str(error))

    def image(self, image_id):
        try:
            return self.images.read(image_id)
        except wb_images.ImageError as error:
            raise NotFound(str(error))

    def waiting(self):
        """Every permission prompt and question a Workbench chat is waiting on you for, oldest first."""
        found = []
        for chat in self.chats.chats.values():
            for waiting in chat.waiting_requests():
                found.append({'kind': 'ask' if waiting['tool'] in ('AskUserQuestion', 'ExitPlanMode') else 'permission',
                              'chat': chat.id, 'ticket': chat.meta.get('ticket'), 'scope': chat.meta.get('scope'),
                              'title': chat.meta['title'], 'requestId': waiting['requestId'], 'tool': waiting['tool'],
                              'label': wb_agents.step_label(waiting['tool'], waiting['input']), 'at': waiting['at'],
                              **({'input': waiting['input']} if waiting['tool'] == 'AskUserQuestion' else {})})
        return sorted(found, key=lambda item: item.get('at') or 0)

    def working_in(self, folder, inside=False):
        """The chat in which Claude is working in the folder (or, with inside, also deeper in it), or None."""
        place = os.path.realpath(folder)
        for chat in list(self.chats.chats.values()):
            cwd = os.path.realpath(chat.meta['cwd'])
            if chat.state in ('working', 'starting') and (cwd == place or inside and cwd.startswith(place + os.sep)):
                return chat
        return None

    def busy_in(self, folder):
        """What else is at work in the folder, as the folder.busy slot says: [{what, kind, refuses: [acts]}]."""
        return self.slots.flat('folder.busy', folder)

    def require_quiet(self, folder, name, untracked=False, act='switch'):
        """Refuses (Conflict) when Claude is working in the folder, something running there refuses `act` (folder.busy:
        switch, lend, remove, …), or something there is uncommitted, before a branch moves out of it. name says which
        folder it is, as the message reads ("your clone"). Untracked files stay put when a branch moves (git refuses
        itself if the branch would overwrite one), so they count only when untracked is True: before the folder goes."""
        chat = self.working_in(folder)
        if chat:
            raise Conflict(f"Claude is working in {name} ({chat.meta['title']}). Stop it or let it finish first.")
        busy = next((each for each in self.busy_in(folder) if act in (each.get('refuses') or [])), None)
        if busy:
            raise Conflict(f"{busy['what']} runs in {name}. Stop it or let it finish first.")
        dirty = wb_git.uncommitted_files(folder, untracked)
        if dirty:
            raise Conflict(f'{name[0].upper()}{name[1:]} has uncommitted changes. Commit or stash them first.', dirty[:30])

    def agents(self, window_ms):
        """Claude's agents active in the window (from its logs), each with what Workbench knows of it: the Workbench
        chat it is (its ticket, its kind, whether it waits for you or works), or the kind of chat whose folder it
        started in (VS Code, the terminal). Agents run in a temporary folder (test setups) never show, nor the ones the
        agents.hidden slot names."""
        hidden = set(self.slots.flat('agents.hidden'))
        found = [a for a in self.tracker.agents(window_ms)
                 if a['id'] not in hidden and not (a['cwd'] or '').startswith(TEMP_FOLDERS)]
        claimed = wb_scopes.claimed_folders()
        for agent in found:
            chat = self.chats.get(agent['id'])
            if not chat:
                scope = claimed.get((agent['cwd'] or '').rstrip('/'))
                if scope:
                    agent['scope'] = scope
                continue
            agent.update(source='Workbench', chat=chat.id, ticket=chat.meta.get('ticket'), scope=chat.meta.get('scope'))
            waiting = chat.waiting_requests()
            if waiting:
                agent.update(state='waiting', waiting=[{**w, 'label': wb_agents.step_label(w['tool'], w['input'])} for w in waiting])
            elif chat.state in ('working', 'starting'):
                agent['state'] = 'working'
        return found

    def chat_file(self, session_id, path):
        """A file a chat links to or used, as (bytes, content type), or None: one inside a folder the files.roots slot
        gives (the repos Workbench knows), or Workbench itself (but not its data folder), or one in the chat's log.
        Nothing else on the Mac can be read this way."""
        if os.path.isabs(path) and os.path.isfile(path):
            real = os.path.realpath(path)
            roots = [os.path.realpath(root) for root in [*self.slots.flat('files.roots'), wb_control.ROOT]]
            private = os.path.realpath(self.data) + os.sep
            if any(real.startswith(root + os.sep) for root in roots) and not real.startswith(private):
                return wb_trace.read_file(real)
        return self.traces.file(session_id, None, path) if session_id else None

    # The Workbench control centre: chats that change Workbench itself

    def workbench_info(self):
        return {'root': wb_control.ROOT, 'chats': [chat.summary() for chat in self.chats.for_scope('workbench')],
                'startedAt': int(self.started_at * 1000), 'changed': wb_control.files_changed_since(self.started_at),
                'appBuiltAt': int(wb_control.app_built_at() * 1000), **wb_control.changed_files(self.started_at),
                'running': self.chats.any_running()}

    def workbench_chat(self, body):
        text = (body.get('text') or '').strip()
        title = f"Workbench: {text[:60]}" if text else 'Workbench'
        chat = self.chats.create(None, wb_control.ROOT, title, body.get('mode', 'auto'), scope='workbench')
        self.deliver(chat, body)
        return {'chatId': chat.id}

    # Chat scopes: the kinds of chat (wb_scopes), and rewriting what their chats are told

    def scope_edits(self):
        return self.config().get('scopeTexts', {})

    def scope_label(self, name):
        """What a kind of chat is called ("Workbench", "Chat"), or None when no kind by that name is on."""
        return wb_scopes.spec(name)['label'] if wb_scopes.is_known(name) else None

    def scopes(self):
        counts = {}
        for chat in self.chats.chats.values():
            name = wb_scopes.name_of(chat.meta)
            counts[name] = counts.get(name, 0) + 1
        return wb_scopes.catalogue(self.scope_edits(), counts)

    def save_scope_text(self, body):
        """Rewrites one part of what chats are told (text None goes back to the default). Chats already running keep
        what they were told until they next start."""
        config = self.config()
        try:
            config['scopeTexts'] = wb_scopes.edited(config.get('scopeTexts', {}), {body.get('part'): body.get('text')})
        except ValueError as error:
            raise NotFound(str(error))
        self.write_config(config)
        return self.scopes()

    def redraft_scope_text(self, body):
        part = body.get('part')
        if not wb_scopes.is_editable(part):
            raise NotFound(f'No such chat scope: {part}')
        prompt = wb_scopes.redraft_prompt(part, body.get('text') or '', body.get('note') or '', self.scope_edits())
        draft = one_shot(prompt, wb_control.ROOT, 'sonnet', 'the instructions').strip()
        return {'text': re.sub(r'^```\w*\n|\n```$', '', draft).strip()}


def gitlab_upload(query):
    """A file uploaded to GitLab (in a ticket's description or a comment), which only serves it signed in: the page's
    Markdown shows it from here (wb_gitlab.localize_uploads points the links at it)."""
    if not NUMBER.match(query.get('projectId', '')):
        raise Conflict('Bad upload.')
    name = query.get('name', '')
    data = wb_gitlab.upload(int(query['projectId']), query.get('secret', ''), name)
    return Raw(data, UPLOAD_TYPES.get(os.path.splitext(name)[1].lower(), 'application/octet-stream'))
