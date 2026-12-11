"""Moving a ticket's branch between folders (wb_worktrees does the git side): opening the ticket's worktree, lending
its branch to your clone and back (lent.json remembers what the clone was on), switching the clone's branch, removing
a worktree, and Settings' list of worktrees. A branch only moves out of a folder when Claude isn't working there and
nothing there is uncommitted. Tickets reach it as its service (opening and lending a ticket's branch are their routes)."""

import os

import wb_git
import wb_git_turn
import wb_gitlab
import wb_worktrees
from wb_gitlab import GitLabError
from wb_shared import Conflict, NotFound


class Worktrees:
    def __init__(self, app):
        self.app = app

    def repos(self):
        return self.app.service('repos')

    def root(self):
        """The folder Workbench's worktrees are in."""
        return os.path.realpath(wb_worktrees.root_for(self.repos().roots()))

    def path(self, repo, iid):
        return wb_worktrees.path_for(self.repos().roots(), repo, iid)

    def place(self, repo, branch, iid, current):
        """Where the ticket's branch is checked out, and its worktree folder: see wb_worktrees.place_of."""
        return wb_worktrees.place_of(repo, branch, self.path(repo, iid), current)

    @staticmethod
    def setup_state(path):
        return wb_worktrees.setup_state(path)

    def switch_to(self, repo, branch, base):
        if wb_git.current_branch(repo) == branch:
            return
        holder = next((w['path'] for w in wb_worktrees.listing(repo) if w['branch'] == branch), None)
        if holder:
            raise Conflict(f'{branch} is checked out in its worktree ({holder}). Use "Try it in my clone" to move it here.')
        self.app.require_quiet(repo, f"this clone ({wb_git.current_branch(repo) or 'a detached HEAD'})")
        fetch_for(repo, branch, base)
        with wb_git_turn.turn(repo, 'switch'):
            wb_git.switch_branch(repo, branch, base)

    def open(self, repo, iid, branch, base, fetch=True):
        """The ticket's worktree with the branch checked out: the one it has (checked out again if it was lent out), or
        a new one. Returns (its folder, whether it's new). fetch=False: the branch is here already."""
        path = self.path(repo, iid)
        mine = next((w for w in wb_worktrees.listing(repo) if w['path'] == path), None)
        if mine:
            if mine['branch'] not in (None, branch):
                raise Conflict(f"{path} has {mine['branch']} checked out, not {branch}.")
            if mine['branch'] is None:
                with wb_git_turn.turn(repo, 'switch'):
                    wb_worktrees.attach(path, branch)
            return path, False
        if os.path.exists(path):
            raise Conflict(f'{path} is in the way of the ticket\'s worktree: move or delete it first.')
        if fetch:
            fetch_for(repo, branch, base)
        with wb_git_turn.turn(repo, 'switch'):
            wb_worktrees.create(repo, path, branch, base)
        self.repos().forget(worktrees_only=True)
        return path, True

    def set_up(self, repo, project, path, then=None):
        """Copies the gitignored files the clone's settings list (and Claude's local settings), then runs its setup command."""
        setup = self.app.config().get('worktreeSetup', {}).get(project, {})
        wb_worktrees.copy_setup_files(repo, path, setup.get('copy', []))
        wb_worktrees.start_setup(path, setup.get('setup'), then)

    def copy_missing(self, repo, project, path):
        """The gitignored files Settings copies into new worktrees, into an older one that lacks them; files already there stay (tasks.md, rule 35)."""
        setup = self.app.config().get('worktreeSetup', {}).get(project, {})
        return wb_worktrees.copy_setup_files(repo, path, setup.get('copy', []))

    def setup_command(self, project):
        return self.app.config().get('worktreeSetup', {}).get(project, {}).get('setup') or None

    def setup_files(self, project, path):
        """The gitignored files in a worktree that were copied in at setup, or would be."""
        return wb_worktrees.setup_files(path, self.app.config().get('worktreeSetup', {}).get(project, {}).get('copy', []))

    @staticmethod
    def setup_log(path):
        return wb_worktrees.setup_log(path)

    def open_for(self, workspace, iid, project):
        """Puts a ticket's branch (its workspace, from tickets) in its worktree: a new one, or back from the clone
        (which goes back to the branch it was on before, else the target)."""
        repo, branch, target = workspace['repo'], workspace['branch'], workspace['target']
        if workspace['place'] == 'worktree':
            return {'ok': True}
        if not workspace['localBranch'] and not workspace['remoteBranch']:
            raise Conflict('Start work on the ticket first: there is no branch yet.')
        if workspace['place'] == 'clone':
            back = self.lent_from(repo, branch)
            if not back or any(w['branch'] == back for w in wb_worktrees.listing(repo)):
                back = target
            self.switch_to(repo, back, f'origin/{back}')
        self.remember_lent(repo, branch, None)
        path, created = self.open(repo, iid, branch, f'origin/{target}')
        if created:
            self.set_up(repo, project, path)
        return {'ok': True}

    def lend_for(self, workspace):
        if workspace['place'] != 'worktree':
            raise Conflict(f"{workspace['branch']} isn't in its worktree.")
        self.lend(workspace['repo'], workspace['folder'], workspace['branch'])
        return {'ok': True}

    def lend(self, repo, path, branch):
        """Moves the branch from its worktree to the clone, remembering what the clone was on to go back to."""
        self.app.require_quiet(path, 'its worktree', act='lend')
        self.app.require_quiet(repo, 'your clone', act='lend')
        with wb_git_turn.turn(repo, 'lend'):
            self.remember_lent(repo, branch, wb_git.current_branch(repo))
            wb_worktrees.lend(repo, path, branch)

    def remove(self, body):
        """Removes one of Workbench's worktrees (the branch stays): only when Claude isn't working there, nothing is
        uncommitted, and its commits are on a branch."""
        path = os.path.realpath(body.get('path') or '')
        root = self.root()
        repo = next((repo for repo in self.repos().by_project().values()
                     if any(w['path'] == path for w in wb_worktrees.listing(repo))), None)
        if not repo or not path.startswith(root + os.sep):
            raise NotFound("That isn't one of Workbench's worktrees.")
        self.app.require_quiet(path, 'the worktree', untracked=True, act='remove')
        detached = next(w for w in wb_worktrees.listing(repo) if w['path'] == path)['branch'] is None
        if detached and not wb_git.git(path, 'branch', '--all', '--contains', 'HEAD', check=False).strip():
            raise Conflict('The worktree is on commits no branch has. Put them on a branch first, or they\'d be lost.')
        with wb_git_turn.turn(repo, 'remove'):
            wb_worktrees.remove(repo, path)
        self.repos().forget(worktrees_only=True)
        return {'ok': True}

    def listing(self):
        """Settings' list: for each clone, what a new worktree gets, and Workbench's worktrees of it with their state."""
        config = self.app.config()
        root = self.root()
        tickets = loaded_tickets()
        result = []
        for project, repo in sorted(self.repos().by_project().items()):
            found = []
            for worktree in wb_worktrees.listing(repo):
                path = worktree['path']
                if not path.startswith(root + os.sep):
                    continue
                iid = path.rsplit('-', 1)[-1]
                ticket = next((t for t in tickets if t['project'] == project and str(t['iid']) == iid), None)
                found.append({'path': path, 'branch': worktree['branch'], 'iid': int(iid) if iid.isdigit() else None,
                              'ticket': f"{ticket['projectId']}-{ticket['iid']}" if ticket else None,
                              'title': ticket['title'] if ticket else None,
                              'uncommitted': len(wb_git.uncommitted_files(path)), 'setup': wb_worktrees.setup_state(path)})
            setup = config.get('worktreeSetup', {}).get(project, {})
            result.append({'project': project, 'repo': repo, 'worktrees': found,
                           'copy': setup.get('copy', []), 'setup': setup.get('setup', '')})
        return {'root': root, 'always': list(wb_worktrees.ALWAYS_COPIED), 'projects': result}

    def lent_from(self, repo, branch):
        return self.app._load('lent.json').get(f'{repo}|{branch}')

    def remember_lent(self, repo, branch, previous):
        """What the clone was on before a ticket's branch was lent to it (None forgets it)."""
        lent = self.app._load('lent.json')
        lent.pop(f'{repo}|{branch}', None)
        if previous:
            lent[f'{repo}|{branch}'] = previous
        self.app._save('lent.json', lent)


def loaded_tickets():
    try:
        return wb_gitlab.tickets()
    except GitLabError:
        return []


def fetch_for(repo, branch, base):
    if not wb_git.fetch_for_branch(repo, branch, base):
        raise Conflict(f'Can\'t find {base} to start the branch from.')


def save_setup(changes, config):
    if 'worktreeSetup' in changes:
        config['worktreeSetup'] = {project: {'copy': [p.strip() for p in setup.get('copy', []) if p.strip()],
                                             'setup': (setup.get('setup') or '').strip()}
                                   for project, setup in changes['worktreeSetup'].items()}


_made = []


def the_worktrees(app):
    """The one Worktrees of this server (this file is loaded once per start)."""
    if not _made:
        _made.append(Worktrees(app))
    return _made[0]


def service(app):
    return the_worktrees(app)


def fills(app):
    return {'settings.save': save_setup}


def routes(app):
    worktrees = the_worktrees(app)
    return {
        'GET /api/worktrees': lambda query: worktrees.listing(),
        'POST /api/worktree/remove': worktrees.remove,
    }
