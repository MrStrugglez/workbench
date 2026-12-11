"""The folder menu: opening the folder, its setup, lending the branch to your clone and taking it back, and removing the worktree."""

import os

import wb_git
import wb_setup
from wb_git_acts import the_acts
from wb_git_hidden import hidden_edits
from wb_git_kept import keep
from wb_git_move import edited, forget_gone, has_own_work, is_at, loose_commits, move, opened_submodules, remove, repositories_inside, switch, switch_to_commit
from wb_git_rules import LOOK_AGAIN, named
from wb_git_run import GitFailed
from wb_git_snapshot import files_between, take
from wb_git_state import commit_of, folders_of
from wb_git_told import require, require_free, told
from wb_shared import Conflict, NotFound


class Folders:
    def __init__(self, app):
        self.app = app
        self.acts = the_acts(app)
        self.looks = self.acts.looks

    def open_in(self, body):
        """Opens the folder (with one of its files) in VS Code, Finder or Terminal."""
        state = self.looks.look(body)
        folder = state['folder'] or state['repo']
        if body.get('app') == 'finder':
            wb_setup.reveal(folder)
        elif body.get('app') == 'terminal':
            wb_setup.open_in_terminal(folder)
        else:
            wb_setup.open_in_vscode(folder, *file_in(folder, body.get('file')))
        return {'ok': True}

    # Setup

    def set_up(self, body):
        state = self.looks.look(body)
        require(state, 'setUp')
        self.looks.worktrees().set_up(state['repo'], state['project'], state['folder'])
        return self.acts.answer(body)

    def setup_log(self, query):
        state = self.looks.look(query)
        worktrees = self.looks.worktrees()
        path = (state['worktree'] or {}).get('path')
        return {'log': (worktrees.setup_log(path) if worktrees and path else None) or '', 'setup': state['setup']}

    # The branch between its folders

    def lend(self, body):
        with told('move'), self.acts.turn(body, 'lend'):
            state = self.acts.ready(body, 'lend')
            repo, branch, worktrees = state['repo'], state['branch'], self.looks.worktrees()
            require_free(repo)
            before = worktrees.lent_from(repo, branch)
            worktrees.remember_lent(repo, branch, wb_git.current_branch(repo))
            try:
                move(state['folder'], lambda: switch(state['folder'], None), lambda: switch(repo, branch), branch)
            except GitFailed:
                worktrees.remember_lent(repo, branch, before)
                raise
        return self.acts.answer(body)

    def hand_back(self, body):
        with told('move'), self.acts.turn(body, 'handBack'):
            state = self.acts.ready(body, 'handBack')
            repo, branch, worktrees = state['repo'], state['branch'], self.looks.worktrees()
            made = []
            if state['worktree']:
                require_free(state['worktree']['path'])
                take_it = lambda: switch(state['worktree']['path'], branch)
            else:
                take_it = lambda: made.append(self.open_worktree(body, state))
            move(repo, lambda: self.leave(state), take_it, branch)
            worktrees.remember_lent(repo, branch, None)
        self.set_up_new(state, made)
        return self.acts.answer(body)

    @staticmethod
    def leave(state):
        """The clone goes to what it was on before, else to the base, unless a worktree has that; else it stays without a branch at GitLab's base."""
        repo = state['repo']
        taken = {each['branch'] for each in folders_of(repo)}
        back = next((name for name in (state['back'], state['target']) if name not in taken and commit_of(repo, f'refs/heads/{name}')), None)
        if back:
            switch(repo, back)
        else:
            switch_to_commit(repo, state['base'] or state['head'])

    def open(self, body):
        """A worktree for a branch that's checked out nowhere: the one it had, or a new one."""
        with told('move'), self.acts.turn(body, 'open'):
            state = self.acts.ready(body, 'open')
            made = [self.open_worktree(body, state)]
        self.set_up_new(state, made)
        return self.acts.answer(body)

    def open_worktree(self, body, state):
        """(its folder, whether it's new). git first forgets folders that were deleted by hand."""
        forget_gone(state['repo'])
        if state['worktree']:
            switch(state['worktree']['path'], state['branch'])
            return state['worktree']['path'], False
        worktrees, iid = self.looks.worktrees(), self.looks.ticket(body)['iid']
        try:
            return worktrees.open(state['repo'], iid, state['branch'], f"origin/{state['target']}", fetch=False)
        except (Conflict, wb_git.GitError) as error:
            path = worktrees.path(state['repo'], iid)
            if os.path.isdir(path) and is_at(path, state['branch'], None):
                return path, True  # only a hook after the checkout failed
            raise GitFailed(str(error), 'worktree')

    def set_up_new(self, state, made):
        for path, new in made:
            if new:
                self.looks.worktrees().set_up(state['repo'], state['project'], path)

    # Removing

    def remove(self, body):
        with told('move'), self.acts.turn(body, 'remove'):
            state = self.acts.ready(body, 'remove')
            kept = self.take_away(state)
        return self.acts.answer(body, kept=kept)

    def take_away(self, state):
        """Removes the worktree's folder, keeping a copy of what's nowhere else first. The files a copy was kept of."""
        path, repo = state['worktree']['path'], state['repo']
        kept = self.require_disposable(state, path)
        now = take(path)
        if now.nested or files_between(path, now.head, now.seen):
            raise Conflict(LOOK_AGAIN, {'kind': 'look'})
        if kept:
            keep(path, state['key'], 'removing the worktree', now, kept)
        remove(repo, path)
        self.app.service('repos').forget(worktrees_only=True)
        return kept

    def require_disposable(self, state, path):
        """Refuses when something would go that's nowhere else; the files a copy is kept of: ignored ones copied in at setup that were edited,
        and edits git was told not to look at."""
        if loose_commits(path):
            raise Conflict("The worktree is on commits that no branch has. Put them on a branch first.")
        submodules = opened_submodules(path)
        if submodules:
            raise Conflict(f'{named(submodules)} is a submodule, and git only removes a worktree without those. Take it out with git submodule deinit first.')
        working = next((repo for repo in repositories_inside(path) if has_own_work(repo)), None)
        if working:
            raise Conflict(f'{os.path.relpath(working, path)} is a git repository of its own with work that is nowhere else. Move it away first.')
        copied = edited(state['repo'], path, self.looks.worktrees().setup_files(state['project'], path))
        return list(dict.fromkeys([*copied, *hidden_edits(path)]))

    def about_removing(self, query):
        """What the dialog names before you press: the files a copy is kept of."""
        state = self.looks.look(query)
        require(state, 'remove')
        return {'kept': self.require_disposable(state, state['worktree']['path'])}


def file_in(folder, path):
    """[the file's full path] when it's in the folder and there, [] for none asked."""
    if not path:
        return []
    full = os.path.normpath(os.path.join(folder, path))
    if not full.startswith(folder.rstrip(os.sep) + os.sep) or not os.path.lexists(full):
        raise NotFound(f'{path} is no longer there.')
    return [full]


_made = []


def the_folders(app):
    if not _made:
        _made.append(Folders(app))
    return _made[0]


def routes(app):
    folders = the_folders(app)
    return {
        'POST /api/git/open-in': folders.open_in,
        'POST /api/git/set-up': folders.set_up,
        'GET /api/git/setup-log': folders.setup_log,
        'POST /api/git/lend': folders.lend,
        'POST /api/git/hand-back': folders.hand_back,
        'POST /api/git/open-worktree': folders.open,
        'GET /api/git/removing': folders.about_removing,
        'POST /api/git/remove-worktree': folders.remove,
    }
