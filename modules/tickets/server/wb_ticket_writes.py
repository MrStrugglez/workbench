"""Writing to tickets on GitLab, only from Workbench's buttons: a new ticket (Claude drafts it from a few words, and
nothing reaches GitLab until you press Create), and testing steps (Claude drafts a checklist for testers; it's saved
into the ticket's description when you say)."""

import re

import wb_git
import wb_gitlab
import wb_testing
from wb_shared import Conflict, one_shot, ticket_ids
from wb_tickets import TICKET_CONTEXT_LIMIT, clean_description, the_tickets

TICKET_LINE = re.compile(r'^(TITLE|LABELS):[ \t]*(.*)$', re.MULTILINE)


def labels(project):
    """The project's labels, less its board's columns (a new ticket's column is picked on its own)."""
    project_id = wb_gitlab.project_path_id(project)
    columns = {c['name'] for c in (wb_gitlab.board(project_id) or {'columns': []})['columns']}
    return [name for name in wb_gitlab.project_labels(project_id) if name not in columns]


def close(body):
    """Closes a ticket, taking its board column label off, with the note as a comment if there is one."""
    project_id, iid = int(body['projectId']), int(body['iid'])
    columns = [c['name'] for c in (wb_gitlab.board(project_id) or {'columns': []})['columns']]
    wb_gitlab.move_ticket(project_id, iid, 'closed', columns)
    note = (body.get('note') or '').strip()
    if note:
        wb_gitlab.comment_on_ticket(project_id, iid, note)
    return {'ok': True}


def ticket_draft(app, body):
    """A title, description and labels for a new ticket in the project, from one small request with no tools."""
    project, text = body.get('project') or '', (body.get('text') or '').strip()
    if not text:
        raise Conflict('Say what the ticket is about first.')
    known = labels(project)
    prompt = (
        f'Write a GitLab ticket for the project {project} from what I say below. Keep it short and plain, in my '
        'language. The description has a sentence or two on what is wanted and why, then "### Acceptance criteria" '
        'with 2 to 5 checkboxes ("- [ ] …") a tester could check. Don\'t invent details I didn\'t give; where '
        'something important is missing, add it under "### Open questions".\n\n'
        + (f'Labels the project has: {", ".join(known)}\n\n' if known else '')
        + f'What I said:\n{text}\n\n'
        'Reply in exactly this form, with nothing before or after:\n'
        'TITLE: <a short title in the imperative or a plain description of the problem>\n'
        'LABELS: <up to 3 of the labels above, comma separated, or nothing>\n'
        '---\n<the description in Markdown>'
    )
    reply = one_shot(prompt, app.service('repos').by_project().get(project) or app.service('repos').spare_folder(), 'sonnet', 'the ticket')
    head, _, description = reply.partition('\n---')
    fields = {key: value.strip() for key, value in TICKET_LINE.findall(head)}
    suggested = [name.strip() for name in fields.get('LABELS', '').split(',')]
    return {'title': fields.get('TITLE') or text.splitlines()[0][:120],
            'description': description.strip() if description else reply,
            'labels': [name for name in suggested if name in known]}


def ticket_create(body):
    project = body.get('project') or ''
    title, description = (body.get('title') or '').strip(), (body.get('description') or '').strip()
    if not title:
        raise Conflict('The ticket needs a title.')
    project_id = wb_gitlab.project_path_id(project)
    picked = [name for name in body.get('labels') or [] if isinstance(name, str) and name]
    column = body.get('column') or 'open'
    if column != 'open':
        columns = [c['name'] for c in (wb_gitlab.board(project_id) or {'columns': []})['columns']]
        if column not in columns:
            raise Conflict(f'The board changed: "{column}" is no longer one of its columns.')
        picked.append(column)
    return wb_gitlab.create_ticket(project_id, title, description, picked, bool(body.get('assignMe')))


# Testing steps

def testing_steps(app, project_id, iid):
    the_tickets(app).ticket(project_id, iid)
    return {'steps': wb_testing.current(wb_gitlab.ticket_description(project_id, iid))}


def testing_draft(app, body):
    """Testing steps from the ticket, its MR and the branch's changes, in one small request with no tools. `description`: the ticket's
    text as it is on the page, when that isn't saved yet."""
    project_id, iid = ticket_ids(body)
    ticket = the_tickets(app).ticket(project_id, iid)
    workspace = the_tickets(app).locate(project_id, iid)
    commits, patch = changes_of(workspace)
    description = clean_description(wb_testing.without_steps(body.get('description', ticket['description'])))[:TICKET_CONTEXT_LIMIT]
    prompt = wb_testing.prompt({**ticket, 'description': description}, (workspace['mr'] or workspace['merged'] or {}).get('description'),
                               commits, patch)
    reply = one_shot(prompt, workspace['folder'] or workspace['repo'] or app.service('repos').spare_folder(), 'sonnet', 'the testing steps')
    steps = wb_testing.section(reply)
    if not steps:
        raise Conflict(f'Claude answered with something other than testing steps: {reply[:300]}')
    return {'steps': steps, 'fromChanges': bool(patch)}


def changes_of(workspace):
    """The subjects of the branch's own commits, and its diff as drafts are made from; nothing without a branch."""
    repo, (base, head) = workspace['repo'], ends_of(workspace)
    if not base:
        return [], ''
    return ([commit['subject'] for commit in wb_git.commits_between(repo, base, head)],
            wb_testing.trimmed_patch(wb_git.git(repo, 'diff', '--no-color', base, head, check=False)))


def ends_of(workspace):
    """Where the ticket's own changes start and end. Once merged its branch is no different from the target, so then they're the merged
    request's, where this clone has those commits."""
    repo, merged = workspace['repo'], workspace.get('merged')
    if repo and merged:
        try:
            refs = wb_gitlab.merge_request_ends(merged['projectId'], merged['iid'], final=True)
        except wb_gitlab.GitLabError:
            refs = {}
        found = [refs.get(name) for name in ('base_sha', 'head_sha')]
        if all(found) and all(wb_git.rev(repo, commit) for commit in found):
            return found
    if not repo or not (workspace.get('localBranch') or workspace.get('remoteBranch')):
        return None, None
    head = workspace['branch'] if workspace['localBranch'] else f"origin/{workspace['branch']}"
    return wb_git.merge_base(repo, wb_git.target_ref(repo, workspace['target']), head), head


def testing_save(app, body):
    project_id, iid = ticket_ids(body)
    the_tickets(app).ticket(project_id, iid)
    steps = (body.get('steps') or '').strip()
    if not steps:
        raise Conflict('Write the testing steps first.')
    description = wb_gitlab.ticket_description(project_id, iid)
    wb_gitlab.set_ticket_description(project_id, iid, wb_testing.with_steps(description, steps))
    return {'ok': True}


def routes(app):
    return {
        'GET /api/testing': lambda query: testing_steps(app, *ticket_ids(query)),
        'POST /api/testing/draft': lambda body: testing_draft(app, body),
        'POST /api/testing/save': lambda body: testing_save(app, body),
        'POST /api/boards/draft-ticket': lambda body: ticket_draft(app, body),
        'POST /api/boards/create-ticket': ticket_create,
        'GET /api/boards/labels': lambda query: labels(query.get('project') or ''),
        'POST /api/tickets/close': close,
    }
