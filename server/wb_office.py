"""The office's own feed, kept apart from the dashboard: which Claude chats are about (Workbench, VS Code, terminal),
and the moments the office acts out (a turn starting, each tool call, a turn ending) plus their subagents. Read
from Claude Code's logs, each file once and then only what was added, and only while the Office view asks."""

import glob
import json
import os
import threading
import time
from datetime import datetime

import wb_agents

PROJECTS = os.path.expanduser('~/.claude/projects')
QUIET_MS = 3 * 60 * 1000
KEEP_MOMENTS = 200
# The few input fields the office needs to word a tool call and pick where it happens.
FIELDS = ('file_path', 'notebook_path', 'pattern', 'command', 'query', 'url', 'description', 'to', 'skill')


def _millis(stamp):
    try:
        return int(datetime.fromisoformat(stamp.replace('Z', '+00:00')).timestamp() * 1000)
    except (AttributeError, ValueError):
        return None


class Chat:
    """One log file: its title, folder, app, when it was last active, and its moments."""

    def __init__(self, path):
        self.path = path
        self.offset = 0
        self.partial = b''
        self.moments = []
        self.title = None
        self.cwd = None
        self.source = None
        self.started_at = None
        self.last_at = None
        self.turn_ended = False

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
        if len(self.moments) > KEEP_MOMENTS * 2:
            del self.moments[:-KEEP_MOMENTS]

    def _read(self, line):
        try:
            entry = json.loads(line)
        except ValueError:
            return
        kind = entry.get('type')
        if kind == 'ai-title':
            self.title = entry.get('aiTitle') or self.title
            return
        if kind not in ('user', 'assistant'):
            return
        at = _millis(entry.get('timestamp'))
        if at is None:
            return
        self.started_at = self.started_at or at
        self.last_at = at
        self.cwd = entry.get('cwd') or self.cwd
        self.source = self.source or wb_agents.SOURCES.get(entry.get('entrypoint'), entry.get('entrypoint'))
        message = entry.get('message') or {}
        content = message.get('content')
        if kind == 'user':
            if entry.get('isMeta') or (isinstance(content, list) and any(
                    isinstance(b, dict) and b.get('type') == 'tool_result' for b in content)):
                return
            text = content if isinstance(content, str) else ' '.join(
                b.get('text', '') for b in content or [] if isinstance(b, dict) and b.get('type') == 'text')
            if text.strip() and not text.lstrip().startswith('<'):
                self.title = self.title or text.strip()[:80]
            self.turn_ended = False
            self.moments.append([at, 'start'])
            return
        for block in content if isinstance(content, list) else []:
            if isinstance(block, dict) and block.get('type') == 'tool_use':
                given = block.get('input') if isinstance(block.get('input'), dict) else {}
                self.moments.append([at, 'tool', block.get('name') or 'tool',
                                     {k: str(given[k])[:300] for k in FIELDS if k in given}])
        if message.get('stop_reason') == 'end_turn' and not self.turn_ended:
            self.turn_ended = True
            self.moments.append([at, 'end'])

    def describe(self, chat_id, now, since):
        return {'id': chat_id, 'title': self.title or 'Untitled chat', 'source': self.source, 'cwd': self.cwd,
                'state': 'idle' if self.turn_ended or now - (self.last_at or 0) > QUIET_MS else 'working',
                'startedAt': self.started_at, 'lastAt': self.last_at,
                'events': [m for m in self.moments if m[0] > since]}


class Feed:
    def __init__(self):
        self.chats = {}
        self.lock = threading.Lock()

    def _chat(self, path):
        chat = self.chats.get(path)
        if chat is None:
            chat = self.chats[path] = Chat(path)
        chat.update()
        return chat

    def agents(self, window_ms, since):
        """Every chat active in the window, each with its moments after `since` and its subagents."""
        now = int(time.time() * 1000)
        start = now - window_ms
        found = []
        with self.lock:
            for path in glob.glob(os.path.join(PROJECTS, '*', '*.jsonl')):
                if not self._recent(path, start):
                    continue
                chat = self._chat(path)
                if not chat.last_at or chat.last_at < start:
                    continue
                agent = chat.describe(os.path.basename(path)[:-len('.jsonl')], now, since)
                agent['subagents'] = self._subagents(path[:-len('.jsonl')], now, start, since)
                found.append(agent)
            for path in [p for p in self.chats if not os.path.exists(p)]:
                del self.chats[path]
        return {'agents': found, 'now': now}

    @staticmethod
    def _recent(path, start):
        try:
            return os.path.getmtime(path) * 1000 >= start
        except OSError:
            return False

    def _subagents(self, folder, now, start, since):
        subagents = []
        for path in (glob.glob(os.path.join(folder, 'subagents', 'agent-*.jsonl'))
                     + glob.glob(os.path.join(folder, 'subagents', 'workflows', '*', 'agent-*.jsonl'))):
            if not self._recent(path, start):
                continue
            chat = self._chat(path)
            meta = {}
            try:
                with open(path[:-len('.jsonl')] + '.meta.json', encoding='utf-8') as file:
                    meta = json.load(file)
            except (OSError, ValueError):
                pass
            agent = chat.describe(os.path.basename(path)[len('agent-'):-len('.jsonl')], now, since)
            agent.update(title=meta.get('description') or agent['title'], type=meta.get('agentType'))
            if meta.get('finished'):
                agent['state'] = 'done'
            subagents.append(agent)
        return subagents


def routes(app):
    feed = Feed()
    return {
        'GET /api/office': lambda query: feed.agents(int(query.get('window') or 3600 * 1000), int(query.get('since') or 0)),
    }
