"""The ticket's screen (docs/ticket-revamp/specs/ticket.md): its description in sections, its fields, comments and what happened; saving what
you changed; and drafts from Claude, which only ever come back to the page. The rules are in domain/, GitLab in data/wb_ticket_gitlab."""

import threading
from concurrent.futures import ThreadPoolExecutor

import wb_gitlab
import wb_ticket_drafts as drafts
import wb_ticket_gitlab as on_gitlab
from wb_description import TESTING, cut, folded, is_email, joined, new_section
from wb_my_tickets import the_my_tickets
from wb_shared import Conflict, NotFound, one_shot, ticket_ids
from wb_ticket_save import Saving
from wb_ticket_writes import changes_of, testing_draft
from wb_tickets import clean_description, the_tickets

MODEL = 'sonnet'
CHOICES = {'assignee': on_gitlab.people, 'labels': on_gitlab.labels, 'milestone': on_gitlab.milestones, 'column': on_gitlab.columns}


class TicketText:
    def __init__(self, app):
        self.app = app
        self.saving = {}  # ticket -> the lock its saves take turns with: another window's may come meanwhile
        self.lock = threading.Lock()

    # Reading

    def columns(self, project_id):
        """The board's columns as My tickets knows them; asked only when it doesn't, [] when that fails too."""
        known = the_my_tickets(self.app).there.columns(project_id)
        return known if known is not None else on_gitlab.or_none(on_gitlab.columns, project_id) or []

    def page(self, query):
        project_id, iid = ticket_ids(query)
        columns = self.columns(project_id)
        return self.shown(project_id, on_gitlab.read(project_id, iid, columns), columns)

    def shown(self, project_id, ticket, columns, sections=None):
        sections = sections or cut(ticket['description'])
        drawn = on_gitlab.drawn(project_id, ticket['project'], [section['body'] for section in sections])
        known = {label['name']: label for label in on_gitlab.or_none(on_gitlab.labels, project_id, False) or []} if ticket['labels'] else {}
        return {**ticket, 'hasBoard': bool(columns), 'isEmail': is_email(ticket['title'], sections),
                'labels': [known.get(name) or {'name': name, 'color': None, 'textColor': None} for name in ticket['labels']],
                'sections': [{**section, 'html': html} for section, html in zip(sections, drawn)]}

    @staticmethod
    def activity(query):
        return {'me': wb_gitlab.me().get('name') or wb_gitlab.username(), 'entries': on_gitlab.activity(*ticket_ids(query))}

    def choices(self, query):
        """What a field can be; asked when you press its Edit. A board column's label is the board's to change."""
        if query.get('what') not in CHOICES:
            raise Conflict('There is nothing to choose there.')
        project_id, _ = ticket_ids(query)
        found = CHOICES[query['what']](project_id)
        if query['what'] != 'labels':
            return found
        columns = self.columns(project_id)
        return [label for label in found if label['name'] not in columns]

    @staticmethod
    def html(body):
        """Text that's only on the page, as GitLab would draw it. It's kept nowhere."""
        project_id, _ = ticket_ids(body)
        return {'html': wb_gitlab.markdown_html(project_id, body.get('project') or '', body.get('text') or '')}

    # Writing to GitLab: only from a button

    def save(self, body):
        """Saves what you changed: { saved, left: [{ name, why }], clashes: { field: GitLab's }, tookOver, hasClash, page }."""
        project_id, iid = ticket_ids(body)
        fields = body.get('fields') or {}
        if 'title' in fields and not (fields['title']['now'] or '').strip():
            raise Conflict('The ticket needs a title.')
        fresh = on_gitlab.or_none(on_gitlab.columns, project_id) if 'column' in fields else None
        columns = self.columns(project_id) if fresh is None else fresh
        with self.lock:
            turn = self.saving.setdefault((project_id, iid), threading.Lock())
        with turn:
            result = Saving(lambda: on_gitlab.read(project_id, iid, columns), lambda change, lock: on_gitlab.write(project_id, iid, columns, change, lock),
                            lambda: self.names(project_id), lambda: fresh).run(body.get('description'), fields)
        ticket, sections = result.pop('ticket'), result.pop('sections')
        wb_gitlab.note_ticket(project_id, iid, title=ticket['title'], description=ticket['description'])
        return {**result, 'hasClash': bool(sections), 'page': self.shown(project_id, ticket, columns, sections)}

    @staticmethod
    def names(project_id):
        found = on_gitlab.or_none(on_gitlab.labels, project_id)
        return found if found is None else [label['name'] for label in found]

    @staticmethod
    def comment(body):
        if not (body.get('body') or '').strip():
            raise Conflict('Write the comment first.')
        on_gitlab.comment(*ticket_ids(body), body['body'])
        return {'ok': True}

    # Drafts: one small request each, with no tools. `sections`: the ticket's as they are on the page.

    def draft(self, body):
        project_id, iid = ticket_ids(body)
        make = {'sections': self.draft_sections, 'testing': self.draft_testing, 'email': self.draft_email, 'change': self.draft_change, 'comment': self.draft_comment}.get(body.get('what'))
        if not make:
            raise Conflict('There is nothing to write there.')
        ticket = the_tickets(self.app).ticket(project_id, iid)
        named = {**ticket, 'title': body.get('title') or ticket['title'], 'labels': [label['name'] for label in ticket['labels']]}
        return make(body, named, joined(body.get('sections') or []))

    def ask(self, prompt, ticket, what):
        folder = self.app.service('repos').by_project().get(ticket['project']) or self.app.service('repos').spare_folder()
        return one_shot(prompt, folder, MODEL, what)

    def draft_sections(self, body, ticket, description):
        """{ drafts: { key: text } } of the sections asked for, but the testing steps, which have their own."""
        wanted = [section for section in body['sections'] if section['key'] in body['keys'] and section['kind'] == 'section']
        if not wanted:
            raise Conflict('There is no section to write.')
        found = drafts.sections_from(self.ask(drafts.sections_prompt(ticket, description, wanted), ticket, 'the text'), wanted)
        if not found:
            raise Conflict("Claude's answer wasn't the section. Your text is as it was.")
        return {'drafts': found}

    def draft_testing(self, body, ticket, description):
        steps = testing_draft(self.app, {**body, 'description': description})['steps']
        return {'text': drafts.steps_body(steps)}

    def draft_email(self, body, ticket, description):
        """{ sections, missing }: the description written from the email, the testing steps with it, and the email, folded."""
        email = body['sections'][0]['body']
        with ThreadPoolExecutor(max_workers=2) as pool:
            written = pool.submit(self.ask, drafts.email_prompt(ticket, clean_description(email)), ticket, 'the description')
            steps = pool.submit(self.draft_testing, body, ticket, description)
            found = drafts.email_sections(written.result())
            if not found:
                raise Conflict("Claude's answer wasn't a description. The email is as it was.")
            testing, why = self.or_why(steps)
        sections = [new_section('section', heading, text) for heading, text in found if heading.lower() != TESTING.lower()]
        return {'sections': [*sections, *([new_section('testing', TESTING, testing)] if testing else []), folded(email)], 'missing': why}

    @staticmethod
    def or_why(steps):
        try:
            return steps.result()['text'], None
        except Conflict as reason:
            return None, str(reason)

    def draft_change(self, body, ticket, description):
        reply = self.ask(drafts.change_prompt(ticket, description, body.get('heading') or 'Description', body['draft'], body['wish']), ticket, 'the change')
        return {'text': drafts.section_text(drafts.words(reply), {'heading': body.get('heading') or '', 'body': body['draft']})}

    def draft_comment(self, body, ticket, description):
        said = [{'who': each['who'], 'mine': each['mine'], 'text': clean_description(each['text'])} for each in on_gitlab.activity(*ticket_ids(body)) if each['kind'] == 'comment']
        return {'text': drafts.words(self.ask(drafts.comment_prompt(ticket, clean_description(description), said, self.commits(body)), ticket, 'the comment'))}

    def commits(self, body):
        try:
            return changes_of(the_tickets(self.app).locate(*ticket_ids(body)))[0]
        except NotFound:
            return []


def routes(app):
    text = TicketText(app)
    return {
        'GET /api/ticket/page': text.page,
        'GET /api/ticket/activity': text.activity,
        'GET /api/ticket/choices': text.choices,
        'POST /api/ticket/html': text.html,
        'POST /api/ticket/save': text.save,
        'POST /api/ticket/comment': text.comment,
        'POST /api/ticket/draft': text.draft,
    }
