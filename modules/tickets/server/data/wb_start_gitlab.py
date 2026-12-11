"""GitLab for starting a ticket: its merge request, before there's any commit, and its card."""

import re
from urllib.parse import quote

import wb_gitlab

DRAFT = re.compile(r'^\s*(?:\[draft\]|\(draft\)|draft:|draft\s+-)\s*', re.IGNORECASE)


def open_mr(project_id, branch):
    """The open merge request from the branch, as GitLab gives it, or None."""
    found = wb_gitlab.api(f'projects/{project_id}/merge_requests?state=opened&source_branch={quote(branch, safe="")}')
    return found[0] if found else None


def make_mr(ticket, branch, target, title=None, description=None):
    """An open merge request, yours, without a reviewer: with the ticket's title and a description that links the ticket, unless you wrote them."""
    return wb_gitlab.api_json(f"projects/{ticket['projectId']}/merge_requests", {
        'source_branch': branch, 'target_branch': target, 'title': title or title_of(ticket),
        'description': f"Related to #{ticket['iid']}" if description is None else description,
        'assignee_id': wb_gitlab.me()['id']})


def note_mr(ticket, mr):
    """Puts it with the ticket in the list everyone reads, at once: asking for the whole list again takes seconds."""
    known = (wb_gitlab.cached_ticket(ticket['projectId'], ticket['iid']) or ticket)['mergeRequests']
    if not any((each['projectId'], each['iid']) == (ticket['projectId'], mr['iid']) for each in known):
        summary = wb_gitlab.merge_request_summary({'project_id': ticket['projectId'], 'state': 'opened', **mr}, {})
        wb_gitlab.note_ticket(ticket['projectId'], ticket['iid'], mergeRequests=[*known, summary])


def title_of(ticket):
    """The ticket's title, less a "Draft:" that would make the merge request one."""
    title = ticket['title']
    while DRAFT.match(title):
        title = DRAFT.sub('', title, count=1)
    return title or f"#{ticket['iid']}"


def labels(project_id, iid):
    """The ticket's labels now."""
    return [label if isinstance(label, str) else label['name'] for label in wb_gitlab.api(f'projects/{project_id}/issues/{iid}')['labels']]


def columns(project_id):
    return [column['name'] for column in (wb_gitlab.board(project_id) or {'columns': []})['columns']]


move = wb_gitlab.move_ticket


def own_words(error):
    """What GitLab said, without glab's and git's wrapping: "403 Forbidden", "You are not allowed to push code to this project."."""
    text = str(error)
    remote = [re.sub(r'^GitLab:\s*', '', line[len('remote:'):].strip()) for line in text.splitlines() if line.startswith('remote:')]
    remote = [line for line in remote if line.strip('= ') and not line.startswith('ERROR:')] or \
             [line[len('ERROR:'):].strip() for line in remote if line.startswith('ERROR:')]
    if remote:
        return ' '.join(remote)
    return re.sub(r'\s*\(HTTP \d+\)\s*$', '', re.sub(r'^(glab|ERROR|fatal|error):\s*', '', text.strip()))[:300]
