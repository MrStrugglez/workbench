"""Moving a ticket's branch between folders (wb_worktrees does the git side): opening the ticket's worktree, lending
its branch to your clone and back (lent.json remembers what the clone was on), switching the clone's branch, removing
a worktree, and Settings' list of worktrees. A branch only moves out of a folder when Claude isn't working there and
nothing there is uncommitted."""

import os

import wb_git
import wb_worktrees
from wb_shared import Conflict, NotFound, same_folder


class Worktrees:
    def __init__(self, app):
        self.app = app

    def path(self, repo, iid):
        return wb_worktrees.path_for(self.app.repos.roots(), repo, iid)

    def require_quiet(self, folder, name):
        busy = [chat for chat in self.app.chats.chats.values()
                if same_folder(chat.meta['cwd'], folder) and chat.state in ('working', 'starting')]
        if busy:
            raise Conflict(f"Claude is working in {name} ({busy[0].meta['title']}). Stop it or let it finish first.")
        dirty = wb_git.uncommitted_files(folder)
        if dirty:
            raise Conflict(f'{name[0].upper()}{name[1:]} has uncommitted changes. Commit or stash them first.', dirty[:30])

    @staticmethod
    def fetch_for(repo, branch, base):
        """Fetches what starting on the branch needs: the base it starts from, and the branch itself when it isn't here."""
        target_branch = base[len('origin/'):] if base.startswith('origin/') else None
        wb_git.fetch_quietly(repo, *([target_branch] if target_branch else []))
        if not wb_git.ref_exists(repo, f'refs/heads/{branch}'):
            wb_git.fetch_quietly(repo, branch)
        if not wb_git.ref_exists(repo, f'refs/heads/{branch}') and not wb_git.ref_exists(repo, f'refs/remotes/origin/{branch}') \
                and not wb_git.ref_exists(repo, base):
            raise Conflict(f'Can\'t find {base} to start the branch from.')

    def switch_to(self, repo, branch, base):
        if wb_git.current_branch(repo) == branch:
            return
        holder = next((w['path'] for w in wb_worktrees.listing(repo) if w['branch'] == branch), None)
        if holder:
            raise Conflict(f'{branch} is checked out in its worktree ({holder}). Use "Try it in my clone" to move it here.')
        self.require_quiet(repo, f"this clone ({wb_git.current_branch(repo) or 'a detached HEAD'})")
        self.fetch_for(repo, branch, base)
        if wb_git.ref_exists(repo, f'refs/heads/{branch}'):
            wb_git.git(repo, 'switch', branch)
        elif wb_git.ref_exists(repo, f'refs/remotes/origin/{branch}'):
            wb_git.git(repo, 'switch', '--track', '-c', branch, f'origin/{branch}')
        else:
            wb_git.git(repo, 'switch', '--no-track', '-c', branch, base)

    def open(self, repo, iid, branch, base):
        """The ticket's worktree with the branch checked out: the one it has (checked out again if it was lent out), or
        a new one. Returns (its folder, whether it's new)."""
        path = self.path(repo, iid)
        mine = next((w for w in wb_worktrees.listing(repo) if w['path'] == path), None)
        if mine:
            if mine['branch'] not in (None, branch):
                raise Conflict(f"{path} has {mine['branch']} checked out, not {branch}.")
            if mine['branch'] is None:
                wb_worktrees.attach(path, branch)
            return path, False
        if os.path.exists(path):
            raise Conflict(f'{path} is in the way of the ticket\'s worktree: move or delete it first.')
        self.fetch_for(repo, branch, base)
        wb_worktrees.create(repo, path, branch, base)
        self.app.repos.forget(worktrees_only=True)
        return path, True

    def set_up(self, repo, project, path, then=None):
        """Copies the gitignored files the clone's settings list (and Claude's local settings), then runs its setup command."""
        setup = self.app.config().get('worktreeSetup', {}).get(project, {})
        wb_worktrees.copy_setup_files(repo, path, setup.get('copy', []))
        wb_worktrees.start_setup(path, setup.get('setup'), then)

    def open_for_ticket(self, body):
        """Puts the ticket's branch in its worktree: a new one, or back from the clone (which goes back to the branch it
        was on before, else the target)."""
        project_id, iid = int(body['projectId']), int(body['iid'])
        ticket = self.app.tickets.ticket(project_id, iid)
        workspace = self.app.tickets.require_repo(project_id, iid)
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
            self.set_up(repo, ticket['project'], path)
        return {'ok': True}

    def lend_for_ticket(self, body):
        workspace = self.app.tickets.require_repo(int(body['projectId']), int(body['iid']))
        if workspace['place'] != 'worktree':
            raise Conflict(f"{workspace['branch']} isn't in its worktree.")
        self.lend(workspace['repo'], workspace['folder'], workspace['branch'])
        return {'ok': True}

    def lend(self, repo, path, branch):
        """Moves the branch from its worktree to the clone, remembering what the clone was on to go back to."""
        self.require_quiet(path, 'its worktree')
        self.require_quiet(repo, 'your clone')
        self.remember_lent(repo, branch, wb_git.current_branch(repo))
        wb_worktrees.lend(repo, path, branch)

    def remove(self, body):
        """Removes one of Workbench's worktrees (the branch stays): only when Claude isn't working there, nothing is
        uncommitted, and its commits are on a branch."""
        path = os.path.realpath(body.get('path') or '')
        root = os.path.realpath(wb_worktrees.root_for(self.app.repos.roots()))
        repo = next((repo for repo in self.app.repos.by_project().values()
                     if any(w['path'] == path for w in wb_worktrees.listing(repo))), None)
        if not repo or not path.startswith(root + os.sep):
            raise NotFound("That isn't one of Workbench's worktrees.")
        self.require_quiet(path, 'the worktree')
        detached = next(w for w in wb_worktrees.listing(repo) if w['path'] == path)['branch'] is None
        if detached and not wb_git.git(path, 'branch', '--all', '--contains', 'HEAD', check=False).strip():
            raise Conflict('The worktree is on commits no branch has. Put them on a branch first, or they\'d be lost.')
        wb_worktrees.remove(repo, path)
        self.app.repos.forget(worktrees_only=True)
        return {'ok': True}

    def listing(self):
        """Settings' list: for each clone, what a new worktree gets, and Workbench's worktrees of it with their state."""
        config = self.app.config()
        root = os.path.realpath(wb_worktrees.root_for(self.app.repos.roots(config)))
        tickets = self.app.tickets.loaded()
        result = []
        for project, repo in sorted(self.app.repos.by_project().items()):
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


def save_setup(changes, config):
    if 'worktreeSetup' in changes:
        config['worktreeSetup'] = {project: {'copy': [p.strip() for p in setup.get('copy', []) if p.strip()],
                                             'setup': (setup.get('setup') or '').strip()}
                                   for project, setup in changes['worktreeSetup'].items()}


def fills(app):
    return {'settings.save': save_setup}


def routes(app):
    worktrees = app.worktrees
    return {
        'GET /api/worktrees': lambda query: worktrees.listing(),
        'POST /api/worktree/open': worktrees.open_for_ticket,
        'POST /api/worktree/lend': worktrees.lend_for_ticket,
        'POST /api/worktree/remove': worktrees.remove,
    }
