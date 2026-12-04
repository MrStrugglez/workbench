"""The core App: the data folder, config.json, the chats and their pasted images, the Workbench chat, and the server
slots (wb_slots) through which modules and features add to the chats: kinds of chat, what a message carries, what
Claude's replies are read for, and the folders a chat's file links may read. Features not yet moved into modules
(wb_repos, wb_tickets, …) still hang off it as attributes, set by workbench.py."""

import json
import os
import re
import threading
import time

import wb_agents
import wb_control
import wb_images
import wb_scopes
import wb_slots
import wb_trace
import wb_usage
from wb_chats import ChatManager
from wb_shared import Conflict, NotFound, find_claude, one_shot

DEFAULT_ROOTS = ('~/Development/Repositories', '~/Development', '~/Projects', '~/Code')


class App:
    def __init__(self, data):
        self.data = data
        self.slots = wb_slots.Slots()
        self.images = wb_images.Images(os.path.join(data, 'images'))
        self.chats = ChatManager(os.path.join(data, 'chats'), find_claude, self.on_assistant_text,
                                 lambda: self.config().get('scopeTexts', {}))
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
        if 'roots' not in config:
            config['roots'] = [r for r in DEFAULT_ROOTS if os.path.isdir(os.path.expanduser(r))][:1]
        config.setdefault('repos', [])
        return config

    def write_config(self, config):
        with self.config_lock:
            with open(os.path.join(self.data, 'config.json'), 'w', encoding='utf-8') as file:
                json.dump(config, file, indent=1)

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
                'running': self.chats.any_running()}

    def workbench_chat(self, body):
        text = (body.get('text') or '').strip()
        title = f"Workbench: {text[:60]}" if text else 'Workbench'
        chat = self.chats.create(None, wb_control.ROOT, title, body.get('mode', 'default'), scope='workbench')
        self.deliver(chat, body)
        return {'chatId': chat.id}

    # Chat scopes: the kinds of chat (wb_scopes), and rewriting what their chats are told

    def scope_edits(self):
        return self.config().get('scopeTexts', {})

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
