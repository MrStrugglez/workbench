"""@ mentions in what you write to Claude (web/mentions.js): a repo, a file in one, a ticket or another chat. The menu
asks here for repos and files; tickets and chats it already has. A message carries what its mentions stand for as
`refs`, which are checked here and told to Claude in a note before the text. The chat keeps them, so the sent
message shows them as links.

  GET /api/mentions?q=<text>   your clones, and the files in them whose path matches (`<repo>/…` looks in that one)
"""

import os
import subprocess
import threading
import time

from wb_chat_log import read_messages

FILE_LIMIT = 20
FILES_CACHE_SECONDS = 60
MIN_FILE_QUERY = 2
TICKET_LIMIT = 4000
CHAT_LIMIT = 12000


class Files:
    """Each clone's tracked files (git ls-files), read again at most once a minute."""

    def __init__(self):
        self.cache = {}  # repo -> (read at, [relative paths])
        self.lock = threading.Lock()

    def of(self, repo):
        with self.lock:
            at, paths = self.cache.get(repo, (0, []))
            if time.time() - at < FILES_CACHE_SECONDS:
                return paths
        try:
            out = subprocess.run(['git', 'ls-files'], cwd=repo, capture_output=True, text=True, timeout=10).stdout
            paths = out.splitlines()
        except (OSError, subprocess.SubprocessError):
            paths = []
        with self.lock:
            self.cache[repo] = (time.time(), paths)
        return paths


def repos(app):
    return sorted(({'name': os.path.basename(path), 'path': path, 'project': project}
                   for project, path in app.service('repos').by_project().items()), key=lambda repo: repo['name'])


def _rank(rel, needle):
    name = rel.rsplit('/', 1)[-1].lower()
    if name.startswith(needle):
        return 3
    if needle in name:
        return 2
    return 1 if needle in rel.lower() else 0


def find_files(files, known, query):
    """Files whose path matches; `<repo>/rest` looks only in that repo, and there an empty rest lists its top files."""
    query = query.strip().lower()
    head, slash, rest = query.partition('/')
    inside = [repo for repo in known if slash and repo['name'].lower() == head]
    needle = rest if inside else query
    if not inside and len(needle) < MIN_FILE_QUERY:
        return []
    found = []
    for repo in inside or known:
        for rel in files.of(repo['path']):
            rank = _rank(rel, needle) if needle else (2 if '/' not in rel else 1)
            if rank:
                found.append((-rank, len(rel), repo, rel))
    found.sort(key=lambda f: (f[0], f[1]))
    return [{'repo': repo['name'], 'rel': rel, 'path': os.path.join(repo['path'], rel)}
            for _, _, repo, rel in found[:FILE_LIMIT]]


# What Claude is told

def _repo_note(known, ref):
    repo = next((r for r in known if r['path'] == ref.get('path')), None)
    return repo and f"{ref['label']} is the repo {repo['project']}, cloned at {repo['path']}"


def _file_note(known, ref):
    path = os.path.realpath(ref.get('path') or '')
    inside = any(path.startswith(os.path.realpath(r['path']) + os.sep) for r in known)
    return inside and os.path.isfile(path) and f"{ref['label']} is the file {path}"


def _ticket_note(app, ref):
    tickets = app.service('tickets')
    if not tickets:
        return None
    try:
        ticket = tickets.ticket(int(ref.get('projectId')), int(ref.get('iid')))
    except Exception:  # noqa: BLE001 — a ticket that's gone or closed is simply left out
        return None
    description = (ticket.get('description') or '(no description)').strip()
    if len(description) > TICKET_LIMIT:
        description = description[:TICKET_LIMIT] + '\n… (cut short; it is on GitLab in full)'
    return (f"{ref['label']} is GitLab ticket #{ticket['iid']} in {ticket['project']}: {ticket['title']}\n"
            f"{ticket['webUrl']}\nIts description:\n{description}")


def _chat_note(app, ref):
    chat = app.chats.get(ref.get('chatId') or '')
    if not chat:
        return None
    path = os.path.join(app.chats.folder, f'{chat.id}.events.jsonl')
    try:
        said = [f"{'User' if kind == 'user' else 'Claude'}: {text}" for _, kind, _, text in read_messages(path)]
    except OSError:
        said = []
    transcript = '\n\n'.join(said)
    if len(transcript) > CHAT_LIMIT:
        transcript = '… (earlier messages left out)\n\n' + transcript[-CHAT_LIMIT:]
    return (f"{ref['label']} is another Workbench chat, \"{chat.meta.get('title') or 'Chat'}\" (working in "
            f"{chat.meta.get('cwd')}). What was said in it:\n{transcript or '(nothing yet)'}")


def checked(app, refs):
    """The refs that still point at something, each with what to tell Claude about it."""
    known = repos(app)
    notes = {'repo': lambda ref: _repo_note(known, ref), 'file': lambda ref: _file_note(known, ref),
             'ticket': lambda ref: _ticket_note(app, ref), 'chat': lambda ref: _chat_note(app, ref)}
    found = []
    for ref in refs if isinstance(refs, list) else []:
        if not isinstance(ref, dict) or ref.get('kind') not in notes or not str(ref.get('label', '')).startswith('@'):
            continue
        note = notes[ref['kind']](ref)
        if note:
            found.append(({k: v for k, v in ref.items() if k in ('kind', 'label', 'path', 'projectId', 'iid', 'chatId')}, note))
    return found


def note(found):
    if not found:
        return ''
    return 'The user mentions these in their message:\n\n' + '\n\n'.join(text for _, text in found)


def incoming(app, body):
    """What a message's @ mentions stand for: (refs kept with the message, a note told to Claude before its text)."""
    found = checked(app, body.get('refs')) if (body.get('text') or '').strip() else []
    return [ref for ref, _ in found], note(found)


def fills(app):
    return {'chat.incoming': lambda body: incoming(app, body)}


def routes(app):
    files = Files()

    def mentions(query):
        known = repos(app)
        return {'repos': known, 'files': find_files(files, known, query.get('q', ''))}
    return {'GET /api/mentions': mentions}
