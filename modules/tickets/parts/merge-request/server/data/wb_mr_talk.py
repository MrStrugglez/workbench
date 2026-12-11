"""What was said and done on a merge request, oldest first: threads, plain comments and GitLab's own notes."""

import re
from collections import OrderedDict

import wb_git
import wb_gitlab

MENTION = re.compile(r'(?<![\w/])@([\w.-]*\w)')
TITLE_MARKS = re.compile(r'\{[-+]|[-+]\}')
TAG = re.compile(r'<[^>]+>')
CODE_KEPT = 200
_code = OrderedDict()


def talk(project_id, iid, repo):
    """[{id, kind: 'thread' | 'comment' | 'event', …}]. A thread can be resolved; all but events have notes [{id, who, username, mine, at, text (Markdown)}];
    one on a line has path, line and code [[number, text]]."""
    discussions = wb_gitlab.api_pages(f'projects/{project_id}/merge_requests/{iid}/discussions')
    me = wb_gitlab.username()
    names = {note['author']['username']: note['author'].get('name') for discussion in discussions for note in discussion.get('notes') or [] if note.get('author')}
    names[me] = wb_gitlab.me().get('name') or me
    found = [entry for discussion in discussions for entry in entries_of(project_id, discussion, names, me, repo)]
    return sorted(found, key=lambda entry: entry['at'] or '')


def entries_of(project_id, discussion, names, me, repo):
    notes = discussion.get('notes') or []
    events = [event_of(note, names, me) for note in notes if note.get('system')]
    notes = [note for note in notes if not note.get('system')]
    return events + ([thread_of(project_id, discussion['id'], notes, me, repo)] if notes else [])


def who_of(note, me):
    author = note.get('author') or {}
    return {'id': str(note['id']), 'who': author.get('name') or 'Someone', 'username': author.get('username') or '', 'mine': author.get('username') == me, 'at': note.get('created_at')}


def event_of(note, names, me):
    """GitLab's note in one line, people by their names: "requested review from Lena Vogt"."""
    first = TAG.sub('', (note.get('body') or '').strip().split('\n')[0])
    return {**who_of(note, me), 'kind': 'event', 'text': TITLE_MARKS.sub('', MENTION.sub(lambda found: names.get(found.group(1)) or found.group(0), first)).rstrip(':')}


def thread_of(project_id, discussion_id, notes, me, repo):
    resolvable = [note for note in notes if note.get('resolvable')]
    position = notes[0].get('position') or {}
    side = 'new' if position.get('new_line') is not None else 'old'
    path, line = position.get(f'{side}_path'), position.get(f'{side}_line')
    sha = position.get('head_sha' if side == 'new' else 'base_sha')
    closer = next((note['resolved_by'] for note in resolvable if note.get('resolved_by')), None)
    return {
        'id': discussion_id, 'kind': 'thread' if resolvable else 'comment', 'at': notes[0].get('created_at'), 'resolvable': bool(resolvable),
        'resolved': bool(resolvable) and all(note.get('resolved') for note in resolvable), 'resolvedBy': closer and (closer.get('name') or 'Someone'),
        'path': path, 'line': line, 'code': code_at(repo, sha, path, line) if line else [],
        'notes': [{**who_of(note, me), 'text': wb_gitlab.localize_uploads(note.get('body') or '', project_id)} for note in notes],
    }


def code_at(repo, sha, path, line):
    """The line and the one above it, where this clone has that commit."""
    key = repo, sha, path, line
    if key not in _code:
        wanted = [number for number in (line - 1, line) if number > 0] if repo and sha and wb_git.rev(repo, sha) else []
        found = [[number, text] for number, text in ((number, wb_git.file_line(repo, sha, path, number)) for number in wanted) if text is not None]
        if not found:
            return []
        _code[key] = found
        while len(_code) > CODE_KEPT:
            _code.popitem(last=False)
    return _code[key]
