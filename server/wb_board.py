"""The Board view: every ticket in a project by its board column, moving tickets (or closing them), taking one, and
the projects it can show."""

import wb_gitlab
import wb_ticket_writes
from wb_shared import Conflict


def move(body):
    """Moves any open ticket in the project (yours or not) to a column, or closes it."""
    project_id, iid, column = int(body['projectId']), int(body['iid']), body['column']
    found = wb_gitlab.board(project_id) or {'columns': []}
    names = [c['name'] for c in found['columns']]
    if column not in ('open', 'closed') and column not in names:
        raise Conflict(f'The board changed: "{column}" is no longer one of its columns. It has been reloaded.')
    note = (body.get('note') or '').strip()
    wb_gitlab.move_ticket(project_id, iid, column, names)
    if column == 'closed' and note:
        wb_gitlab.comment_on_ticket(project_id, iid, note)
    return {'ok': True}


def projects(app):
    """The projects the Board view can show: those with tickets assigned to you and those with a clone here."""
    with_tickets = {t['project'] for t in wb_gitlab.tickets()}
    cloned = wb_gitlab.projects_that_exist(sorted(set(app.repos.by_project()) - with_tickets))
    return sorted(with_tickets | set(cloned), key=str.lower)


def routes(app):
    return {
        'GET /api/boards/projects': lambda query: projects(app),
        'GET /api/boards/labels': lambda query: wb_ticket_writes.labels(query.get('project') or ''),
        'GET /api/boards/tickets': lambda query: wb_gitlab.board_tickets(query.get('project') or ''),
        'POST /api/board/move': move,
        'POST /api/boards/take': lambda body: wb_gitlab.take_ticket(int(body['projectId']), int(body['iid'])) or {'ok': True},
    }
