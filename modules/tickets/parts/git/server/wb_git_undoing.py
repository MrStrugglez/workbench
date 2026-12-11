"""Taking work back and setting it aside, from the Git screen: undo the newest commit (and that undo), discard files, stash and restore a
stash (rules 8, 9 and 12). Each keeps a copy of the files first and does nothing when that fails."""

import wb_git
from wb_git_acts import the_acts
from wb_git_files import NO_FILE, SUBMODULE, as_it_is, names_of
from wb_git_kept import entries, keep, listed, settle
from wb_git_look import lies_there
from wb_git_hidden import hidden_edits
from wb_git_rules import NEW_COMMIT, named
from wb_git_run import GitFailed, read
from wb_git_snapshot import files_between, take
from wb_git_discard import discard, in_the_way, redo_commit, tracked, undo_commit
from wb_git_stash import apply, base_of, changes_of, drop, is_listed, mark_put_back, push, stashes
from wb_git_told import told
from wb_shared import Conflict

DOES_NOT_FIT = "These changes don't fit the newer commits. The stash is kept."


class Undoing:
    def __init__(self, app):
        self.acts = the_acts(app)

    # Rule 8

    def undo_commit(self, body):
        with told('undo'), self.acts.turn(body, 'undoCommit'):
            state = self.acts.ready(body, 'undoCommit')
            commit = state['head']
            if body.get('commit') != commit:
                raise Conflict(NEW_COMMIT, {'kind': 'look'})
            parent = read(state['folder'], 'rev-parse', f'{commit}^').strip()
            message = read(state['folder'], 'log', '-1', '--format=%B', commit).strip()
            paths = names_of(files_between(state['folder'], parent, commit))
            keep(state['folder'], state['key'], 'undoing a commit', take(state['folder']), only=paths)
            undo_commit(state['folder'], commit, parent)
        subject, _, text = message.partition('\n')
        return self.acts.answer(body, undone={'commit': commit, 'message': subject.strip(), 'description': text.strip(), 'paths': paths})

    def redo_commit(self, body):
        """Undo of Undo commit: the commit back, if nothing came on the branch since."""
        commit = body.get('commit') or ''
        with told('undo'), self.acts.turn(body, 'undoCommit'):
            state = self.acts.ready(body, 'redoCommit')
            if not wb_git.BLOB_ID.match(commit) or not state['head'] or read(state['folder'], 'rev-parse', f'{commit}^').strip() != state['head']:
                raise Conflict(NEW_COMMIT, {'kind': 'look'})
            paths = names_of(files_between(state['folder'], state['head'], commit))
            keep(state['folder'], state['key'], 'putting a commit back', take(state['folder']), only=paths)
            redo_commit(state['folder'], commit, state['head'])
        return self.acts.answer(body)

    # Rule 9

    def discard(self, body):
        with told('discard'), self.acts.turn(body, 'discard'):
            state = self.acts.ready(body, 'discard')
            folder = state['folder']
            shown = {each['path']: each for each in files_between(folder, state['head'], state['seen'])}
            asked = body.get('paths') or []
            if not asked or any(path not in shown for path in asked):
                raise Conflict('The files changed since you looked. Look again.', {'kind': 'look'})
            files = [shown[path] for path in asked]
            require_no_submodule(files)
            require_room(folder, files, 'Discarding')
            snapshot = take(folder)
            ref = keep(folder, state['key'], 'discarding', snapshot, only=names_of(files))
            require_kept(folder, ref, files)
            discard(folder, names_of(files))
        return self.acts.answer(body, discarded=[each['path'] for each in files], copy=ref.rsplit('/', 1)[-1])

    # Rule 12

    def stash(self, body):
        with told('stash'), self.acts.turn(body, 'stash'):
            state = self.acts.ready(body, 'stash')
            folder = state['folder']
            files = files_between(folder, state['head'], state['seen'])
            require_no_submodule(files)
            require_room(folder, files, 'Stashing')
            ref = keep(folder, state['key'], 'stashing', take(folder), only=names_of(files))
            made = push(folder, names_of(files), f"#{body.get('iid')}")
            if ref:
                settle(folder, ref)
        return self.acts.answer(body, stashed=len(files), stash=made)

    def unstash(self, body):
        with told('restore'), self.acts.turn(body, 'unstash'):
            state = self.acts.ready(body, 'unstash')
            folder, stash = state['folder'], body.get('id') or ''
            if not any(each['id'] == stash for each in stashes(folder, state['branch'])) or not is_listed(folder, stash):
                raise Conflict('That stash is no longer there.')
            changed, new = changes_of(folder, stash)
            require_free(state, changed, new)
            keep(folder, state['key'], 'restoring a stash', take(folder), only=[*changed, *new])
            try:
                apply(folder, stash, base_of(folder, stash) == state['head'])
            except GitFailed:
                put_as_before(folder, changed, new)
                raise Conflict(DOES_NOT_FIT, {'kind': 'stashKept'})
            try:
                drop(folder, stash)
            except GitFailed:
                mark_put_back(folder, stash)
        return self.acts.answer(body, restored=sorted({*changed, *new}))


def require_no_submodule(files):
    """Discarding or stashing a submodule would change which of its commits it's at, or not, depending on git's settings."""
    found = [each['path'] for each in files if SUBMODULE in (each['mode'], each['oldMode'])]
    if found:
        raise Conflict(f'{found[0]} is a submodule. Workbench leaves its commit as it is: change it in Terminal.')


def require_room(folder, files, doing):
    """A deleted file comes back only where nothing else lies: git would write over it, or take a folder away with what's in it."""
    found = in_the_way(folder, [each['path'] for each in files if each['mode'] == NO_FILE])
    if not found:
        return
    path, what, where = found
    if what == 'folder':
        raise Conflict(f"{path} is a folder now. {doing} the file would delete it with what's in it: move the folder away first.")
    if what == 'file':
        raise Conflict(f"{path} is no longer tracked, but it's still on disk and {doing.lower()} would write over it. Move it away first.")
    raise Conflict(f'{where} is a file now. {doing} {path} would replace it: move it away first.')


def require_kept(folder, ref, files):
    """The copy has each of these files as shown, or nothing is discarded."""
    wanted = as_it_is(files)
    copy = next((each for each in listed(folder, ref.split('/')[-2]) if each['ref'] == ref), None) if ref else None
    kept = entries(folder, copy) if copy else {}
    if any(path not in kept or kept[path] != entry for path, entry in wanted.items()):
        raise Conflict("A copy of your files couldn't be kept, so nothing was discarded.")


def require_free(state, changed, new):
    """None of the stash's files is changed now, has edits git was told not to look at, or (for its new ones) has something in its place."""
    folder = state['folder']
    mine, hidden = set(names_of(state['files'])), hidden_edits(folder)
    busy = [path for path in changed if path in mine or path in hidden]
    busy += [path for path in new if path in mine or lies_there(folder, path)]
    if busy:
        raise Conflict(f"{named(busy)} {'has' if len(busy) == 1 else 'have'} changed since. Commit or stash {'it' if len(busy) == 1 else 'them'} first.")


def put_as_before(folder, changed, new):
    """After a stash that didn't fit: the files it touched as the last commit has them, which is how they were (require_free)."""
    known = tracked(folder, list(changed))
    if known:
        read(folder, 'restore', '--source=HEAD', '--staged', '--worktree', '--', *sorted(known))
    discard(folder, [path for path in new if path not in known])


def routes(app):
    undoing = Undoing(app)
    return {'POST /api/git/undo-commit': undoing.undo_commit, 'POST /api/git/redo-commit': undoing.redo_commit, 'POST /api/git/discard': undoing.discard,
            'POST /api/git/stash': undoing.stash, 'POST /api/git/unstash': undoing.unstash}

