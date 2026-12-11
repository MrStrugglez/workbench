"""GitLab for starting a ticket, for the glab stand-in, in a file that really changes: the one WORKBENCH_OFFLINE_STARTS names,
{ mrs: [merge request], labels: { iid: [name] }, columns: [name], writes: [every write], refuse: { "mr" | "card": what GitLab says }, slow: seconds a
write takes, commits: how many the new merge requests have }. Everything else is answered as usual, with these put in."""

import fcntl
import json
import os
import re
import sys
import time
from urllib.parse import unquote

FILE = os.environ.get('WORKBENCH_OFFLINE_STARTS')
ME = {'id': 1, 'username': 'tester', 'name': 'Test User'}
HOST = 'https://gitlab.example.com'


def change(act):
    """act(state) with the file to itself."""
    with open(FILE, 'r+', encoding='utf-8') as file:
        fcntl.flock(file, fcntl.LOCK_EX)
        state = json.load(file)
        answer = act(state)
        file.seek(0)
        json.dump(state, file)
        file.truncate()
        return state, answer


def refused(state, what):
    time.sleep(state.get('slow', 0))
    if what in state['refuse']:
        sys.stderr.write(state['refuse'][what])
        sys.exit(1)


def sent(args):
    if '--input' in args:
        with open(args[args.index('--input') + 1], encoding='utf-8') as file:
            return json.load(file)
    return dict(args[n + 1].split('=', 1) for n, each in enumerate(args) if each == '-f')


def make_mr(state, fields):
    iid = 88 + len(state['mrs'])
    state['writes'].append({'what': 'mr', **fields})
    state['mrs'].append({'id': iid, 'iid': iid, 'project_id': 101, 'state': 'opened', 'draft': False, 'web_url': f'{HOST}/group/app/-/merge_requests/{iid}',
                         'references': {'full': f'group/app!{iid}'}, 'author': ME, 'assignees': [ME], 'reviewers': [], 'has_conflicts': True,
                         'detailed_merge_status': 'commits_status', 'created_at': '2026-12-10T10:00:00Z', 'updated_at': '2026-12-10T10:00:00Z', 'merged_at': None,
                         'sha': 'aaa', **fields})
    return state['mrs'][-1]


def move_card(state, iid, fields):
    state['writes'].append({'what': 'card', 'iid': iid, **fields})
    off, on = (list(filter(None, fields.get(way, '').split(','))) for way in ('remove_labels', 'add_labels'))
    state['labels'][iid] = [name for name in state['labels'].get(iid, []) if name not in off] + on


def with_labels(state, issue):
    names = state['labels'].get(str(issue['iid']))
    return issue if names is None else {**issue, 'updated_at': '2026-12-10T10:00:00Z', 'labels': [{'name': name, 'color': '#428bca', 'text_color': '#FFFFFF'} for name in names]}


def as_graphql(mr, commits):
    me = {'username': ME['username'], 'name': ME['name'], 'bot': False}
    return {'iid': str(mr['iid']), 'projectId': 101, 'title': mr['title'], 'state': 'opened', 'draft': False, 'description': mr['description'],
            'sourceBranch': mr['source_branch'], 'targetBranch': mr['target_branch'], 'webUrl': mr['web_url'], 'mergedAt': None, 'detailedMergeStatus': 'COMMITS_STATUS',
            'conflicts': True, 'shouldBeRebased': False, 'autoMergeEnabled': False, 'headPipeline': None, 'commitCount': commits, 'author': me, 'assignees': {'nodes': [me]},
            'reviewers': {'nodes': []}, 'approvedBy': {'nodes': []}, 'discussions': {'pageInfo': {'hasNextPage': False}, 'nodes': []},
            'resolvableDiscussionsCount': 0, 'resolvedDiscussionsCount': 0, 'mergeabilityChecks': [{'identifier': 'CONFLICT', 'status': 'FAILED'}, {'identifier': 'COMMITS_STATUS', 'status': 'FAILED'}]}


def about(args, line, usual):
    """(whether it's about a start, the answer). usual(): what the stand-in answers otherwise."""
    with open(FILE, encoding='utf-8') as file:
        fcntl.flock(file, fcntl.LOCK_SH)
        state = json.load(file)
    if re.search(r'-X POST .*projects/101/merge_requests$', line):
        refused(state, 'mr')
        return True, change(lambda now: make_mr(now, sent(args)))[1]
    moved = re.search(r'-X PUT projects/101/issues/(\d+)\b', line)
    if moved:
        refused(state, 'card')
        change(lambda now: move_card(now, moved.group(1), sent(args)))
        return True, {}
    if re.search(r'-X GET projects/101/boards', line):
        lists = [{'position': n, 'label': {'name': name, 'color': '#428bca'}} for n, name in enumerate(state['columns'])]
        return True, [{'name': 'Board', 'lists': lists}] if lists else []
    wanted = re.search(r'-X GET projects/101/merge_requests\?state=opened&source_branch=(\S+)$', line)
    if wanted:
        return True, [mr for mr in state['mrs'] if mr['source_branch'] == unquote(wanted.group(1))]
    related = re.search(r'issues/(\d+)/related_merge_requests', line)
    if related:
        return True, usual() + [mr for mr in state['mrs'] if mr['description'] == f'Related to #{related.group(1)}']
    if re.search(r'-X GET issues\?scope=assigned_to_me', line):
        return True, [with_labels(state, issue) for issue in usual()]
    if re.search(r'-X GET projects/101/issues/\d+$', line):
        return True, with_labels(state, usual())
    if 'graphql' in line and 'divergedFromTargetBranch' in line and any(f'"{mr["iid"]}"' in line for mr in state['mrs']):
        return True, {'data': {'project': {'mergeRequest': as_graphql(state['mrs'][-1], state.get('commits', 0))}}}
    one = re.search(r'-X GET projects/101/merge_requests/(\d+)$|(?s:graphql.*mergeRequests\(iids: \["(\d+)"\])', line)
    mr = one and next((each for each in state['mrs'] if str(each['iid']) in one.groups()), None)
    if mr:
        return True, mr if one.group(1) else {'data': {'project': {'mergeRequests': {'nodes': [as_graphql(mr, state.get('commits', 0))]}}}}
    if 'graphql' in line and 'currentUser' in line:
        out = usual()
        out['data']['currentUser']['authoredMergeRequests']['nodes'] += [as_graphql(mr, state.get('commits', 0)) for mr in state['mrs']]
        return True, out
    return False, None
