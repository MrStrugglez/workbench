"""A merge with conflicts, on the Git screen: each file's conflict, using one version of it and taking that back, committing the merge and
aborting it. Each keeps a copy of the files first, so what you resolved by hand comes back from it."""

import wb_git
from wb_git_acts import the_acts, written
from wb_git_conflicts import regions
from wb_git_history import LARGEST_FILE, MOST_LINES
from wb_git_kept import keep
from wb_git_files import SUBMODULE, as_it_is
from wb_git_resolve import OURS, THEIRS, abort, commit_merge, conflict_text, edited, known_blob, stage_resolved, unmerged, unresolve, use_version
from wb_git_run import read
from wb_git_snapshot import files_between, take
from wb_git_staged import index_entries, stage_again
from wb_git_told import told
from wb_shared import Conflict, NotFound


class Resolving:
    def __init__(self, app):
        self.acts = the_acts(app)

    def conflict(self, query):
        """A conflicted file's text in pieces (wb_git_conflicts.regions), by the id of the version on disk; or {binary} or {tooBig}."""
        repo, blob = self.acts.looks.workspace(query)['repo'], query.get('blob') or ''
        if not wb_git.BLOB_ID.match(blob) or not known_blob(repo, blob):
            raise NotFound('That version of the file is not on this Mac.')
        with told():
            if int(read(repo, 'cat-file', '-s', blob)) > LARGEST_FILE:
                return {'tooBig': True}
            text = conflict_text(repo, blob)
        if text is None:
            return {'binary': True}
        if text.count('\n') > MOST_LINES:
            return {'tooBig': True}
        return {'regions': regions(text)}

    def chosen(self, state, path):
        found = next((each for each in (state['merging'] or {}).get('files', []) if each['path'] == path), None)
        if not found:
            raise Conflict('The files changed since you looked. Look again.', {'kind': 'look'})
        return found

    def use_version(self, body):
        side = body.get('side')
        if side not in (OURS, THEIRS):
            raise Conflict('Choose this branch or the other one.')
        with told('choice'), self.acts.turn(body, 'useVersion'):
            state = self.acts.ready(body, 'useVersion')
            file = self.chosen(state, body.get('path'))
            stages = unmerged(state['folder']).get(file['path'])
            if not stages:
                raise Conflict(f"{file['path']} is resolved already. Undo that first.")
            keep(state['folder'], state['key'], f"using one version of {file['path']}", take(state['folder']), only=[file['path']])
            use_version(state['folder'], file['path'], side, stages)
        return self.acts.answer(body, used=side)

    def unresolve(self, body):
        """The conflict back, as git made it."""
        with told('undo'), self.acts.turn(body, 'useVersion'):
            state = self.acts.ready(body, 'useVersion')
            file = self.chosen(state, body.get('path'))
            if not file['undo']:
                raise Conflict(f"{file['path']} has nothing to undo.")
            keep(state['folder'], state['key'], f"undoing the resolution of {file['path']}", take(state['folder']), only=[file['path']])
            unresolve(state['folder'], file['path'], file['kind'])
        return self.acts.answer(body)

    def commit_merge(self, body):
        """The resolved files as shown, staged, and the merge committed; then what was staged before the merge is again."""
        words = written(body)
        with told('commit'), self.acts.turn(body, 'commitMerge'):
            state = self.acts.ready(body, 'commitMerge')
            folder = state['folder']
            now = as_it_is(files_between(folder, state['head'], state['seen']))
            paths = [each['path'] for each in state['merging']['files']]
            index = index_entries(folder, paths)
            # A submodule's resolution is the commit chosen for it, which only the index has: the snapshot has the one checked out.
            stage_resolved(folder, {path: index[path] if index.get(path, ('',))[0] == SUBMODULE else now.get(path, tracked_entry(folder, path)) for path in paths})
            made = commit_merge(folder, words)
            stage_again(folder)
        return self.acts.answer(body, commit=made)

    def abort(self, body):
        with told('abort'), self.acts.turn(body, 'abort'):
            state = self.acts.ready(body, 'abort')
            # What you resolved, and what you changed by hand since the merge began; not what the merge brought in.
            mine = [each['path'] for each in (state['merging'] or {}).get('files', [])] + edited(state['folder'])
            keep(state['folder'], state['key'], f"aborting the merge of {state['target']}", take(state['folder']), only=mine)
            abort(state['folder'])
            stage_again(state['folder'])
        return self.acts.answer(body)


def tracked_entry(folder, path):
    """A file that's the same as the last commit's isn't among the uncommitted ones: as the last commit has it."""
    line = read(folder, 'ls-tree', '-z', '--full-tree', 'HEAD', '--', path).strip('\0')
    if not line:
        return None
    mode, _, blob = line.split('\t', 1)[0].split(' ')
    return mode, blob


def routes(app):
    resolving = Resolving(app)
    return {'GET /api/git/conflict': resolving.conflict, 'POST /api/git/use-version': resolving.use_version, 'POST /api/git/unresolve': resolving.unresolve,
            'POST /api/git/commit-merge': resolving.commit_merge, 'POST /api/git/abort-merge': resolving.abort}
