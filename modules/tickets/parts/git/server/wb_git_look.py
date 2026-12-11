"""How a ticket's branch and folders stand, gathered once for the Git screen, the rest of the page and every press: a press looks again itself,
and is refused by the same reasons the page showed (wb_git_rules). Reads only."""

import functools
import os
import threading

import wb_git
import wb_git_turn
from wb_git_aside import Cleaning, deleted, merging, newest, stashed
from wb_git_authors import refusal
from wb_git_files import EXECUTABLE, LINK, NO_FILE, SUBMODULE, read_status
from wb_git_kept import clear_old, listed, missing
from wb_git_files import names_of
from wb_git_hidden import hidden_edits
from wb_git_history import changed_in
from wb_git_merge import is_ours, rewritten_from_base
from wb_git_move import loose_commits
from wb_git_overlap import arriving, on_disk, overlap, touching
from wb_git_remote import fetched_at
from wb_git_rules import reasons, undo_hidden
from wb_git_run import GitFailed, read
from wb_git_snapshot import files_between, take
from wb_git_state import commit_of, commits, count, folders_of, going_on, is_in, merged, rebased_branch, to_push
from wb_shared import Conflict, same_folder, ticket_ids

KEPT_SHOWN = 5
NO_COUNTS = {'toPush': 0, 'toPull': 0, 'behind': 0, 'conflicts': [], 'mergeTouches': [], 'mergeBlocked': [], 'pullTouches': [], 'pullBlocked': [], 'pullRewrites': 0,
             'pullByHand': 0, 'mergeHidden': [], 'pullHidden': []}


class Looks:
    def __init__(self, app):
        self.app = app
        self.last = {}     # ticket key -> its last state, given while git is being changed
        self.handed = {}   # ticket key -> (the chat that was asked to commit and push, how many events it had then)
        self.cleared = set()  # the clones whose old kept copies were cleared since the start
        self.cleaning = Cleaning()
        self.lock = threading.Lock()

    def tickets(self):
        return self.app.service('tickets')

    def worktrees(self):
        return self.app.service('worktrees')

    def ticket(self, values):
        return self.tickets().ticket(*ticket_ids(values))

    def workspace(self, values):
        """Where the ticket's work is (the tickets module's answer), with its clone there for sure."""
        try:
            found = self.tickets().locate(*ticket_ids(values))
        except (FileNotFoundError, NotADirectoryError):
            self.app.service('repos').forget()
            raise Conflict("Your clone isn't where it was. Choose its folder in Settings, Your clones.")
        if not found['repo']:
            raise Conflict('There is no clone of this project on this Mac yet.')
        return found

    def facts(self, query):
        """The state for the page. While something is being done in the clone, the last known one with `acting`, so nothing half done shows."""
        workspace = self.workspace(query)
        acting = wb_git_turn.doing(workspace['repo'])
        if acting and workspace['key'] in self.last:
            return {**self.last[workspace['key']], 'acting': acting}
        self.cleaning.ask(workspace['merged'])
        state = self.state(workspace, self.ticket(query)['project'])
        if wb_git_turn.doing(workspace['repo']):
            return {**self.last.get(workspace['key'], state), 'acting': wb_git_turn.doing(workspace['repo'])}
        self.last[workspace['key']] = state
        return state

    def look(self, values, base=None):
        """base: a commit of the base to look at instead of the newest one that was fetched."""
        workspace = self.workspace(values)
        return self.state(workspace, self.ticket(values)['project'], base)

    def state(self, workspace, project, base=None):
        repo, branch = workspace['repo'], workspace['branch']
        self.clear_once(repo)
        place, folder = self.place(workspace)
        snapshot = take(folder) if folder else None
        local = commit_of(repo, f'refs/heads/{branch}')
        pushed = commit_of(repo, f'refs/remotes/origin/{branch}')
        head = snapshot.head if snapshot else local or pushed
        base = base or commit_of(repo, wb_git.target_ref(repo, workspace['target']))
        files = files_between(folder, snapshot.head, snapshot.seen) if snapshot else []
        going = operation(folder) if folder else None
        merge = merging(folder, head, going, files)
        if merge:
            going = {**going, 'unresolved': merge['unresolved']}
        state = {
            'key': workspace['key'], 'project': project, 'repo': repo, 'branch': branch, 'target': workspace['target'], 'targetFrom': workspace['targetFrom'],
            'mr': named_mr(workspace['mr']), 'merged': named_mr(workspace['merged']), 'place': place, 'folder': folder,
            'local': bool(local), 'onGitLab': bool(pushed), 'allPushed': bool(pushed and head and is_in(repo, head, pushed)), 'pushed': pushed, 'base': base, 'head': head, 'seen': snapshot.seen if snapshot else None,
            'last': last_commit(repo, head), 'files': [shown(each) for each in files], 'nested': list(snapshot.nested) if snapshot else [],
            'operation': going, 'merging': merge, 'fetchedAt': fetched_at(repo), 'acting': None,
            'newest': newest(repo, head, local) if folder and not workspace['merged'] else None, 'stashes': stashed(folder, branch),
            'cleanUp': self.cleaning.facts(workspace, place, workspace['worktree'] if place != 'worktree' else {'path': folder}),
            'deleted': deleted(repo, workspace['key'], branch) if workspace['merged'] else None,
            **self.around(workspace, project, place, folder), **self.at_work(folder),
            **(NO_COUNTS if workspace['merged'] or not head else counts(repo, folder, snapshot, files, local and head, head, pushed, base)),
            'kept': kept(folder, workspace['key']) if folder else [], 'handed': self.handed_now(workspace['key']),
        }
        return {**state, 'off': reasons(state), 'undoable': not undo_hidden(state)}

    @staticmethod
    def place(workspace):
        """Where the branch is checked out; also while a rebase has it, when git itself says nowhere."""
        if workspace['folder']:
            return workspace['place'], workspace['folder']
        for each in folders_of(workspace['repo']):
            if each['branch'] is None and rebased_branch(each['path']) == workspace['branch']:
                return ('clone' if same_folder(each['path'], workspace['repo']) else 'worktree'), each['path']
        return None, None

    def around(self, workspace, project, place, folder):
        """The other folder the branch can move to, lending and setup."""
        worktrees, repo = self.worktrees(), workspace['repo']
        path = folder if place == 'worktree' else (workspace['worktree'] or {}).get('path')
        there = path and os.path.isdir(path)
        root = worktrees and worktrees.root()
        worktree = {**self.other(path, 'its worktree', place != 'worktree'), 'ours': bool(root) and path.startswith(root + os.sep)} if there else None
        back = worktrees.lent_from(repo, workspace['branch']) if worktrees and place == 'clone' else None
        return {'worktrees': bool(worktrees), 'worktree': worktree, 'gone': gone_folder(repo, workspace['branch']) if not place else None,
                'clone': {**self.other(repo, 'your clone', place == 'worktree'), 'branch': wb_git.current_branch(repo)},
                'lent': bool(back), 'back': back or workspace['target'],
                'setup': setup_shown(worktrees.setup_state(path)) if there and worktrees else None,
                'setupCommand': worktrees.setup_command(project) if worktrees else None}

    def other(self, folder, name, needed):
        """A folder the branch may go to, or comes from. Only looked into when the branch isn't in it."""
        if not needed:
            return {'path': folder, 'name': name}
        paths, nested = read_status(read(folder, 'status', '--porcelain=v2', '-z', '--no-renames', '--untracked-files=all'))
        return {'path': folder, 'name': name, **self.at_work(folder), 'operation': going_on(folder), 'files': len(paths) + len(nested), 'loose': loose_commits(folder)}

    def at_work(self, folder):
        chat = folder and self.app.working_in(folder, inside=True)
        return {'working': {'chat': chat.id, 'title': chat.meta['title']} if chat else None, 'busy': self.app.busy_in(folder) if folder else []}

    def hand(self, key, chat):
        self.handed[key] = chat, len(chat.events)

    def handed_now(self, key):
        """Whether the chat is still at what it was asked: until that turn ends."""
        chat, since = self.handed.get(key, (None, 0))
        if not chat:
            return False
        if any(event.get('kind') == 'turn_end' for event in list(chat.events)[since:]) or chat.state not in ('working', 'starting'):
            self.handed.pop(key, None)
            return False
        return True

    def clear_once(self, repo):
        with self.lock:
            if repo in self.cleared:
                return
            self.cleared.add(repo)
        clear_old(repo)


def named_mr(mr):
    return {name: mr.get(name) for name in ('projectId', 'iid', 'webUrl', 'title', 'mergedAt')} if mr else None


def setup_shown(setup):
    return {name: setup.get(name) for name in ('state', 'command', 'at')} if setup else None


def shown(each):
    """A changed file for the page."""
    kind = {LINK: 'link', SUBMODULE: 'submodule'}.get(each['mode'] if each['mode'] != NO_FILE else each['oldMode'], 'file')
    runs = each['mode'] == EXECUTABLE if EXECUTABLE in (each['mode'], each['oldMode']) and each['mode'] != each['oldMode'] and each['status'] in 'MR' else None
    return {**{name: each[name] for name in ('path', 'old', 'status', 'blob', 'oldBlob')}, 'kind': kind, 'executable': runs}


def last_commit(repo, head):
    found = commits(repo, head, limit=1) if head else []
    return {name: found[0][name] for name in ('id', 'subject', 'at', 'author')} if found else None


def operation(folder):
    kind = going_on(folder)
    if not kind:
        return None
    unresolved = {line.split('\t', 1)[1] for line in read(folder, 'ls-files', '--unmerged', '-z').split('\0') if line}
    return {'kind': kind, 'ours': kind == 'rebase' and is_ours(folder), 'unresolved': len(unresolved)}


def counts(repo, folder, snapshot, files, own, head, pushed, base):
    """Rules 4 and 5, and what merging the base or pulling would touch (rule 11)."""
    behind = count(repo, base, head) if base else 0
    to_pull = count(repo, pushed, head) if pushed and own else 0
    found = {**NO_COUNTS, 'toPush': to_push(repo, head, pushed, base) if own else 0, 'toPull': to_pull, 'behind': behind}
    hidden = hidden_edits(folder) if (behind or to_pull) and snapshot else {}
    if behind:
        result = would_give(repo, head, base)
        found['conflicts'] = result.conflicts if result else None
        if result and snapshot:
            found.update(zip(('mergeTouches', 'mergeBlocked'), touched(folder, snapshot, files, result.tree)))
            found['mergeHidden'] = touching(list(hidden), names_of(files_between(folder, head, result.tree)))
    if to_pull and snapshot:
        result = would_give(repo, head, pushed)
        if result:
            found.update(zip(('pullTouches', 'pullBlocked'), touched(folder, snapshot, files, result.tree)))
            found['pullHidden'] = touching(list(hidden), names_of(files_between(folder, head, result.tree)))
        if not is_in(repo, head, pushed):
            found.update(replayed(repo, folder, snapshot, files, head, pushed, base, hidden))
    return found


def replayed(repo, folder, snapshot, files, head, pushed, base, hidden):
    """A pull that rebases checks out GitLab's commit and then each of yours again, so what lies on disk is in the way of every file any of
    those has, not only of what it ends with; and a merge of yours is made anew, without what was changed in it by hand. Setting your other
    uncommitted work aside and putting it back writes over every edit git assumes unchanged."""
    visited = set(names_of(files_between(folder, head, pushed)))
    visited.update(filter(None, read(repo, 'log', '-m', '--name-only', '--no-renames', '-z', '--format=', head, '--not', pushed).split('\0')))
    tracked = tracked_in(repo, head)
    mine = overlap(files, snapshot.nested, [{'path': path, 'old': None} for path in visited])
    blocked = [path for path in sorted(visited) if on_disk(path) not in tracked and lies_there(folder, path)]
    return {'pullTouches': mine, 'pullBlocked': [path for path in blocked if path not in mine], 'pullByHand': merged_by_hand(repo, head, pushed, base),
            'pullRewrites': rewritten_from_base(repo, head, pushed, base) if base else 0,
            'pullHidden': sorted({*touching(list(hidden), visited), *(path for path, skipped in hidden.items() if not skipped)})}


@functools.lru_cache(maxsize=32)
def tracked_in(repo, commit):
    return {on_disk(path) for path in read(repo, 'ls-tree', '-r', '-z', '--name-only', '--full-tree', commit).split('\0') if path}


def merged_by_hand(repo, head, pushed, base):
    """How many of your merges hold more than git makes of them by itself. One git can't make again counts too."""
    merges = read(repo, 'rev-list', '--merges', head, '--not', pushed, *([base] if base else [])).split()
    return len([merge for merge in merges if by_hand(repo, merge)])


def by_hand(repo, merge):
    try:
        return bool(changed_in(repo, merge)) or len(read(repo, 'rev-list', '--parents', '-1', merge).split()) > 3
    except GitFailed:
        return True


def would_give(repo, head, other):
    try:
        return merged(repo, head, other)
    except GitFailed:
        return None  # the two have nothing in common


def touched(folder, snapshot, files, tree):
    """(your uncommitted files that what comes in also changes, files git ignores that lie where a new one comes)."""
    incoming = files_between(folder, snapshot.head, tree)
    mine = overlap(files, snapshot.nested, incoming)
    blocked = [path for path in arriving(incoming) if not mine and lies_there(folder, path)]
    return mine, blocked


def lies_there(folder, path):
    """Something on disk at the path, or a file where one of its folders should come."""
    parts = path.split('/')
    for length in range(1, len(parts)):
        place = os.path.join(folder, *parts[:length])
        if os.path.islink(place) or os.path.isfile(place):
            return True
        if not os.path.isdir(place):
            return False
    return os.path.lexists(os.path.join(folder, path))


def gone_folder(repo, branch):
    """The worktree git still has the branch in while its folder was deleted by hand, or None."""
    for block in read(repo, 'worktree', 'list', '--porcelain').split('\n\n'):
        fields = dict((line.split(' ', 1) + [''])[:2] for line in block.splitlines())
        if 'prunable' in fields and fields.get('branch') == f'refs/heads/{branch}':
            return fields['worktree']
    return None


def kept(folder, key):
    found = []
    for copy in listed(folder, key):
        away = missing(folder, copy)
        if away:
            found.append({'id': copy['ref'].rsplit('/', 1)[-1], 'act': copy['act'], 'at': copy['at'], 'files': away})
        if len(found) == KEPT_SHOWN:
            break
    return found


_made = []


def the_looks(app):
    """The one Looks of this server (this file is loaded once per start)."""
    if not _made:
        _made.append(Looks(app))
    return _made[0]


class GitOfTickets:
    """What other modules may ask of this one."""

    @staticmethod
    def refusal(commits):
        """Why commits ([{id, author, message}]) may not go to GitLab, or None (rule 19)."""
        return refusal(commits)


def service(app):
    return GitOfTickets()
