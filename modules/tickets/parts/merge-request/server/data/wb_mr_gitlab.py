"""One merge request on GitLab, for its screen: what My tickets doesn't know of it, what its details can be, and writing to it (only ever from a
button, as you). Fields some GitLabs lack are asked by themselves: one GitLab doesn't know empties the whole answer."""

import json
import re
import threading
import time

import wb_gitlab
from wb_gitlab import GitLabError

STATUS = re.compile(r'\bHTTP (\d{3})\b')
BARE_STATUS = re.compile(r'\b(4\d\d|5\d\d)\b')
BOT = re.compile(r'^(project|group)_\d+_bot')
PROJECT_SECONDS = 600
NO_APPROVALS_SECONDS = 600
MORE = 'defaultSquashCommitMessage sourceBranchExists headPipeline { stages { nodes { name status } } }'
APPROVALS = 'approvalsRequired approvalsLeft'


def or_none(ask, *args):
    try:
        return ask(*args)
    except GitLabError:
        return None


def path_of(project_id, iid):
    return f'projects/{project_id}/merge_requests/{iid}'


# Reading

def read(project_id, iid):
    return mr_of(wb_gitlab.api(path_of(project_id, iid)))


def mr_of(mr):
    """The merge request as GitLab's REST API has it, in the page's words. `sha` is its newest commit: what a merge names."""
    milestone, user = mr.get('milestone'), mr.get('user') or {}
    return {
        'iid': mr['iid'], 'projectId': mr['project_id'], 'project': ((mr.get('references') or {}).get('full') or '').rsplit('!', 1)[0], 'webUrl': mr.get('web_url'), 'state': mr.get('state'),
        'title': mr.get('title') or '', 'description': mr.get('description') or '', 'lockVersion': mr.get('lock_version'), 'draft': bool(mr.get('draft')), 'sha': mr.get('sha'),
        'author': (mr.get('author') or {}).get('name') or 'Someone', 'authorUsername': (mr.get('author') or {}).get('username'), 'createdAt': mr.get('created_at'),
        'sourceBranch': mr.get('source_branch'), 'targetBranch': mr.get('target_branch'),
        'assignees': [person_of(user) for user in mr.get('assignees') or []], 'reviewers': [person_of(user) for user in mr.get('reviewers') or []],
        'labels': [label['name'] if isinstance(label, dict) else label for label in mr.get('labels') or []], 'milestone': milestone and {'id': milestone['id'], 'title': milestone['title']},
        'squash': bool(mr.get('squash')), 'remove': bool(mr.get('force_remove_source_branch') or mr.get('should_remove_source_branch')), 'autoMerge': bool(mr.get('merge_when_pipeline_succeeds')),
        'canMerge': user.get('can_merge') is not False, 'mergedAt': mr.get('merged_at'), 'mergedBy': (mr.get('merge_user') or mr.get('merged_by') or {}).get('name'),
        'commit': mr.get('squash_commit_sha') or mr.get('merge_commit_sha') or mr.get('sha'), 'squashed': bool(mr.get('squash_commit_sha')), 'closedAt': mr.get('closed_at'),
        'closedBy': (mr.get('closed_by') or {}).get('name'),
    }


def person_of(user):
    return {'id': user['id'], 'name': user.get('name') or user['username'], 'username': user['username']}


def one_node(project, iid, fields):
    answer = wb_gitlab.graphql('query { project(fullPath: %s) { mergeRequest(iid: %s) { %s } } }' % (json.dumps(project), json.dumps(str(iid)), fields))
    return (answer.get('project') or {}).get('mergeRequest')


def more(project, iid):
    """{message (GitLab's own squash message), branchExists, stages [{name, status}]}, each None where GitLab didn't say."""
    node = or_none(one_node, project, iid, MORE) or {}
    pipeline = node.get('headPipeline') or {}
    return {'message': node.get('defaultSquashCommitMessage'), 'branchExists': node.get('sourceBranchExists'),
            'stages': [{'name': stage['name'], 'status': (stage.get('status') or '').lower()} for stage in (pipeline.get('stages') or {}).get('nodes') or []]}


_no_approvals = {}


def approvals(project, iid):
    """{required, given}, None where GitLab doesn't count approvals (the free edition, whose GraphQL answers nothing to a field it lacks).
    Only that answer is remembered."""
    key = wb_gitlab.host()
    if time.time() < _no_approvals.get(key, 0):
        return None
    try:
        node = one_node(project, iid, APPROVALS)
    except GitLabError:
        return None  # not an answer: asked again next time
    if not node or node.get('approvalsRequired') is None:
        _no_approvals[key] = time.time() + NO_APPROVALS_SECONDS
        return None
    return {'required': node['approvalsRequired'], 'given': max(0, node['approvalsRequired'] - (node.get('approvalsLeft') or 0))}


_projects = {}


def squash_option(project_id):
    """The project's rule about squashing: never, always, default_on or default_off."""
    key, now = (wb_gitlab.host(), project_id), time.time()
    if key not in _projects or now - _projects[key][0] > PROJECT_SECONDS:
        found = or_none(wb_gitlab.api, f'projects/{project_id}')
        if not found:
            return _projects.get(key, (0, 'default_off'))[1]
        _projects[key] = now, found.get('squash_option') or 'default_off'
    return _projects[key][1]


_drawn = {}
_drawn_lock = threading.Lock()


def drawn(project_id, iid, project, text):
    """The description as GitLab draws it, asked once per text; None when it couldn't."""
    key = wb_gitlab.host(), project_id, iid
    with _drawn_lock:
        known = _drawn.get(key)
    if known and known[0] == text:
        return known[1]
    html = or_none(wb_gitlab.markdown_html, project_id, project, text) if text.strip() else ''
    if html is not None:
        with _drawn_lock:
            _drawn[key] = text, html
    return html


# What a detail can be

def people(project_id):
    found = wb_gitlab.api_pages(f'projects/{project_id}/users')
    return sorted((person_of(user) for user in found if user.get('state', 'active') == 'active' and not BOT.match(user['username'])), key=lambda person: person['name'].lower())


def labels(project_id):
    return [{'name': label['name'], 'color': label.get('color'), 'textColor': label.get('text_color')} for label in wb_gitlab.api_pages(f'projects/{project_id}/labels')]


def milestones(project_id):
    return [{'id': milestone['id'], 'title': milestone['title']} for milestone in wb_gitlab.api_pages(f'projects/{project_id}/milestones?state=active&include_ancestors=true')]


# Writing

def refusal(error):
    """{status, said, unreached}: what came of a write GitLab didn't do, or didn't answer."""
    found = STATUS.search(str(error)) or BARE_STATUS.search(str(error))
    status = 401 if error.kind == 'login' else int(found.group(1)) if found and error.kind == 'other' else None
    return {'status': status, 'said': str(error), 'unreached': error.kind == 'network'}


def merge(project_id, iid, payload):
    try:
        return {'mr': mr_of(wb_gitlab.api_json(f'{path_of(project_id, iid)}/merge', payload, 'PUT'))}
    except GitLabError as error:
        if error.kind == 'missing':
            raise
        return refusal(error)


def cancel_auto_merge(project_id, iid):
    wb_gitlab.api_json(f'{path_of(project_id, iid)}/cancel_auto_merge', {})


def change(project_id, iid, fields):
    return mr_of(wb_gitlab.api_json(path_of(project_id, iid), fields, 'PUT'))


def write_text(project_id, iid, fields, lock):
    """False when the text is no longer that of `lock`."""
    try:
        change(project_id, iid, fields if lock is None else {**fields, 'lock_version': lock})
    except GitLabError as error:
        if lock is not None and refusal(error)['status'] == 409:
            return False
        raise
    return True


def comment(project_id, iid, body):
    """A plain comment, not a thread that has to be resolved."""
    wb_gitlab.api_json(f'{path_of(project_id, iid)}/notes', {'body': body})


def ask_again(project, iid, user_id):
    """Asks a reviewer for another look. Raises GitLabError with GitLab's words when it refuses."""
    query = ('mutation { mergeRequestReviewerRereview(input: { projectPath: %s, iid: %s, userId: %s }) { errors } }'
             % (json.dumps(project), json.dumps(str(iid)), json.dumps(f'gid://gitlab/User/{user_id}')))
    answer = json.loads(wb_gitlab.glab('api', 'graphql', '--hostname', wb_gitlab.host(), '-f', f'query={query}') or '{}')
    result = (answer.get('data') or {}).get('mergeRequestReviewerRereview')
    said = [error.get('message') or '' for error in answer.get('errors') or []] + list((result or {}).get('errors') or [])
    if said or not result:
        raise GitLabError(' '.join(said) or 'GitLab didn’t say whether it did.')


reply, resolve = wb_gitlab.reply_to_thread, wb_gitlab.resolve_thread
