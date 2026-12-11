"""Where a ticket's tasks run (docs/ticket-revamp/specs/tasks.md, rule 33): the real path its branch is checked out in, asked again each time,
never taken from the page. In its worktree, or the clone when the branch is lent there; nowhere when it isn't checked out, or while its worktree
is still being set up."""

import os

import wb_git
from wb_shared import same_folder


def place_of(tickets, project_id, iid):
    """{ ticket, key, project, iid, folder, clone, place ('worktree' | 'clone'), branch, why } (why: where it can't run, folder None)."""
    ticket = tickets.ticket(int(project_id), int(iid))
    found = tickets.locate(int(project_id), int(iid))
    out = {'ticket': ticket, 'key': found['key'], 'project': ticket['project'], 'iid': ticket['iid'], 'branch': found['branch'],
           'clone': os.path.realpath(found['repo']) if found['repo'] else None, 'folder': None, 'place': None, 'why': None, 'mr': (found.get('mr') or {}).get('iid')}
    if not found['repo']:
        return {**out, 'why': 'There is no clone of this project on this Mac yet.', 'kind': 'noclone'}
    if not found['folder']:
        known = found.get('localBranch') or found.get('remoteBranch')
        return {**out, 'why': f"#{ticket['iid']}'s branch isn't checked out on this Mac" if known else 'No branch yet', 'kind': 'nofolder' if known else 'nobranch'}
    setup = (found.get('worktree') or {}).get('setup') or {}
    if setup.get('state') == 'running' and same_folder(found['worktree']['path'], found['folder']):
        return {**out, 'why': 'Its worktree is being set up', 'kind': 'setup'}
    folder = os.path.realpath(found['folder'])
    if not os.path.isdir(folder):
        return {**out, 'why': f"#{ticket['iid']}'s branch isn't checked out on this Mac", 'kind': 'nofolder'}
    return {**out, 'folder': folder, 'place': 'clone' if same_folder(folder, found['repo']) else 'worktree', 'kind': 'here'}


def commit_of(folder):
    try:
        return wb_git.git(folder, 'rev-parse', 'HEAD', check=False).strip() or None
    except OSError:
        return None


def ticket_by_folder(tickets, folder):
    """(ticket, place) for the ticket of yours whose branch is checked out in the folder (rule 44); LookupError when none is."""
    folder = os.path.realpath(folder or '')
    for ticket in tickets.loaded():
        found = tickets.locate(ticket['projectId'], ticket['iid'])
        if found.get('folder') and os.path.realpath(found['folder']) == folder:
            return ticket, place_of(tickets, ticket['projectId'], ticket['iid'])
    raise LookupError(f'No ticket of yours has its branch in {folder}.')
