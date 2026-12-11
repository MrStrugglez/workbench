"""Starting a ticket, as one thing that can be picked up again (docs/ticket-revamp/specs/starting.md). The rules are in
domain/wb_start_*, what's looked at first in wb_start_ready, what each step does in wb_start_hands. Here: one start at a time per ticket,
run in the background, and what the page is told about it.

A ticket is claimed while something runs for it. The lock only guards claiming: nothing is asked while it's held."""

import json
import os
import threading
import traceback

import wb_git
from wb_gitlab import GitLabError
from wb_shared import Conflict, ticket_ids
from wb_start_hands import Hands
from wb_start_names import NotStarted, suggested
from wb_start_ready import new_start
from wb_start_steps import ON_GITLAB, UNKNOWN, WAYS, Refused, done_steps, run_steps, status, with_steps
from wb_start_store import StartStore
from wb_start_undo import NotUndone, may_undo, to_remove
from wb_ticket_branch import own_merge_requests
from wb_tickets import the_tickets

BUSY = 'This ticket is being started already.'


class Starts:
    def __init__(self, app, tickets):
        self.app, self.tickets = app, tickets
        self.store = StartStore(os.path.join(app.data, 'starts.json'))
        self.running, self.lock = {}, threading.Lock()  # {key: {step, waits}}
        tickets.chosen_branch = self.chosen_branch

    def chosen_branch(self, repo, iid):
        return next((start['branch'] for start in self.store.all() if start['repo'] == repo and start['iid'] == iid), None)

    def claim(self, key):
        """Whether it's yours to run; False when something runs for the ticket already."""
        with self.lock:
            if key in self.running:
                return False
            self.running[key] = {'step': 'branch', 'waits': False}
            return True

    def release(self, key, mine=None):
        """`mine`: only while the claim is still that one."""
        with self.lock:
            if mine is None or self.running.get(key) is mine:
                self.running.pop(key, None)

    # What the page is told

    def answer(self, values, look=False):
        """{key, start (None before one), offer (what to start with, None when there's something already)}. It's read from memory and git;
        `look` asks GitLab too, for a start that isn't finished."""
        project_id, iid = ticket_ids(values)
        ticket, workspace = self.tickets.ticket(project_id, iid), self.tickets.locate(project_id, iid)
        running = self.running.get(workspace['key'])  # read before the start: one that ends in between still reads as running, not as cut off
        start = self.known(workspace['key'], ticket)
        if workspace['mr'] and start and start['finished'] and 'mr' not in start['steps']:
            start = None  # you made the merge request yourself: nothing is left to say
        return {'key': workspace['key'], 'start': self.told(ticket, workspace, start, running, look) if start else None,
                'offer': None if start else self.offer(ticket, workspace)}

    def remembered(self, key, ticket):
        """The ticket's start, in the project's clone as it is now: that may have moved. None without a clone."""
        start = self.store.get(key)
        if not start or os.path.isdir(start['repo']):
            return start
        repo = self.tickets.repos().by_project().get(ticket['project'])
        if not repo or not os.path.isdir(repo):
            return None
        moved = {**copied(start), 'repo': repo}
        self.store.replace(key, start, moved)
        return moved

    def known(self, key, ticket):
        """A copy of the ticket's start, while its branch is there and not merged."""
        start = self.remembered(key, ticket)
        if not start:
            return None
        merged = {mr['sourceBranch'] for mr in own_merge_requests(ticket) if mr['state'] == 'merged'}
        gone = start['branch'] in merged or (key not in self.running and not wb_git.ref_exists(start['repo'], f"refs/heads/{start['branch']}"))
        return None if gone else copied(start)

    def told(self, ticket, workspace, start, running, look):
        was = copied(start)
        hands = self.hands(ticket, start)
        found = {} if start['finished'] or running else self.found(hands, start, look)
        if look and found:
            self.remember(workspace['key'], was, start, found)
        has_mr = workspace['mr'] or found.get('mr') or ('mr' in start['worked'])
        return {**status(start, found, running, undoable=may_undo(hands.claude_is_done(), has_mr)),
                **{name: start[name] for name in ('way', 'branch', 'base', 'where', 'mr', 'chatId', 'at', 'words')},
                'column': None if start['column'] == UNKNOWN else start['column'], 'waits': bool(running and running['waits']),
                'finished': start['finished'], 'used': start['use'], 'pushed': bool(workspace['repo'] and workspace['remoteBranch'])}

    def remember(self, key, was, start, found):
        """What GitLab turned out to have, so it isn't offered again by the next answer that doesn't ask."""
        start['worked'] = done_steps(start, found)
        start['finished'] = len(start['worked']) == len(start['steps'])
        if start != was:
            self.store.replace(key, was, copied(start))

    @staticmethod
    def found(hands, start, look):
        """What git says of each step, and GitLab when asked. One that can't be told now is left to memory."""
        found = {}
        for step in start['steps']:
            if step in ON_GITLAB and not look:
                continue
            try:
                found[step] = hands.is_done(step)
            except Refused:
                if step in ON_GITLAB:
                    break
        return found

    def offer(self, ticket, workspace):
        repo = workspace['repo']
        merged = {mr['sourceBranch'] for mr in own_merge_requests(ticket) if mr['state'] == 'merged'}
        return {'name': suggested(ticket['iid'], wb_git.slug(ticket['title']), merged), 'base': workspace['target'], 'merged': bool(workspace['merged']),
                'repo': repo, 'worktrees': bool(repo and self.tickets.worktrees().path(repo, ticket['iid'])), 'cloneOn': repo and workspace['currentBranch']}

    def hands(self, ticket, start, now=None):
        key = f"{ticket['projectId']}-{ticket['iid']}"
        return Hands(self.app, self.tickets, ticket, start, lambda: self.store.keep(key, start), {} if now is None else now)

    # The buttons

    def begin(self, body):
        """Makes the branch, or says why nothing was made; the other steps run behind it. A second press answers what the first one did;
        your own words can't be dropped like that, so those are refused."""
        ticket = self.tickets.ticket(*ticket_ids(body))
        key = f"{ticket['projectId']}-{ticket['iid']}"
        if body.get('way') not in WAYS:
            raise Conflict('Bad way to start.')
        if not self.claim(key):
            return self.second_press(body)
        try:
            if self.known_now(key, ticket):
                self.release(key)
                return self.second_press(body)
            hands = self.first_step(ticket, body, key)
        except BaseException:
            self.release(key)
            raise
        return self.run(body, key, hands)

    def known_now(self, key, ticket):
        start = self.remembered(key, ticket)
        return start and wb_git.ref_exists(start['repo'], f"refs/heads/{start['branch']}") and self.known(key, ticket)

    def second_press(self, body):
        if body['way'] == 'own':
            raise Conflict(f'{BUSY} Send your message when it’s done.')
        return self.answer(body)

    def first_step(self, ticket, body, key):
        workspace = self.tickets.require_repo(ticket['projectId'], ticket['iid'])
        try:
            start = new_start(self.app, self.tickets, ticket, workspace, body)
        except NotStarted as why:
            raise Conflict(str(why), {'about': why.about, 'use': why.use})
        hands = self.hands(ticket, start, self.running[key])
        try:
            if not hands.is_done('branch'):
                hands.do('branch')
        except Refused as why:
            self.store.forget(key)
            raise Conflict(f'Nothing was made. Git said: {why}', {'about': 'name', 'use': False})
        hands.keep()
        self.tickets.remember_start(start['repo'], start['branch'], start['base'])
        return hands

    def run(self, body, key, hands):
        threading.Thread(target=self.run_all, args=(key, hands), daemon=True).start()
        return self.answer(body)

    def run_all(self, key, hands):
        try:
            run_steps(hands.start, hands, hands.keep)
            while self.goes_on(key, hands):
                run_steps(hands.start, hands, hands.keep)
        except Exception as error:  # a mistake in Workbench: the steps stay, to be run again
            traceback.print_exc()
            hands.start['failed'][hands.now['step']] = {'said': f'Workbench went wrong: {error}', 'kind': 'here'}
            hands.keep()
        finally:
            self.release(key, hands.now)

    def goes_on(self, key, hands):
        """Whether Try again was pressed while the last step ended; else it's released in the same moment."""
        with self.lock:
            if hands.is_asked_again():
                return True
            self.running.pop(key, None)
            return False

    def again(self, body):
        """Runs the steps that are missing; `share` adds GitLab's, after your own words."""
        ticket, key, start = self.claimed(body)
        if not start:
            self.ask_again(key)
            return self.answer(body)
        if body.get('share'):
            start.update(steps=with_steps(start, ON_GITLAB, UNKNOWN), finished=False)
        return self.run(body, key, self.hands(ticket, start, self.running[key]))

    def ask_again(self, key):
        """GitLab refused while Claude still waits for the setup: the run takes those steps up again itself."""
        with self.lock:
            if key in self.running and (self.store.get(key) or {'failed': {}})['failed']:
                self.running[key]['again'] = True

    def claimed(self, body):
        """(ticket, key, its start). The start is None, and nothing claimed, when it runs already."""
        ticket = self.tickets.ticket(*ticket_ids(body))
        key = f"{ticket['projectId']}-{ticket['iid']}"
        if not self.claim(key):
            return ticket, key, None
        try:
            start = self.known_now(key, ticket)
        except BaseException:
            self.release(key)
            raise
        if not start:
            self.release(key)
            raise Conflict('There’s nothing left of this start. Start the ticket again.')
        return ticket, key, start

    def leave(self, body):
        """Goes on without the missing steps. A message Claude didn't get yet is given back."""
        ticket, key, start = self.claimed(body)
        if not start:
            raise Conflict(BUSY)
        try:
            hands = self.hands(ticket, start)
            if not hands.is_done('folder'):
                raise Conflict('There’s no folder to work in yet. Try again, or undo it all.')
            words = None
            if 'claude' in start['steps'] and not hands.claude_is_done():
                start['steps'].remove('claude')
                words, start['words'] = start['words'], None
            start.update(left=True, failed={}, finished=all(step in start['worked'] for step in start['steps']))
            hands.keep()
        except Refused as why:
            raise Conflict(str(why))
        finally:
            self.release(key)
        return {**self.answer(body), 'words': words}

    def undo(self, body):
        """Removes what the start made, if nobody used any of it, and gives your message back."""
        ticket, key, start = self.claimed(body)
        if not start:
            raise Conflict(BUSY)
        try:
            hands, removed = self.hands(ticket, start), []
            for what in to_remove(start, hands.undo_facts()):
                hands.remove(what)
                removed.append(what)
                hands.keep()
            self.store.forget(key)
            self.tickets.forget_start(start['repo'], start['branch'])
        except NotUndone as why:
            raise Conflict(f'Nothing was undone. {why}')
        except (GitLabError, wb_git.GitError) as why:
            raise Conflict(f"{'Not everything' if removed else 'Nothing'} was undone. {why}")
        finally:
            self.release(key)
        return {**self.answer(body), 'words': start['words']}

    def clone(self, body):
        """The project's clone, when Workbench didn't find it."""
        self.tickets.remember_clone(self.tickets.ticket(*ticket_ids(body)), (body.get('repo') or '').strip())
        return self.answer(body)


def copied(start):
    return json.loads(json.dumps(start))


_made = []


def the_starts(app):
    if not _made:
        _made.append(Starts(app, the_tickets(app)))
    return _made[0]


def routes(app):
    starts = the_starts(app)
    return {
        'GET /api/starting': lambda query: starts.answer(query, query.get('look') == '1'),
        'POST /api/starting/begin': starts.begin,
        'POST /api/starting/again': starts.again,
        'POST /api/starting/leave': starts.leave,
        'POST /api/starting/undo': starts.undo,
        'POST /api/starting/clone': starts.clone,
    }
