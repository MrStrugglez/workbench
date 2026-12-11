"""What's handed to Claude from the Git screen, each time by a press: a drafted commit message (one small request), and work for the ticket's chat."""

import wb_git
from wb_git_acts import the_acts
from wb_git_authors import without_assistant
from wb_git_files import chosen, names_of
from wb_git_history import patch
from wb_git_rules import LOOK_AGAIN, WORKING, finish_first, not_here
from wb_git_snapshot import files_between, is_tree
from wb_git_told import require, told
from wb_shared import Conflict, one_shot

DIFF_LIMIT = 30000
LOG_LIMIT = 4000
COMMIT_AND_PUSH = 'Commit the uncommitted work in sensible commits, then push.'
RESOLVE = "Resolve the conflicts of merging {target}, keeping what both sides meant. Ask me when it isn't clear. Don't commit the merge."


class Hands:
    def __init__(self, app):
        self.app = app
        self.acts = the_acts(app)
        self.looks = self.acts.looks

    def draft(self, body):
        """A message for the ticked files, as they were shown."""
        workspace = self.looks.workspace(body)
        folder, head, seen = workspace['folder'], body.get('head'), body.get('seen')
        if not folder or not is_tree(folder, seen) or head and not wb_git.BLOB_ID.match(head):
            raise Conflict(LOOK_AGAIN, {'kind': 'look'})
        with told():
            files = chosen(files_between(folder, head, seen), body.get('paths') or [])
            changes = patch(folder, head, seen, names_of(files), DIFF_LIMIT)
        recent = wb_git.git(folder, 'log', '-10', '--no-merges', '--format=%s', check=False).strip()
        answer = one_shot(
            'Write a git commit message for these changes. One subject line in the imperative mood, at most 72 characters, in the same style as the '
            'recent subjects below; add a short body after a blank line only if the subject alone would leave out something important. Never name '
            'who or what wrote it, and no co-author lines.\n\n'
            f'Recent subjects:\n{recent}\n\nThe diff:\n{changes}\n\nReply with the message only: no preamble, no quotes, no code fence.',
            folder, 'haiku', 'the commit message')
        subject, _, text = without_assistant(answer).partition('\n')
        return {'message': subject.strip(), 'description': text.strip()}

    def hand(self, body):
        """Gives the ticket's chat one of the jobs the screen offers. Resolving a merge's conflicts starts the merge first, as Merge and
        resolve does; the chat is told only once it stopped at them."""
        state = self.looks.look(body)
        if body.get('job') == 'merge' and not state['operation']:
            if state['working']:
                raise Conflict(WORKING)
            started = self.acts.merge({**body, 'resolve': True})
            if not started['conflicts']:
                return started
            state = self.looks.look(body)
        words = self.words(body.get('job'), state)
        chat = self.looks.tickets().ticket_chat(self.looks.ticket(body), self.looks.workspace(body), body.get('chatId'))
        self.app.deliver(chat, {'text': words})
        if body['job'] == 'commit':
            self.looks.hand(state['key'], chat)
        return self.acts.answer(body, chatId=chat.id)

    def words(self, job, state):
        if job == 'commit':
            require(state, 'handCommit')
            return COMMIT_AND_PUSH
        reason = not_here(state) or (WORKING if state['working'] else None)
        if reason:
            raise Conflict(reason)
        if job == 'setup':
            return self.setup_words(state)
        if job == 'pull':
            return (finish_or(state) or f"My commits on {state['branch']} conflict with the ones on GitLab. Rebase them on origin/{state['branch']} and resolve the conflicts, "
                    "keeping what both sides meant. Ask me when it isn't clear. Don't push.")
        if job == 'merge':
            if not state['operation'] or state['operation']['kind'] != 'merge':
                return finish_or(state) or self.no_merge()
            return RESOLVE.format(target=state['target'])
        raise Conflict('That is nothing to hand over.')

    @staticmethod
    def no_merge():
        raise Conflict('There is no merge going on.')

    def setup_words(self, state):
        setup = state['setup']
        if not setup or setup['state'] not in ('failed', 'interrupted'):
            raise Conflict('The setup did not fail.')
        log = (self.looks.worktrees().setup_log(state['folder']) or '')[-LOG_LIMIT:]
        return f"Setting up this worktree failed. The command was:\n\n{setup['command']}\n\nThe end of its log:\n\n```\n{log}\n```\n\nFind out why and fix it."


def finish_or(state):
    """Nothing, unless something else is going on that has to end first."""
    reason = finish_first(state)
    if reason:
        raise Conflict(reason)
    return None


def routes(app):
    hands = Hands(app)
    return {'POST /api/git/draft': hands.draft, 'POST /api/git/hand': hands.hand}
