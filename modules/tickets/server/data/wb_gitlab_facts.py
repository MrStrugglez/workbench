"""What GitLab knows of your tickets, read only: the open ones assigned to you, their merge requests with reviewers, threads and
pipeline, their boards' columns, and the tickets nobody has.

One GraphQL request carries everything about your own open merge requests, which are nearly always all there is to ask; others
(a colleague's, one just merged) take one more. GitLab refuses a request above a complexity of 250: your own are about 110, each
project's others about 75 and up.

Don't ask for diffStatsSummary with these: GitLab 19.6 then answers CONFLICT as the detailedMergeStatus of one that has none."""

import json

import wb_gitlab
from wb_gitlab import GitLabError
from wb_merge_checks import checks_of, stops
from wb_mr_conflicts import judged

MOST_MRS = 50
THREADS = '''pageInfo { hasNextPage endCursor } nodes { resolvable resolved
  notes { nodes { system createdAt author { username name bot } systemNoteMetadata { action } } } }'''
FIELDS = '''iid projectId title state draft description sourceBranch targetBranch webUrl mergedAt
  detailedMergeStatus conflicts shouldBeRebased autoMergeEnabled headPipeline { status } commitCount mergeabilityChecks { identifier status }
  author { username name bot } assignees { nodes { username } }
  reviewers { nodes { username name bot mergeRequestInteraction { reviewState approved updatedAt } } }
  approvedBy { nodes { username name bot } }
  discussions { %s }''' % THREADS
CHECKS = ' mergeabilityChecks { identifier status }'
NOBODY = {'username': '', 'name': 'Someone', 'bot': False}
_without_checks = set()  # hosts whose GitLab has no mergeabilityChecks: their merge status says what blocks (wb_merge_checks)


def asked(query, key):
    """GraphQL's answer to query % fields. An older GitLab answers nothing at all to a field it lacks: then it's asked without the checks."""
    host = wb_gitlab.host()
    if host not in _without_checks:
        answer = wb_gitlab.graphql(query % FIELDS)
        if answer.get(key) is not None:
            return answer
    answer = wb_gitlab.graphql(query % FIELDS.replace(CHECKS, ''))
    if answer.get(key) is not None and host not in _without_checks:
        _without_checks.add(host)
    return answer


def me():
    return wb_gitlab.username()


def assigned_issues():
    return wb_gitlab.api_pages('issues?scope=assigned_to_me&state=opened&order_by=updated_at&with_labels_details=true')


def related(issue):
    """The merge requests GitLab relates to a ticket, also those that only mention it. They come without details."""
    return [from_rest(mr) for mr in wb_gitlab.api_pages(f"projects/{issue['project_id']}/issues/{issue['iid']}/related_merge_requests")]


def ticket_of(issue, merge_requests):
    return wb_gitlab.ticket_summary(issue, merge_requests)


def your_open_mrs():
    found = asked('query { currentUser { authoredMergeRequests(state: opened, includeAssigned: true, first: %d) { nodes { %%s } } } }' % MOST_MRS,
                  'currentUser').get('currentUser')
    if not found:
        raise GitLabError("GitLab didn't say which merge requests are yours.")
    return [from_graphql(node) for node in nodes(found, 'authoredMergeRequests')]


def mrs_again(merge_requests):
    """The same merge requests as they are now, a request for each project."""
    projects = {}
    for mr in merge_requests:
        projects.setdefault(project_of(mr), []).append(str(mr['iid']))
    found = []
    for path, iids in projects.items():
        answer = asked('query { project(fullPath: %s) { mergeRequests(iids: %s, first: %d) { nodes { %%s } } } }'
                       % (json.dumps(path), json.dumps(iids), min(len(iids), MOST_MRS)), 'project')
        found += [from_graphql(node) for node in nodes(answer.get('project'), 'mergeRequests')]
    return found


def project_of(mr):
    """group/app, from https://<host>/group/app/-/merge_requests/7."""
    return mr['webUrl'].split('/-/merge_requests/')[0].split('://', 1)[1].split('/', 1)[1]


def columns(project_id):
    return [column['name'] for column in (wb_gitlab.board(project_id) or {'columns': []})['columns']]


def unassigned(project_id, project):
    """The project's open tickets nobody has, at most 300."""
    issues = wb_gitlab.api_pages(f'projects/{project_id}/issues?state=opened&assignee_id=None&order_by=updated_at', 3)
    return [{'projectId': project_id, 'iid': issue['iid'], 'project': project, 'title': issue.get('title') or ''} for issue in issues]


# A merge request, from either of GitLab's APIs: wb_gitlab's summary of one, with what the state and next step need (wb_next_step).

def from_rest(mr):
    summary = wb_gitlab.merge_request_summary(mr, {})
    return {**summary, 'details': False, 'author': person_of(mr.get('author')),
            'reviewers': [{**person, 'state': None, 'approved': False, 'since': None} for person in map(person_of, mr.get('reviewers') or [])], 'approvedBy': [],
            'threads': [], 'stops': None, 'conflicts': summary['mergeStatus'] == 'conflict', 'needsRebase': False, 'autoMerge': bool(mr.get('merge_when_pipeline_succeeds')),
            'pushedAt': None, 'commits': None}


def from_graphql(node):
    notes, threads = threads_of(node)
    author, status, state = node.get('author') or NOBODY, lower(node.get('detailedMergeStatus')), node.get('state')
    commits, conflicts, checks = node.get('commitCount'), bool(node.get('conflicts')), checks_of(node.get('mergeabilityChecks'))
    pushed_at = max((note['createdAt'] for note in notes if note['system'] and (note.get('systemNoteMetadata') or {}).get('action') == 'commit'), default=None)
    if state == 'opened':
        conflicts, status = judged(('mine', node['projectId'], node['iid']), conflicts, status, (commits, pushed_at), commits)
    if checks and not conflicts:
        checks = [check for check in checks if check['id'] != 'conflict' or check['status'] != 'failed']  # said too early (wb_mr_conflicts)
    pipeline = lower((node.get('headPipeline') or {}).get('status'))
    return {
        'projectId': int(node['projectId']), 'iid': int(node['iid']), 'title': node.get('title') or '', 'state': state,
        'draft': bool(node.get('draft')), 'sourceBranch': node.get('sourceBranch'), 'targetBranch': node.get('targetBranch'),
        'webUrl': node.get('webUrl'), 'pipeline': pipeline,
        'mergeStatus': status, 'stops': stops(checks, status, pipeline, sum(thread['resolvable'] and not thread['resolved'] for thread in threads)),
        'description': node.get('description') or '', 'mergedAt': node.get('mergedAt'),
        'people': sorted({person['username'] for person in [author, *nodes(node, 'assignees')] if person['username']}),
        'details': True, 'author': person_of(author), 'reviewers': [reviewer_of(each) for each in nodes(node, 'reviewers')],
        'approvedBy': [person_of(each) for each in nodes(node, 'approvedBy')], 'threads': threads, 'conflicts': conflicts,
        'needsRebase': bool(node.get('shouldBeRebased')), 'autoMerge': bool(node.get('autoMergeEnabled')),
        'pushedAt': pushed_at, 'commits': commits,
    }


def threads_of(node):
    """Every note of the merge request, and its threads without system notes."""
    discussions = all_discussions(node)
    notes = [note for discussion in discussions for note in nodes(discussion, 'notes')]
    threads = [{'resolvable': bool(discussion.get('resolvable')), 'resolved': bool(discussion.get('resolved')),
                'notes': [{'who': person_of(note.get('author')), 'at': note['createdAt']} for note in nodes(discussion, 'notes') if not note['system']]}
               for discussion in discussions]
    return notes, [thread for thread in threads if thread['notes']]


def all_discussions(node):
    """GitLab gives a hundred at a time, and each push is one of them."""
    found, page = nodes(node, 'discussions'), (node.get('discussions') or {}).get('pageInfo') or {}
    while page.get('hasNextPage'):
        answer = wb_gitlab.graphql('query { project(fullPath: %s) { mergeRequest(iid: %s) { discussions(after: %s) { %s } } } }' % (
            json.dumps(project_of(node)), json.dumps(str(node['iid'])), json.dumps(page['endCursor']), THREADS))
        more = ((answer.get('project') or {}).get('mergeRequest') or {}).get('discussions') or {}
        found, page = found + (more.get('nodes') or []), more.get('pageInfo') or {}
    return found


def reviewer_of(node):
    said = node.get('mergeRequestInteraction') or {}
    return {**person_of(node), 'state': lower(said.get('reviewState')), 'approved': bool(said.get('approved')), 'since': said.get('updatedAt')}


def person_of(node):
    node = node or NOBODY
    return {'username': node.get('username') or '', 'name': node.get('name') or node.get('username') or 'Someone', 'bot': bool(node.get('bot'))}


def nodes(parent, name):
    return ((parent or {}).get(name) or {}).get('nodes') or []


def lower(value):
    return value.lower() if isinstance(value, str) else value


# Writing: only from Workbench's buttons, as you

def move(ticket, column, names):
    """Moves a ticket's card; None, or why GitLab didn't."""
    try:
        wb_gitlab.move_ticket(ticket['projectId'], ticket['iid'], column, names)
    except GitLabError as error:
        return str(error)
    return None


def reopen(project_id, iid, column):
    """Opens a closed ticket again, its card back in the column it was in."""
    wb_gitlab.api(f'projects/{project_id}/issues/{iid}', {'state_event': 'reopen', **({'add_labels': column} if column else {})}, method='PUT')
    wb_gitlab.forget_tickets()


take = wb_gitlab.take_ticket
