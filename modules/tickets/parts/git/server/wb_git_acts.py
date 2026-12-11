"""What the Git screen does to a branch: commit, push, fetch, pull, merge the base in, restore a kept copy. Each looks for itself first, one at
a time per clone, and GitLab is never asked while the clone's turn is held."""

import wb_git
import wb_git_turn
import wb_gitlab
from wb_git_authors import assistant_in, refusal
from wb_git_commit import commit
from wb_git_files import as_it_is, chosen, names_of
from wb_git_hidden import hidden_edits
from wb_git_kept import ignored_entry, keep, listed, missing, present, restore, settle
from wb_git_look import lies_there, the_looks
from wb_git_merge import forget_journal, merge, pull, put_back, uncommitted
from wb_git_remote import Behind, fetch, push
from wb_git_rules import LOOK_AGAIN, NEW_COMMIT, finish_first, named, not_here, several, will_conflict
from wb_git_snapshot import files_between, is_tree, take
from wb_git_staged import stage_again
from wb_git_state import commit_of, commits, count, is_in, to_push
from wb_git_told import require, require_free, require_same, told
from wb_shared import Conflict, NotFound


class Acts:
    def __init__(self, app):
        self.app = app
        self.looks = the_looks(app)

    def turn(self, body, act):
        return wb_git_turn.turn(self.looks.workspace(body)['repo'], act)

    def answer(self, body, **more):
        """Every press answers with how things stand now, so the whole page agrees at once. It's done by then: not being able to look again
        (None: the page asks itself) doesn't make it fail."""
        try:
            return {**more, 'facts': self.looks.facts(body)}
        except (wb_git.GitError, Conflict, NotFound, OSError):
            return {**more, 'facts': None}

    # Commit

    def commit(self, body):
        message = written(body)
        with told(), self.turn(body, 'commit'):
            made, subject = self.commit_shown(body, message)
        done = {'commit': made.commit, 'subject': subject, 'files': len(body['paths']), 'indexBusy': made.index_busy}
        if body.get('push'):
            try:
                done['pushed'] = self.push_commit(body, made.commit)
            except Conflict as error:
                done['pushError'] = {'message': str(error), 'details': error.details}
        return self.answer(body, **done)

    def commit_shown(self, body, message):
        state = self.looks.look(body)
        reason = not_here(state) or finish_first(state)
        if reason:
            raise Conflict(reason)
        require_free(state['folder'])
        if body.get('head') != state['head']:
            raise Conflict(NEW_COMMIT, {'kind': 'look'})
        if body.get('branch') != state['branch'] or not is_tree(state['folder'], body.get('seen')):
            raise Conflict(LOOK_AGAIN, {'kind': 'look'})
        if body.get('push'):
            blocked = 'Merged' if state['merged'] else 'Pull first' if state['toPull'] else None
            if blocked:
                raise Conflict(blocked)
        files = chosen(files_between(state['folder'], state['head'], body['seen']), body.get('paths') or [])
        return commit(state['folder'], state['head'], files, message), message.split('\n', 1)[0]

    # GitLab

    def fetch(self, body):
        before = self.looks.look(body)
        with told():
            self.fetch_clone(before['repo'])
        now = self.looks.look(body)
        return self.answer(body, new=any(now[name] != before[name] for name in ('pushed', 'base')))

    def fetch_clone(self, repo):
        with wb_git_turn.turn(repo, 'fetch', line='gitlab'):
            fetch(repo)

    def push(self, body):
        return self.answer(body, pushed=self.push_commit(body, body.get('commit')))

    def push_commit(self, body, wanted):
        """Sends the commit that was shown, whatever came on top since. How many went."""
        state = self.looks.look(body)
        require(state, 'push')
        repo, branch = state['repo'], state['branch']
        if body.get('branch') != branch or not wb_git.BLOB_ID.match(wanted or '') or not is_in(repo, wanted, f'refs/heads/{branch}'):
            raise Conflict(NEW_COMMIT, {'kind': 'look'})
        known = [ref for ref in (state['pushed'], state['base']) if ref]
        named_one = refusal([{**each, 'author': f"{each['author']} <{each['email']}>"} for each in commits(repo, wanted, *known)])
        if named_one:
            undo = named_one.startswith(state['head'][:7]) and not state['off']['undoCommit']
            raise Conflict(named_one.replace('Ask for it', 'Undo it, or ask for it') if undo else named_one, {'kind': 'named', 'undo': undo})
        sent = to_push(repo, wanted, state['pushed'], state['base'])
        try:
            with told('push'), wb_git_turn.turn(repo, 'push', line='gitlab'):
                self.push_or_look(repo, wanted, branch)
        finally:
            wb_gitlab.forget_tickets()
        self.app.slots.call('ticket.pushed', state['project'], branch, (state['mr'] or {}).get('iid'))
        return sent

    @staticmethod
    def push_or_look(repo, wanted, branch):
        try:
            push(repo, wanted, branch)
        except Behind:
            fetch(repo)
            theirs = commit_of(repo, f'refs/remotes/origin/{branch}')
            missing_here = count(repo, theirs, wanted) if theirs else 0
            raise Conflict(f"GitLab has {several(missing_here, 'commit')} you don't.", {'kind': 'behind'}) if missing_here else Behind()

    # Bringing commits in

    def merge(self, body):
        with told('merge'):
            self.fetch_clone(self.looks.workspace(body)['repo'])
            with self.turn(body, 'merge'):
                state = self.ready(body, 'merge', self.base_shown(body))
                resolve = bool(body.get('resolve'))
                if not resolve and will_conflict(state):
                    raise Conflict(will_conflict(state))
                folder, target = state['folder'], state['target']
                came = wb_git.target_ref(state['repo'], target)
                words = f"Merge {'remote-tracking branch' if came != target else 'branch'} '{came}' into {state['branch']}"
                stopped = []
                stayed = self.keeping(state, f'merging {target}', lambda: stopped.append(merge(folder, state['base'], words, resolve)))
        return self.answer(body, merged=state['behind'], astray=stayed, conflicts=bool(stopped and stopped[0]))

    def pull(self, body):
        with told('pull'):
            self.fetch_clone(self.looks.workspace(body)['repo'])
            with self.turn(body, 'pull'):
                state = self.ready(body, 'pull')
                about = {'act': 'pull', 'key': state['key'], 'branch': state['branch'], 'head': state['head'], 'onto': state['pushed']}
                stayed = self.keeping(state, 'a pull', lambda: pull(state['folder'], state['pushed'], about))
        return self.answer(body, pulled=state['toPull'], onTop=not is_in(state['repo'], state['head'], state['pushed']), astray=stayed)

    def ready(self, body, act, base=None):
        """The state now, when it's still what was looked at and the act can be done. A note of a pull that ended without us goes."""
        state = self.looks.look(body, base)
        require_same(state, body)
        if state['folder'] and not state['operation']:
            forget_journal(state['folder'])
            stage_again(state['folder'])
        require(state, act)
        if state['folder']:
            require_free(state['folder'])
        return state

    def base_shown(self, body):
        """The base's commit the page showed as new: that one is merged, not what came after it."""
        repo, wanted = self.looks.workspace(body)['repo'], body.get('base') or ''
        newest = commit_of(repo, wb_git.target_ref(repo, self.looks.workspace(body)['target']))
        if not wb_git.BLOB_ID.match(wanted) or not commit_of(repo, wanted) or not newest or not is_in(repo, wanted, newest):
            raise Conflict(LOOK_AGAIN, {'kind': 'look'})
        return wanted

    @staticmethod
    def keeping(state, why, do):
        """Does it with a copy of the uncommitted files kept; the files that aren't as before afterwards, if any."""
        folder, snapshot = state['folder'], take(state['folder'])
        if snapshot.seen != state['seen'] or snapshot.head != state['head']:
            raise Conflict(LOOK_AGAIN, {'kind': 'look'})
        before = as_it_is(files_between(folder, snapshot.head, snapshot.seen))
        ref = keep(folder, state['key'], why, snapshot)
        do()
        now = uncommitted(folder)
        astray = [path for path, entry in before.items() if now.get(path) != entry]
        if ref and not astray:
            settle(folder, ref)
        return astray

    def put_back(self, body):
        """Ends a pull of ours that was cut off: the branch and its commits as they were before it."""
        with told('pull'), self.turn(body, 'pull'):
            state = self.ready(body, 'putBack')
            keep(state['folder'], state['key'], 'putting a pull back', take(state['folder']))
            put_back(state['folder'])
            stage_again(state['folder'])
        return self.answer(body)

    # Kept copies

    def restore(self, body):
        with told('restore'), self.turn(body, 'restore'):
            state = self.ready(body, 'restore')
            copy = next((each for each in listed(state['folder'], state['key']) if each['ref'].endswith(f"/{body.get('id')}")), None)
            if not copy:
                raise Conflict('That copy is no longer there.')
            away = missing(state['folder'], copy)
            self.require_unchanged(state, copy, away)
            if away:
                # What's there now is kept too, ignored files included. require_unchanged lets it write only over what's elsewhere as well,
                # so this copy isn't offered; it's there for its 30 days.
                there = [path for path in away if path in copy['ignored'] and ignored_entry(state['folder'], path)]
                ref = keep(state['folder'], state['key'], 'restoring a copy', take(state['folder']), extra=there, only=away)
                restore(state['folder'], copy, away)
                if ref:
                    settle(state['folder'], ref)
        return self.answer(body, restored=away)

    @staticmethod
    def require_unchanged(state, copy, paths):
        """Only over files that are as the last commit has them (also where git was told not to look) and with nothing else in their place.
        A file kept as ignored or hidden comes back only where it is as a new worktree has it: as the last commit has it when git tracks it,
        or as your clone's is when setup copied it; in the clone itself, only where there's none."""
        folder = state['folder']
        changed, hidden, tracked = set(names_of(state['files'])), hidden_edits(folder), present(folder, state['seen'], tuple(paths))
        committed = present(folder, f"{state['head']}^{{tree}}", tuple(paths)) if state['head'] else {}
        for path in paths:
            outside = path in copy['ignored'] or not tracked[path]
            if path in copy['ignored'] and path not in hidden:
                here = ignored_entry(folder, path)
                if committed.get(path):
                    touched = here != committed[path]
                elif folder == state['repo']:
                    touched = here is not None
                else:
                    touched = here is not None and here != ignored_entry(state['repo'], path)
            else:
                touched = path in changed or path in hidden or (not tracked[path] and lies_there(folder, path))
            if touched:
                raise Conflict(f'{named([path])} has changed since. ' + ('Move yours away first.' if outside else 'Commit or stash it first.'))


def written(body):
    """The commit's message: the first box, and under an empty line the second."""
    title, text = (body.get('message') or '').strip(), (body.get('description') or '').strip()
    if not title:
        raise Conflict('Write a commit message.')
    message = f'{title}\n\n{text}' if text else title
    found = assistant_in(message)
    if found:
        raise Conflict(f'The message names {found} as an author. Take that line out.')
    return message


_made = []


def the_acts(app):
    """The one Acts of this server (this file is loaded once per start)."""
    if not _made:
        _made.append(Acts(app))
    return _made[0]


def routes(app):
    acts = the_acts(app)
    return {
        'GET /api/git/facts': acts.looks.facts,
        'POST /api/git/commit': acts.commit,
        'POST /api/git/push': acts.push,
        'POST /api/git/fetch': acts.fetch,
        'POST /api/git/merge': acts.merge,
        'POST /api/git/pull': acts.pull,
        'POST /api/git/put-back': acts.put_back,
        'POST /api/git/restore': acts.restore,
    }
