"""Search across every Workbench chat's event log, for the command palette: what you wrote and what Claude replied
(not tool calls or their output), case-insensitive. A log is read again only once it has grown, so searching as you type
stays quick.

  GET /api/search/chats?q=<text>&limit=<n>   newest matches first, each with its chat and a snippet around the match
"""

import json
import os
import re
import threading

SNIPPET_AROUND = 60
MAX_LIMIT = 100
MIN_QUERY = 2
SEARCHED_KINDS = ('user', 'assistant')
# Markdown that would only clutter a snippet: links (kept as their text), code ticks, bold, heading and quote marks.
MARKDOWN_LINK = re.compile(r'!?\[([^\]]*)\]\([^)\s]*\)')
MARKDOWN_MARKS = re.compile(r'```\w*|`|\*\*|^[ \t]*(?:#{1,6}|>)[ \t]+', re.MULTILINE)


class ChatSearch:
    def __init__(self, chats):
        self.chats = chats
        self.logs = {}  # chat id -> (log size, [(at, kind, nth of that kind, text)])
        self.lock = threading.Lock()

    def messages(self, chat_id):
        path = os.path.join(self.chats.folder, f'{chat_id}.events.jsonl')
        try:
            size = os.path.getsize(path)
        except OSError:
            return []
        if self.logs.get(chat_id, (None,))[0] != size:
            self.logs[chat_id] = (size, read_messages(path))
        return self.logs[chat_id][1]

    def search(self, query, limit):
        needle = query.strip().lower()
        if len(needle) < MIN_QUERY:
            return {'results': [], 'more': False}
        found = []
        with self.lock:
            for chat in list(self.chats.chats.values()):
                for at, kind, nth, text in self.messages(chat.id):
                    start = text.lower().find(needle)
                    if start >= 0:
                        found.append({'chatId': chat.id, 'title': chat.meta.get('title') or '', 'ticket': chat.meta.get('ticket'),
                                      'scope': chat.meta.get('scope'), 'at': at, 'kind': kind, 'nth': nth,
                                      'snippet': _snippet(text, start, len(needle))})
        found.sort(key=lambda result: -result['at'])
        return {'results': found[:limit], 'more': len(found) > limit}


def read_messages(path):
    messages, counts = [], dict.fromkeys(SEARCHED_KINDS, 0)
    with open(path, 'rb') as file:
        for line in file:
            if b'"kind": "user"' not in line and b'"kind": "assistant"' not in line:
                continue
            try:
                event = json.loads(line)
            except ValueError:
                continue
            kind = event.get('kind')
            if kind in counts:
                messages.append((event.get('at') or 0, kind, counts[kind], _plain(event.get('text') or '')))
                counts[kind] += 1
    return messages


def _plain(text):
    return MARKDOWN_MARKS.sub('', MARKDOWN_LINK.sub(r'\1', text))


def _snippet(text, start, length):
    """The match with some text either side, cut between words, on one line: {before, match, after}, for the page to
    escape and mark."""
    end = start + length
    left, right = max(0, start - SNIPPET_AROUND), min(len(text), end + SNIPPET_AROUND)
    if left:
        space = text.find(' ', left, start)
        left = space + 1 if space >= 0 else left
    if right < len(text):
        space = text.rfind(' ', end, right)
        right = space if space >= 0 else right
    before, after = ' '.join(text[left:start].split()), ' '.join(text[end:right].split())
    return {'before': ('…' if left else '') + before + (' ' if text[left:start][-1:].isspace() else ''),
            'match': text[start:end],
            'after': (' ' if text[end:right][:1].isspace() else '') + after + ('…' if right < len(text) else '')}


def routes(app):
    search = ChatSearch(app.chats)

    def chats(query):
        limit = query.get('limit', '')
        return search.search(query.get('q', ''), max(1, min(MAX_LIMIT, int(limit))) if limit.isdigit() else 30)
    return {'GET /api/search/chats': chats}
