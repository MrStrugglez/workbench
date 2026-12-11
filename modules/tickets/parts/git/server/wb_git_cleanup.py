"""Cleaning up after a merged ticket (rules 14 and 15): its worktree goes as Remove worktree does, and its local branch only when it's proven
merged, with a kept ref that brings it back."""

import wb_git
from wb_git_folders import the_folders
from wb_git_kept import all_of, keep_branch, REFS
from wb_git_run import read
from wb_git_state import commit_of, folders_of
from wb_git_told import require, told
from wb_shared import Conflict


class CleaningUp:
    def __init__(self, app):
        self.folders = the_folders(app)
        self.acts = self.folders.acts
        self.looks = self.acts.looks

    def about(self, query):
        """What the dialog says before you press: the files a copy is kept of, and whether the branch goes."""
        self.looks.cleaning.ask(self.looks.workspace(query)['merged'])
        state = self.looks.look(query)
        require(state, 'cleanUp')
        cleaning = state['cleanUp']
        kept = self.folders.require_disposable(state, cleaning['worktree']) if cleaning['worktree'] else []
        return {**cleaning, 'kept': kept}

    def clean_up(self, body):
        self.looks.cleaning.ask(self.looks.workspace(body)['merged'])  # GitLab is never asked while the clone's turn is held
        with told('move'), self.acts.turn(body, 'cleanUp'):
            state = self.acts.ready(body, 'cleanUp')
            cleaning = state['cleanUp']
            kept = self.folders.take_away(state) if cleaning['worktree'] else []
            deleted = bool(body.get('deleteBranch')) and cleaning['delete'] and self.delete_branch(state)
        return self.acts.answer(body, kept=kept, deleted=deleted)

    @staticmethod
    def delete_branch(state):
        """Keeps a ref to it, then deletes it, if it's still at the commit that was proven merged and checked out nowhere."""
        repo, branch = state['repo'], state['branch']
        tip = commit_of(repo, f'refs/heads/{branch}')
        if not tip or any(each['branch'] == branch for each in folders_of(repo)):
            raise Conflict(f'{branch} is checked out somewhere. It stays.')
        keep_branch(repo, state['key'], branch, tip)
        read(repo, 'update-ref', '-m', 'workbench: cleaned up', '-d', f'refs/heads/{branch}', tip)
        wb_git.git(repo, 'config', '--remove-section', f'branch.{branch}', check=False)
        return True

    def bring_back(self, body):
        """The local branch cleaning up deleted, at the commit it had."""
        with told('move'), self.acts.turn(body, 'bringBack'):
            state = self.looks.look(body)
            repo, branch = state['repo'], state['branch']
            copy = next((each for each in all_of(repo, f"{REFS}/{state['key']}") if each.get('branch') == branch and each['ref'].endswith(f"/{body.get('id')}")), None)
            if not copy:
                raise Conflict('That copy is no longer there.')
            if commit_of(repo, f'refs/heads/{branch}'):
                raise Conflict(f'{branch} is there already.')
            read(repo, 'branch', '--no-track', branch, copy['tip'])
        return self.acts.answer(body)


def routes(app):
    cleaning = CleaningUp(app)
    return {'GET /api/git/cleaning': cleaning.about, 'POST /api/git/clean-up': cleaning.clean_up, 'POST /api/git/bring-back': cleaning.bring_back}
