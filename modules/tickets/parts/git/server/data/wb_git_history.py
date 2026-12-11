"""Reading the history, a commit and one file's change, by ids that never change."""

import functools
import re

import wb_git
from wb_git_run import asked, read, read_bytes, to_text
from wb_git_snapshot import empty_tree, files_between
from wb_git_state import merged

FIELDS = '%H%x1f%P%x1f%an%x1f%ae%x1f%ct%x1f%s%x1f%b'
LARGEST_FILE = 1_500_000
MOST_LINES = 20_000


def log(repo, *args, limit):
    """[{id, parents, author, email, at, subject, body}], newest first."""
    text = read(repo, 'log', '-z', f'-{limit}', '--encoding=UTF-8', f'--format={FIELDS}', *args, '--')
    found = []
    for entry in filter(None, text.split('\0')):
        commit, parents, author, email, at, subject, body = entry.split('\x1f', 6)
        found.append({'id': commit, 'parents': parents.split(), 'author': author, 'email': email, 'at': int(at) * 1000, 'subject': subject, 'body': body.strip()})
    return found


def start_of(repo, head, base):
    """Where the branch's own line leaves the base's: the last commit both have, going back along the branch."""
    line = read(repo, 'rev-list', '--first-parent', head, '--not', base).split()
    if not line:
        return read(repo, 'merge-base', head, base, ok=(0, 1)).strip() or None
    return asked(repo, 'rev-parse', '--verify', '--quiet', f'{line[-1]}^')


@functools.lru_cache(maxsize=128)
def changed_in(repo, commit):
    """The files a commit changed. A merge's are only those someone settled by hand: what git would have made of it against what was committed."""
    parents = read(repo, 'rev-list', '--parents', '-1', commit).split()[1:]
    if len(parents) > 2:
        return []
    before = parents[0] if len(parents) == 1 else merged(repo, *parents).tree if parents else None
    return files_between(repo, before, commit)


def file_change(repo, old, new):
    """The whole-file diff between two versions of a file (blob ids; None for no file): {hunks, additions, deletions}, or {binary} or {tooBig}."""
    empty = wb_git.empty_blob(repo)
    old, new = old or empty, new or empty
    if max(int(read(repo, 'cat-file', '-s', blob)) for blob in (old, new)) > LARGEST_FILE:
        return {'tooBig': True}
    return parsed(repo, old, new)


@functools.lru_cache(maxsize=64)
def parsed(repo, old, new):
    text = to_text(read_bytes(repo, 'diff', '--no-color', '--no-ext-diff', '--no-textconv', wb_git.WHOLE_FILE_CONTEXT, old, new, timeout=120))
    if text.count('\n') > MOST_LINES:
        return {'tooBig': True}
    files = wb_git.parse_diff(re.sub(r'\r(?=\n)', '', text))
    if not files:
        return {'hunks': [], 'additions': 0, 'deletions': 0}
    if files[0]['binary']:
        return {'binary': True}
    return {name: files[0][name] for name in ('hunks', 'additions', 'deletions')}


def patch(repo, old, new, paths, limit):
    """What changed in these files, as git writes it, cut short at the limit."""
    text = read_bytes(repo, 'diff-tree', '-p', '--no-color', '--no-ext-diff', '--no-textconv', wb_git.RENAMES, old or empty_tree(repo), new, '--', *paths, timeout=120).decode('utf-8', 'replace')
    return text if len(text) <= limit else text[:limit] + '\n… (diff cut short)'
