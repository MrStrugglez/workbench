"""Local code reviews: line comments on a ticket's diff, kept in reviews/<ticket>.json and never sent to GitLab.

Files can be marked reviewed ('approved' in the data): that keeps the version you reviewed, so the page can show what
changed since, and every review round tells Claude which files to keep as they are.

A round goes to the ticket's chat as one message, on one of two tracks kept apart: 'mine' (your own comments and
replies) or 'gitlab' (colleagues' threads from the MR you picked). Claude answers each comment by id in a
"## Review replies" section, which is read back onto the threads; only you resolve one. Its answers to
GitLab threads stay here, for you only. Claude can also be asked for a self-review: its "## Review suggestions" come
back as suggested comments for you to keep or dismiss."""

import json
import os
import re
import threading
import time

LANGUAGES = {
    '.dart': 'dart', '.js': 'js', '.ts': 'ts', '.tsx': 'tsx', '.py': 'python', '.css': 'css', '.html': 'html',
    '.json': 'json', '.md': 'markdown', '.yaml': 'yaml', '.yml': 'yaml', '.kt': 'kotlin', '.swift': 'swift',
    '.cpp': 'cpp', '.h': 'cpp', '.sh': 'bash', '.gradle': 'groovy', '.xml': 'xml',
}
REPLIES_SECTION = re.compile(r'^#+\s*Review replies\s*$', re.IGNORECASE | re.MULTILINE)
REPLY_LINE = re.compile(
    r"^\s*[-*]?\s*`?(c\d+|g[0-9a-f]{6})`?\s*[:\-–—]\s*(fixed|done|question|won'?t fix|not fixing|answered|reply|declined)\s*[:\-–—]?\s*(.*)$",
    re.IGNORECASE)
SUGGESTIONS_SECTION = re.compile(r'^#+\s*Review suggestions\s*$', re.IGNORECASE | re.MULTILINE)
SUGGESTION_LINE = re.compile(r'^\s*[-*]\s*`?([^`\s:]+):(\d+)(?:-(\d+))?`?\s*[:\-–—]+\s*(.+)$')
MAX_SUGGESTIONS = 30
HOW_TO_ANSWER = """Reviews arrive as a message starting "Review round" (the user's own comments) or "GitLab feedback round"
(colleagues' comments from the merge request, which the user picked for you). Each comment has an id in brackets, then
where it is, the code and the comment; a follow-up shows the earlier exchange. For each one, make the change it asks
for, or reply if you disagree or need to ask. A ```suggestion block is the exact code wanted in place of the commented
lines. Never post, reply, resolve or approve anything on GitLab: the user answers colleagues there themselves.
"Reviewed files" lists the files the user has checked and is happy with; later rounds only send the changes ("Newly
reviewed", "No longer reviewed"). Leave those files alone unless a comment needs a change there, and then say which and
why.
End your reply with a "## Review replies" section: one line for each id in the round's last line, with the id exactly as
written: "- <id>: <fixed | question | won't fix> — <short note>".
A message starting "Self-review" asks you to review the changes yourself without editing files, and to end with a
"## Review suggestions" section as it describes."""
IMAGE_ID = re.compile(r'^[0-9a-f]{40}\.(png|jpg|gif|webp)$')

_lock = threading.RLock()


def _now():
    return int(time.time() * 1000)


class Reviews:
    def __init__(self, folder):
        self.folder = folder
        os.makedirs(folder, exist_ok=True)

    def _path(self, key):
        return os.path.join(self.folder, f'{key}.json')

    def load(self, key):
        with _lock:
            try:
                with open(self._path(key), encoding='utf-8') as file:
                    return json.load(file)
            except (OSError, ValueError):
                return {'threads': [], 'rounds': [], 'nextId': 1}

    def save(self, key, data):
        with _lock:
            with open(self._path(key), 'w', encoding='utf-8') as file:
                json.dump(data, file)

    # Threads

    def change(self, key, action, payload):
        with _lock:
            data = self.load(key)
            thread = next((t for t in data['threads'] if t['id'] == payload.get('id')), None)

            if action == 'create':
                thread = {
                    'id': f"c{data['nextId']}", 'path': payload['path'], 'side': payload['side'],
                    'line': int(payload['line']), 'endLine': int(payload.get('endLine') or payload['line']),
                    'snippet': payload.get('snippet') or [], 'body': payload['body'].strip(), 'status': 'draft',
                    'round': None, 'replies': [], 'createdAt': _now(), 'images': _images(payload),
                }
                data['nextId'] += 1
                data['threads'].append(thread)
            elif action == 'approve':
                approved = data.setdefault('approved', {})
                approved.pop(payload.get('oldPath') or '', None)
                approved[payload['path']] = {'version': payload['version'], 'at': _now(), 'base': payload.get('base')}
            elif action == 'unapprove':
                for path in (payload['path'], payload.get('oldPath')):
                    data.setdefault('approved', {}).pop(path or '', None)
            elif thread is None:
                raise KeyError('No such comment')
            elif action == 'edit':
                thread['body'] = payload['body'].strip()
                if 'images' in payload:
                    thread['images'] = _images(payload)
            elif action == 'delete' and thread['status'] in ('draft', 'suggested'):
                data['threads'].remove(thread)
            elif action == 'keep' and thread['status'] == 'suggested':
                thread['status'] = 'draft'
                thread.pop('by', None)
                thread['body'] = (payload.get('body') or thread['body']).strip()
            elif action == 'resolve':
                thread.update(status='resolved', resolvedBy='you')
            elif action == 'reopen':
                thread['status'] = 'open'
                thread.pop('resolvedBy', None)
            elif action == 'reply':
                thread['replies'].append({'who': 'you', 'body': payload['body'].strip(), 'at': _now(), 'draft': True,
                                          'images': _images(payload)})
                if thread['status'] in ('resolved', 'suggested'):
                    thread['status'] = 'open'
                    thread.pop('resolvedBy', None)
            elif action == 'delete-reply':
                thread['replies'] = [r for i, r in enumerate(thread['replies'])
                                     if not (i == int(payload['index']) and r.get('draft'))]

            self.save(key, data)
            return data

    def set_marks(self, key, change):
        """change(marks) → the files' Reviewed marks as they should be (domain/wb_marks)."""
        with _lock:
            data = self.load(key)
            data['approved'] = change(data.get('approved') or {})
            self.save(key, data)
            return data

    # Self-review: Claude's own look at the changes, as suggested comments

    def ask_self_review(self, key):
        with _lock:
            data = self.load(key)
            data['selfReview'] = {'at': _now()}
            self.save(key, data)

    def apply_suggestions(self, key, text, folder):
        """Reads the "## Review suggestions" section of Claude's answer to a self-review into suggested comments, each
        on the lines it names as they are on disk now."""
        section = SUGGESTIONS_SECTION.search(text)
        if not section:
            return False
        with _lock:
            data = self.load(key)
            if not data.pop('selfReview', None):
                return False
            for line in text[section.end():].splitlines()[:200]:
                match = SUGGESTION_LINE.match(line)
                if not match:
                    continue
                if sum(1 for t in data['threads'] if t['status'] == 'suggested') >= MAX_SUGGESTIONS:
                    break
                path, start = _relative(match.group(1)), int(match.group(2))
                end = max(start, int(match.group(3) or start))
                snippet = _lines(folder, path, start, end)
                if snippet is None:
                    continue
                data['threads'].append({
                    'id': f"c{data['nextId']}", 'path': path, 'side': 'new', 'line': start, 'endLine': end,
                    'snippet': snippet, 'body': match.group(4).strip(), 'status': 'suggested', 'by': 'claude',
                    'round': None, 'replies': [], 'createdAt': _now(), 'images': [],
                })
                data['nextId'] += 1
            self.save(key, data)
            return True

    @staticmethod
    def has_drafts(data):
        return any(t['status'] == 'draft' or any(r.get('draft') for r in t['replies']) for t in data['threads'])

    # Submitting

    def submit(self, key, summary, branch, tree_commit, gitlab_threads=(), track='mine'):
        """Starts a new round on one track and returns the message for Claude: on 'mine' every draft and draft reply
        goes; on 'gitlab' only the GitLab threads picked, as they are (they stay untouched on GitLab)."""
        with _lock:
            data = self.load(key)
            if track == 'gitlab':
                new, follow_ups, summary = [], [], ''
                if not gitlab_threads:
                    raise ValueError('Pick a GitLab thread to send first.')
            else:
                gitlab_threads = ()
                new = [t for t in data['threads'] if t['status'] == 'draft']
                follow_ups = [t for t in data['threads'] if t['status'] not in ('draft', 'suggested') and any(r.get('draft') for r in t['replies'])]
                if not new and not follow_ups and not summary.strip():
                    raise ValueError('Nothing to submit: add a comment first.')

            number = len(data['rounds']) + 1
            approved = sorted(data.get('approved') or {})
            approved_before = data['rounds'][-1].get('approved') if data['rounds'] else []
            message, images = build_message(number, branch, summary, new, follow_ups, gitlab_threads, approved, approved_before, track)
            for thread in new:
                thread['status'] = 'open'
                thread['round'] = number
            for thread in follow_ups:
                thread['status'] = 'open'
                thread['round'] = number
                for reply in thread['replies']:
                    reply.pop('draft', None)
            data['rounds'].append({'number': number, 'at': _now(), 'commit': tree_commit, 'track': track,
                                   'comments': [t['id'] for t in new + follow_ups] + [g['short'] for g in gitlab_threads],
                                   'approved': approved})
            self.save(key, data)
            return message, images, data

    def apply_replies(self, key, text):
        """Reads Claude's "## Review replies" section onto its threads, each as an answer to the latest round it was in
        (Claude may be answering a round sent before the newest one). Whatever it says, the thread stays yours to resolve."""
        section = REPLIES_SECTION.search(text)
        if not section:
            return False
        with _lock:
            data = self.load(key)
            if not data['rounds']:
                return False
            changed = False
            for line in text[section.end():].splitlines():
                match = REPLY_LINE.match(line)
                if not match:
                    continue
                thread_id, verdict = match.group(1).lower(), match.group(2).lower()
                number = _latest_round_with(data['rounds'], thread_id)
                if number is None:
                    continue
                reply = {'who': 'claude', 'verdict': verdict, 'body': match.group(3).strip(), 'at': _now(), 'round': number}
                if thread_id.startswith('g'):
                    replies = data.setdefault('gitlab', {}).setdefault(thread_id, [])
                    if not any(r.get('round') == number for r in replies):
                        replies.append(reply)
                        changed = True
                    continue
                thread = next((t for t in data['threads'] if t['id'] == thread_id), None)
                if thread is None or any(r['who'] == 'claude' and r.get('round') == number for r in thread['replies']):
                    continue
                thread['replies'].append(reply)
                changed = True
            if changed:
                self.save(key, data)
            return changed


def _relative(path):
    return path[2:] if path.startswith('./') else path


def _latest_round_with(rounds, thread_id):
    for round_ in reversed(rounds):
        if thread_id in (round_.get('comments') or ()):
            return round_['number']
    return None


def build_message(number, branch, summary, new, follow_ups, gitlab_threads=(), approved=(), approved_before=None, track='mine'):
    """The round's comments only: how to answer them is in the chat's system prompt, so it isn't resent every round.
    `approved_before` is what the last round sent (None when unknown), so only the approval changes go again.
    Returns (message, image ids): screenshots on comments go with the message, numbered where they belong."""
    images = []

    def shots(ids):
        if not ids:
            return ''
        numbers = [len(images) + i + 1 for i in range(len(ids))]
        images.extend(ids)
        return f"\nScreenshot{'s' if len(ids) > 1 else ''}: {', '.join(f'image {n}' for n in numbers)} (attached)"
    count = len(new) + len(follow_ups) + len(gitlab_threads)
    kind = 'GitLab feedback round' if track == 'gitlab' else 'Review round'
    parts = [f'{kind} {number} on `{branch}` ({count} comment{"s" if count != 1 else ""}).']
    if summary.strip():
        parts.append(f'Overall: {summary.strip()}')
    parts += _approvals(approved, approved_before)

    for thread in new:
        parts.append(f"[{thread['id']}] {_where(thread)}\n{_code(thread)}\n{thread['body']}{shots(thread.get('images'))}")
    for thread in follow_ups:
        new_images = [i for r in thread['replies'] if r.get('draft') for i in r.get('images') or []]
        parts.append(f"[{thread['id']}] follow-up on {_where(thread)}\n{_follow_up(thread)}{shots(new_images)}")
    for thread in gitlab_threads:
        where = f"{thread['path']}:{thread['line']}" if thread.get('path') else 'the MR as a whole'
        code = f"\n```{LANGUAGES.get(os.path.splitext(thread['path'])[1], '')}\n{thread['lineText']}\n```" if thread.get('lineText') is not None else ''
        notes = '\n'.join(f"{note['author']}{' (the user)' if note.get('mine') else ''}: {note['body']}" for note in thread['notes'])
        parts.append(f"[{thread['short']}] a colleague's thread on GitLab, on {where}{code}\n{notes}")

    ids = [t['id'] for t in new + follow_ups] + [t['short'] for t in gitlab_threads]
    if ids:
        parts.append(f"Review replies for: {', '.join(ids)}")
    return '\n\n'.join(parts), images


def _lines(folder, path, start, end):
    """Lines start..end of a file in the folder, or None when it isn't there (or the path leaves the folder)."""
    full = os.path.realpath(os.path.join(folder, path))
    if not full.startswith(os.path.realpath(folder) + os.sep):
        return None
    try:
        with open(full, encoding='utf-8', errors='replace') as file:
            lines = file.read().split('\n')
    except OSError:
        return None
    if start > len(lines):
        return None
    return lines[start - 1:min(end, len(lines))]


def _images(payload):
    """The image ids pasted into a comment or reply (well-formed ones only)."""
    return [i for i in payload.get('images') or [] if isinstance(i, str) and IMAGE_ID.match(i)][:10]


def _approvals(approved, approved_before):
    if approved_before is None:
        return [f'Reviewed files: {_paths(approved)}'] if approved else []
    added = [p for p in approved if p not in approved_before]
    removed = [p for p in approved_before if p not in approved]
    lines = [f'Newly reviewed: {_paths(added)}'] if added else []
    if removed:
        lines.append(f'No longer reviewed: {_paths(removed)}')
    return lines


def _paths(paths):
    """Paths grouped by folder, so long lists of approved files don't repeat the same folders."""
    folders = {}
    for path in sorted(paths):
        folder, name = os.path.split(path)
        folders.setdefault(folder, []).append(name)
    return '; '.join(f"{folder + '/' if folder else ''}{{{', '.join(names)}}}" if len(names) > 1
                     else os.path.join(folder, names[0]) for folder, names in folders.items())


def _follow_up(thread):
    """Your first comment, Claude's last answer and what's new since: the earlier back-and-forth is already in the chat."""
    sent = [r for r in thread['replies'] if not r.get('draft')]
    latest = next((r for r in reversed(sent) if r['who'] != 'you'), None)
    lines = [f"{'You suggested' if thread.get('by') == 'claude' else 'My comment'}: {thread['body']}"]
    if latest:
        lines.append(f"You: {latest['body']}")
    lines += [f"Me: {r['body']}" for r in thread['replies'] if r.get('draft')]
    return '\n'.join(lines)


def _where(thread):
    """path:line, unquoted, so VS Code and the terminal turn it into a link to that line."""
    lines = '' if thread['endLine'] == thread['line'] else f" (lines {thread['line']}-{thread['endLine']})"
    side = ' (a removed line)' if thread['side'] == 'old' else ''
    return f"{thread['path']}:{thread['line']}{lines}{side}"


def _code(thread):
    if not thread['snippet']:
        return ''
    language = LANGUAGES.get(os.path.splitext(thread['path'])[1], '')
    return f"```{language}\n" + '\n'.join(thread['snippet']) + '\n```'
