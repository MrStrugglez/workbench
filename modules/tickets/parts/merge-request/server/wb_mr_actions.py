"""What the merge request's buttons do on GitLab, as you and only when pressed (docs/ticket-revamp/specs/merge-request.md, "Does"). The page
names the merge request it showed, and nothing happens to another."""

import threading

import wb_git
import wb_mr_drafts as drafts
import wb_mr_gitlab as on_gitlab
from wb_gitlab import GitLabError
from wb_mr_box import box
from wb_mr_merging import merged
from wb_mr_page import the_page
from wb_mr_saving import applied, card_step, save_text, without_draft
from wb_shared import Conflict, one_shot, ticket_ids

MODEL = 'sonnet'
NO_REASON = ('405', '422')


class MrActions:
    def __init__(self, app):
        self.app, self.tickets, self.shown = app, app.service('tickets'), the_page(app)
        self.merging, self.turns, self.lock = set(), {}, threading.Lock()

    def desk(self):
        return self.tickets.mr_desk

    def asked(self, body):
        """(ticket, merge request) the page is about."""
        ticket = self.tickets.ticket(*ticket_ids(body))
        wanted = body.get('mrProject'), body.get('mr')
        mr = next((each for each in ticket['mergeRequests'] if (each['projectId'], each['iid']) == wanted), None)
        if not mr:
            raise Conflict(f"!{body.get('mr')} isn’t this ticket’s merge request any more. Nothing was done.")
        return ticket, mr

    def turn(self, mr):
        """Writes to one merge request's text or people go one after the other: each reads before it writes."""
        with self.lock:
            return self.turns.setdefault((mr['projectId'], mr['iid']), threading.Lock())

    def look(self, ticket, mr):
        """Read again, so every place that shows it agrees. The write is done by then: a failure here isn't its failure."""
        return on_gitlab.or_none(self.desk().look, ticket, mr)

    # Merging

    def merge(self, body):
        """{outcome, said}: see wb_mr_merging.merged."""
        ticket, mr = self.asked(body)
        key = mr['projectId'], mr['iid']
        with self.lock:
            if key in self.merging:
                raise Conflict(f"!{mr['iid']} is being merged already.")
            self.merging.add(key)
        try:
            found = dict(merged(lambda payload: on_gitlab.merge(*key, payload), lambda: on_gitlab.or_none(on_gitlab.read, *key), body))
        except ValueError as why:
            raise Conflict(str(why))
        finally:
            with self.lock:
                self.merging.discard(key)
        return self.after_merge(ticket, mr, found)

    def after_merge(self, ticket, mr, found):
        if found['outcome'] == 'forbidden':
            on_gitlab.read(mr['projectId'], mr['iid'])  # raises when it's the sign-in that's refused
            found['said'] = f"You can’t merge into {mr['targetBranch']}. Ask a maintainer."
        now = self.look(ticket, mr)
        if found['outcome'] == 'refused':
            found['said'] = self.reason(now, found['said'])
        if found['outcome'] == 'merged':
            threading.Thread(target=self.fetch_base, args=(ticket, mr), daemon=True).start()
        return found

    def reason(self, mr, said):
        """GitLab often refuses without saying why: then what blocks it now is the reason."""
        lines = [line['text'] for line in box({**mr, 'approvals': None, 'canMerge': True}, {'files': 0, 'commits': 0})['lines'] if line['needed']] if mr else []
        if lines:
            return f"{', '.join(lines)}."
        if mr and mr['state'] == 'closed':
            return 'It’s closed.'
        return 'It didn’t say why.' if any(status in said for status in NO_REASON) else self.desk().own_words(said)

    def fetch_base(self, ticket, mr):
        """The base as it is with the merge in it. Only origin's copy here changes."""
        repo = self.tickets.repos().by_project().get(ticket['project'])
        if repo:
            wb_git.fetch_quietly(repo, mr['targetBranch'])

    def cancel(self, body):
        ticket, mr = self.asked(body)
        on_gitlab.cancel_auto_merge(mr['projectId'], mr['iid'])
        self.look(ticket, mr)
        return {'ok': True}

    # Its text

    def text(self, body):
        """Saves your title and description over the ones you started from: see wb_mr_saving.save_text."""
        ticket, mr = self.asked(body)
        was, now = body['was'], body['now']
        if not (now.get('title') or '').strip():
            raise Conflict('The merge request needs a title.')
        ids = mr['projectId'], mr['iid']
        with self.turn(mr):
            found = save_text(lambda: on_gitlab.read(*ids), lambda fields, lock: on_gitlab.write_text(*ids, fields, lock), was, now)
        self.look(ticket, mr)
        return found

    def ready(self, body):
        ticket, mr = self.asked(body)
        with self.turn(mr):
            there = on_gitlab.read(mr['projectId'], mr['iid'])
            title = without_draft(there['title'])
            if title != there['title'] and not on_gitlab.write_text(mr['projectId'], mr['iid'], {'title': title or f"!{mr['iid']}"}, there['lockVersion']):
                raise Conflict('Its title changed on GitLab just now. Try again.')
        self.look(ticket, mr)
        return {'ok': True}

    def draft(self, body):
        """A title and description from the changes; they only come back to the page."""
        ticket = self.tickets.ticket(*ticket_ids(body))
        workspace = self.tickets.require_repo(*ticket_ids(body))
        changes = self.desk().changes(workspace)
        if not changes or not changes['commits']:
            raise Conflict('There are no commits here to read yet.')
        found = drafts.draft_from(one_shot(drafts.prompt(ticket, body, changes), workspace['folder'] or workspace['repo'], MODEL, 'the description'), body['title'])
        if not found:
            raise Conflict('The answer wasn’t a description.')
        return found

    # Its people, labels and milestone

    def details(self, body):
        """Saves one detail, only what you changed of it: {missing (what GitLab didn't keep), card (see MrDesk.move_card, None when it stays)}."""
        ticket, mr = self.asked(body)
        save = {'assignees': self.save_people, 'reviewers': self.save_people, 'labels': self.save_labels, 'milestone': self.save_milestone}.get(body.get('what'))
        if not save:
            raise Conflict('There is nothing to save there.')
        ids = mr['projectId'], mr['iid']
        with self.turn(mr):
            there = on_gitlab.read(*ids)
            if there['state'] != 'opened' and body['what'] != 'labels':
                raise Conflict(f"!{mr['iid']} is {there['state']}. Only its labels can change.")
            missing, kept = save(ids, there, body)
        # Where the card goes follows what GitLab has now, with whoever else is a reviewer too.
        step = card_step(there['reviewers'], kept) if body['what'] == 'reviewers' else None
        card = self.desk().move_card(ticket, step, body['column']) if step and body.get('column') else None
        self.look(ticket, mr)
        return {'missing': missing, 'card': card}

    @staticmethod
    def save_people(ids, there, body):
        """`was` and `now` are people's ids. → (who GitLab didn't keep, who it has)."""
        what, now = body['what'], [person['id'] for person in there[body['what']]]
        wanted = applied(now, body['was'], body['now'])
        if wanted == now:
            return [], there[what]
        kept = on_gitlab.change(*ids, {f"{what[:-1]}_ids": wanted or [0]})[what]
        return [each for each in wanted if each not in {person['id'] for person in kept}], kept

    @staticmethod
    def save_labels(ids, there, body):
        on = set(body['now']) - set(body['was']) - set(there['labels'])
        off = (set(body['was']) - set(body['now'])) & set(there['labels'])
        unknown = on - {label['name'] for label in on_gitlab.labels(ids[0])} if on else set()
        if unknown:
            raise Conflict(f'The project has no label “{min(unknown)}” now.')  # GitLab would make a new one
        if on or off:
            on_gitlab.change(*ids, {name: ','.join(sorted(labels)) for name, labels in (('add_labels', on), ('remove_labels', off)) if labels})
        return [], None

    @staticmethod
    def save_milestone(ids, there, body):
        was, now, is_now = body['was'], body['now'], (there['milestone'] or {}).get('id')
        if is_now not in (was, now):
            raise Conflict(f"Someone made the milestone {(there['milestone'] or {}).get('title') or 'none'} meanwhile. Nothing was saved.")
        if is_now != now:
            on_gitlab.change(*ids, {'milestone_id': now or 0})
        return [], None

    def card(self, body):
        """The card alone: after it didn't go with the reviewers, or to testing for a merged ticket that isn't among yours."""
        if body.get('step') not in ('review', 'progress', 'testing'):
            raise Conflict('There’s no such column.')
        return self.desk().move_card(self.tickets.ticket(*ticket_ids(body)), body['step'], body.get('column'))

    def again(self, body):
        ticket, mr = self.asked(body)
        there = on_gitlab.read(mr['projectId'], mr['iid'])
        person = next((each for each in there['reviewers'] if each['username'] == body.get('username')), None)
        if not person:
            raise Conflict('They’re no longer a reviewer. Nobody was asked.')
        try:
            on_gitlab.ask_again(there['project'], mr['iid'], person['id'])
        except GitLabError as error:
            raise error if error.kind != 'other' else Conflict(f"GitLab didn’t ask {person['name']}: {self.desk().own_words(error)}")
        self.look(ticket, mr)
        return {'ok': True}

    # Talk

    def say(self, body):
        """A reply in a thread, or a plain comment."""
        _, mr = self.asked(body)
        if not (body.get('body') or '').strip():
            raise Conflict('Write something first.')
        if body.get('thread'):
            on_gitlab.reply(mr['projectId'], mr['iid'], body['thread'], body['body'])
        else:
            on_gitlab.comment(mr['projectId'], mr['iid'], body['body'])
        return {'ok': True}

    def settle(self, body):
        _, mr = self.asked(body)
        on_gitlab.resolve(mr['projectId'], mr['iid'], body['thread'], body.get('resolved') is True)
        return {'ok': True}

    # Making one

    def create(self, body):
        """{iid, made, failed, column, whole (GitLab kept the whole description)}: see wb_mr_making.make."""
        words = {'title': (body.get('title') or '').strip(), 'description': body.get('description') or ''}
        if not words['title']:
            raise Conflict('The merge request needs a title.')
        ticket = self.tickets.ticket(*ticket_ids(body))
        if body.get('branch') != self.tickets.locate(*ticket_ids(body))['branch']:
            raise Conflict('The ticket’s branch changed since you looked. Nothing was made.')
        found = self.desk().make(ticket, words)
        there = on_gitlab.or_none(on_gitlab.read, ticket['projectId'], found['iid']) if found['made'] else None
        return {**found, 'whole': not there or there['description'].replace('\r\n', '\n').strip() == words['description'].strip()}


def routes(app):
    actions = MrActions(app)
    return {
        'POST /api/mr/merge': actions.merge,
        'POST /api/mr/cancel': actions.cancel,
        'POST /api/mr/text': actions.text,
        'POST /api/mr/ready': actions.ready,
        'POST /api/mr/write': actions.draft,
        'POST /api/mr/details': actions.details,
        'POST /api/mr/card': actions.card,
        'POST /api/mr/again': actions.again,
        'POST /api/mr/say': actions.say,
        'POST /api/mr/settle': actions.settle,
        'POST /api/mr/make': actions.create,
    }
