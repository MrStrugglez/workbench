"""What each step of starting a ticket does, and how it's seen that it's done already: the hands that wb_start_steps.run_steps and
wb_start_undo work with. Before something is made, the start remembers that it's about to (`made`), so one cut off in between still
knows what's its own."""

import time

import wb_board_columns as board
import wb_git
import wb_start_git
import wb_start_gitlab
from wb_commits import pushed
from wb_gitlab import GitLabError
from wb_shared import Conflict
from wb_start_steps import NOT_NEEDED, ON_GITLAB, UNKNOWN, Refused, card_is_there
from wb_tickets import ticket_context

HAND_OVER = '/handle-ticket'  # the skill the ticket's chats load from the tickets module's plugin
LOOK_SECONDS = 0.5


class Hands:
    """`now`: {step, waits}, what the page is told while it runs. keep(): remembers the start as it is."""

    def __init__(self, app, tickets, ticket, start, keep, now):
        self.app, self.tickets, self.ticket, self.start, self.keep, self.now = app, tickets, ticket, start, keep, now
        self.repo, self.branch = start['repo'], start['branch']
        self.key = f"{ticket['projectId']}-{ticket['iid']}"
        self.columns = []

    def is_done(self, step):
        self.now['step'] = step
        return said(step, getattr(self, f'{step}_is_done'))

    def do(self, step):
        return said(step, getattr(self, f'do_{step}'))

    def is_ready(self, step):
        if step != 'claude':
            return True
        self.now['waits'] = self.is_setting_up() and not self.claude_is_done()
        return not self.now['waits']

    def wait(self):
        self.now['step'] = 'claude'
        time.sleep(LOOK_SECONDS)

    def is_asked_again(self):
        return self.now.pop('again', False)

    # This Mac

    def branch_is_done(self):
        return bool(wb_start_git.here(self.repo, self.branch))

    def do_branch(self):
        start = self.start
        start['made']['branch'] = True
        self.keep()
        if start['use']:
            wb_start_git.follow(self.repo, self.branch)
            start['tip'] = wb_start_git.here(self.repo, self.branch)
        else:
            wb_start_git.make(self.repo, self.branch, start['tip'])

    def place(self):
        """The folder that has the branch checked out, or None."""
        return self.tickets.worktrees().place(self.repo, self.branch, self.ticket['iid'], wb_git.current_branch(self.repo))[1]

    def folder_is_done(self):
        made = self.start['made'].get('worktree')
        return bool(self.place()) and (not made or bool(self.start['setUpAt']))

    def do_folder(self):
        if self.start['where'] == 'clone':
            self.app.require_quiet(self.repo, 'your clone', untracked=True)
            self.start['made']['clone'] = {'branch': wb_git.current_branch(self.repo), 'commit': wb_start_git.head(self.repo)}
            self.keep()
            wb_start_git.switch(self.repo, self.branch, None)
            return
        worktrees, iid = self.tickets.worktrees(), self.ticket['iid']
        path = worktrees.path(self.repo, iid)
        if path and not any(each['path'] == path for each in wb_git.worktree_list(self.repo)):
            self.start['made']['worktree'] = path
            self.keep()
        worktrees.open(self.repo, iid, self.branch, f"origin/{self.start['base']}", fetch=False)
        if self.start['made'].get('worktree'):
            self.set_up(path)

    def set_up(self, path):
        """Its files and setup command. The start goes on whatever comes of it; Git shows how it went."""
        try:
            self.tickets.worktrees().set_up(self.repo, self.ticket['project'], path)
        except OSError as error:
            print(f'Setting up {path}: {error}')
        self.start['setUpAt'] = time.time()

    def is_setting_up(self):
        made = self.start['made'].get('worktree')
        return bool(made) and (self.tickets.worktrees().setup_state(made) or {}).get('state') == 'running'

    def chat(self):
        return self.app.chats.get(self.start['chatId'] or '')

    def claude_is_done(self):
        """He was told something since the start: by it (its chat may be gone by now), or by you in a chat of your own."""
        return 'claude' in self.start['worked'] or any(any(event['kind'] == 'user' for event in chat.events) for chat in self.app.chats.for_ticket(self.key)
                   if chat.id == self.start['chatId'] or chat.meta['createdAt'] >= self.start['at'])

    def do_claude(self):
        folder, ticket, words = self.place(), self.ticket, self.start['words']
        if not folder:
            raise Refused(f'{self.branch} isn’t checked out anywhere.')
        chat = self.chat()
        if not chat:
            facts = ticket_context(self.app, ticket, {'branch': self.branch, 'place': self.start['where'], 'repo': self.repo})
            chat = self.app.chats.create(self.key, folder, f"#{ticket['iid']} {ticket['title']}", self.start['mode'], facts=facts)
            self.start['chatId'] = chat.id
            self.keep()
        try:
            self.app.deliver(chat, words or {'text': HAND_OVER})
        except Exception:
            if not self.claude_is_done():
                self.app.chats.remove(chat.id)
                self.start['chatId'] = None
            raise
        self.start['words'] = None

    # GitLab

    def push_is_done(self):
        there = wb_start_git.on_gitlab(self.repo, self.branch)
        if not there or self.start['use'] or self.start['made'].get('remote'):
            return bool(there)
        if wb_git.merge_base(self.repo, there, self.branch) != there:
            raise Refused('GitLab has a branch with this name already, with other commits.')
        return True

    def do_push(self):
        self.start['made']['remote'] = True
        self.keep()
        try:
            wb_git.push(self.repo, self.branch)
        except wb_git.GitError:
            self.start['made']['remote'] = self.may_be_there()
            raise
        pushed(self.app, self.ticket['project'], self.branch)

    def may_be_there(self):
        try:
            return bool(wb_start_git.on_gitlab(self.repo, self.branch))
        except wb_git.GitError:
            return True

    def mr_is_done(self):
        found = wb_start_gitlab.open_mr(self.ticket['projectId'], self.branch)
        if found:
            self.found_mr(found)
        return bool(found)

    def found_mr(self, mr):
        self.start['mr'] = mr['iid']
        wb_start_gitlab.note_mr(self.ticket, mr)

    def do_mr(self):
        try:
            self.found_mr(wb_start_gitlab.make_mr(self.ticket, self.branch, self.start['base']))
        except GitLabError:
            if not self.mr_is_done():
                raise

    def card_is_done(self):
        project_id, iid = self.ticket['projectId'], self.ticket['iid']
        self.columns = wb_start_gitlab.columns(project_id)
        self.start['column'] = board.in_progress(self.columns)
        labels = wb_start_gitlab.labels(project_id, iid)
        if self.start['cardWas'] == UNKNOWN:
            self.start['cardWas'] = board.card_column(self.columns, labels)
        return card_is_there(self.columns, labels, self.start['cardWas'])

    def do_card(self):
        if not self.start['column']:
            return NOT_NEEDED
        return wb_start_gitlab.move(self.ticket['projectId'], self.ticket['iid'], self.start['column'], self.columns)

    # Undo it all

    def undo_facts(self):
        start, made = self.start, self.start['made']
        holds = self.place()
        there = wb_start_git.on_gitlab(self.repo, self.branch) if made.get('remote') else None
        own = holds and holds == made.get('worktree')
        mr = wb_start_gitlab.open_mr(self.ticket['projectId'], self.branch) if there or start['use'] else None
        return {'claude': self.claude_is_done(), 'mr': mr and mr['iid'],
                'settingUp': self.is_setting_up(), 'branch': wb_start_git.here(self.repo, self.branch), 'remote': there, 'holds': holds,
                'ownCommits': wb_git.count_between(self.repo, wb_git.target_ref(self.repo, start['base']), start['tip']) if there else 0,
                'changes': wb_start_git.changes(self.repo, self.branch, start['tip'], holds, self.settled_at() if own else None, bool(made.get('branch')))}

    def settled_at(self):
        """When the worktree's own setup was done writing files in it, in seconds; cut off before that, when the start began: then
        every ignored file may be yours."""
        if not self.start['setUpAt']:
            return self.start['at'] / 1000
        state = self.tickets.worktrees().setup_state(self.start['made']['worktree']) or {'at': 0}
        return max(self.start['setUpAt'], (state['at'] + 1) / 1000)

    def remove(self, what):
        start, repo = self.start, self.repo
        if what == 'remote':
            wb_start_git.remove_from_gitlab(repo, self.branch, start['tip'])
            start['made']['remote'] = False
        elif what == 'worktree':
            self.tickets.worktrees().remove({'path': start['made']['worktree']})
            start['made']['worktree'] = start['setUpAt'] = None
        elif what == 'clone':
            self.app.require_quiet(repo, 'your clone', untracked=True)
            wb_start_git.switch(repo, start['made']['clone']['branch'], start['made']['clone']['commit'])
        else:
            wb_start_git.remove_here(repo, self.branch, start['tip'])


def said(step, act):
    """Runs a step; what stops it becomes a Refused, in GitLab's own words where they're GitLab's."""
    try:
        return act()
    except GitLabError as error:
        raise Refused(wb_start_gitlab.own_words(error) if error.kind == 'other' else str(error), 'gitlab' if error.kind == 'other' else 'here')
    except wb_git.GitError as error:
        theirs = step in ON_GITLAB and 'remote:' in str(error)
        raise Refused(wb_start_gitlab.own_words(error), 'gitlab' if theirs else 'here')
    except (Conflict, OSError) as error:
        raise Refused(str(error))
