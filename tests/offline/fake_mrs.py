"""GitLab's merge requests for the glab stand-in, in a file that really changes: the one WORKBENCH_OFFLINE_MRS names. It answers writes as GitLab
19.6 was seen to (docs/ticket-revamp/specs/merge-request.md, "Tried"), over the made-up project's real origin: a push moves the head, a merge moves the target.

{ origin: the bare repository, mrs: { "101/177": REST's merge request, and `is`: { pipeline, stages, conflict, checking, checks: { NAME: status }, commits (else counted),
reviews: { username: [state, approved, at] }, approvals: [required, left] } }, talk: { "101/177": [discussion] }, people, labels, milestones,
project: { squash_option, … and needs: ["pipeline", "threads"] to merge }, writes: [every write], refuse: { merge | text | reviewers | say | make | rereview | settle: GitLab's words },
silent: { merge: "before" | "after" } no answer, the merge not done or done, down: what every call fails with, slow: { what: seconds },
meanwhile: { "101/177": fields someone else changes once it was read `after` times }, keeps: how much of a description is kept }"""

import fcntl
import json
import os
import re
import subprocess
import sys
import time
from urllib.parse import unquote

from fake_issues import drawn

FILE = os.environ.get('WORKBENCH_OFFLINE_MRS')
ME = {'id': 1, 'username': 'tester', 'name': 'Test User'}
HOST = 'https://gitlab.example.com'
ONE = re.compile(r'-X (\w+) .*?projects/(\d+)/merge_requests/(\d+)(?:/(merge|cancel_auto_merge|notes|discussions)(?:/(\w+))?(/notes)?)?(?:\?\S*)?$')
RUNNING = ('running', 'pending')
NO_ANSWER = 'Put "https://gitlab.example.com/api/v4/…": dial tcp 10.0.0.1:443: i/o timeout'


def fail(words):
    sys.stderr.write(words)
    sys.exit(1)


def now():
    return time.strftime('%Y-%m-%dT%H:%M:%S.000Z', time.gmtime())


def git(state, *args):
    done = subprocess.run(['git', '-C', state['origin'], '-c', 'user.name=GitLab', '-c', 'user.email=gitlab@example.com', *args], capture_output=True, text=True)
    return done.stdout.strip() if done.returncode == 0 else ''


def sent(args):
    if '--input' in args:
        with open(args[args.index('--input') + 1], encoding='utf-8') as file:
            return json.load(file)
    return dict(args[n + 1].split('=', 1) for n, each in enumerate(args) if each == '-f')


def title_is_draft(mr):
    return bool(re.match(r'\s*(draft:|\[draft\])', mr['title'], re.IGNORECASE))


def fresh(state, mr):
    """The merge request as it is now: its head is the origin's, and a push ends a waiting auto-merge."""
    head = git(state, 'rev-parse', '--verify', '--quiet', f"refs/heads/{mr['source_branch']}") if mr['state'] == 'opened' else ''
    if head and head != mr['sha']:
        if mr['merge_when_pipeline_succeeds']:
            mr['merge_when_pipeline_succeeds'] = False
            system(state, mr, 'aborted the automatic merge because the source branch was updated')
        mr['sha'] = head
    mr['draft'] = title_is_draft(mr)
    return mr


def commits(state, mr):
    known = mr['is'].get('commits')
    return known if known is not None else int(git(state, 'rev-list', '--count', f"{mr['target_branch']}..{mr['sha']}") or 0)


def talk_of(state, mr):
    return state['talk'].setdefault(f"{mr['project_id']}/{mr['iid']}", [])


def system(state, mr, words, who=ME):
    number = 5000 + sum(map(len, state['talk'].values()))
    talk_of(state, mr).append({'id': f's{number}', 'individual_note': True, 'notes': [{'id': number, 'type': None, 'body': words, 'author': who, 'system': True, 'created_at': now(), 'resolvable': False}]})


def open_threads(state, mr):
    return sum(any(note.get('resolvable') and not note.get('resolved') for note in each['notes']) for each in talk_of(state, mr))


def checks(state, mr):
    """{NAME: status} of every check."""
    about, needs, count = mr['is'], state['project'].get('needs', []), commits(state, mr)
    wrong = lambda is_wrong: 'FAILED' if is_wrong else 'SUCCESS'
    found = {'CONFLICT': 'CHECKING' if about.get('checking') else wrong(about.get('conflict') or not count), 'DRAFT_STATUS': wrong(mr['draft']), 'COMMITS_STATUS': wrong(not count),
             'NEED_REBASE': 'INACTIVE', 'CI_MUST_PASS': 'INACTIVE', 'DISCUSSIONS_NOT_RESOLVED': 'INACTIVE', 'NOT_APPROVED': 'INACTIVE'}
    if 'pipeline' in needs:
        found['CI_MUST_PASS'] = 'CHECKING' if about.get('pipeline') in RUNNING else wrong(about.get('pipeline') != 'success')
    if 'threads' in needs:
        found['DISCUSSIONS_NOT_RESOLVED'] = wrong(open_threads(state, mr))
    if about.get('approvals'):
        found['NOT_APPROVED'] = wrong(about['approvals'][1])
    return {**found, **about.get('checks', {})}


def status_of(state, mr):
    found = checks(state, mr)
    if found['CONFLICT'] == 'CHECKING':
        return 'unchecked'
    if found['CI_MUST_PASS'] == 'CHECKING':
        return 'ci_still_running'
    if mr['state'] != 'opened':
        return 'not_open'
    return next((name.lower() for name, status in found.items() if status in ('FAILED', 'WARNING')), 'mergeable')


def rest(state, mr):
    found = {name: value for name, value in mr.items() if name != 'is'}
    return {**found, 'detailed_merge_status': status_of(state, mr), 'has_conflicts': bool(mr['is'].get('conflict')), 'user': {'can_merge': mr['is'].get('canMerge', True)}}


def graphql(state, mr):
    person = lambda who: {'username': who['username'], 'name': who['name'], 'bot': False}
    reviews = mr['is'].get('reviews', {})
    said = lambda who: reviews.get(who['username'], ['UNREVIEWED', False, '2026-12-08T12:00:00Z'])
    threads = talk_of(state, mr)
    resolvable = [each for each in threads if each['notes'][0].get('resolvable')]
    approved = {name: value for name, value in reviews.items() if value[1]}
    return {
        'iid': str(mr['iid']), 'projectId': mr['project_id'], 'title': mr['title'], 'state': mr['state'], 'draft': mr['draft'], 'description': mr['description'], 'sourceBranch': mr['source_branch'],
        'targetBranch': mr['target_branch'], 'webUrl': mr['web_url'], 'mergedAt': mr['merged_at'], 'mergeUser': mr.get('merge_user'), 'detailedMergeStatus': status_of(state, mr).upper(),
        'conflicts': bool(mr['is'].get('conflict') or not commits(state, mr)), 'shouldBeRebased': False, 'divergedFromTargetBranch': False, 'autoMergeEnabled': mr['merge_when_pipeline_succeeds'],
        'headPipeline': {'status': mr['is']['pipeline'].upper(), 'stages': {'nodes': [{'name': name, 'status': status} for name, status in mr['is'].get('stages', [])]}} if mr['is'].get('pipeline') else None,
        'commitCount': commits(state, mr), 'author': person(mr['author']), 'assignees': {'nodes': [person(each) for each in mr['assignees']]}, 'approved': True,
        'mergeabilityChecks': [{'identifier': name, 'status': status} for name, status in checks(state, mr).items()],
        'reviewers': {'nodes': [{**person(who), 'mergeRequestInteraction': {'reviewState': said(who)[0], 'approved': said(who)[1], 'updatedAt': said(who)[2]}} for who in mr['reviewers']]},
        'approvedBy': {'nodes': [person(who) for who in state['people'] if who['username'] in approved]},
        'resolvableDiscussionsCount': len(resolvable), 'resolvedDiscussionsCount': len(resolvable) - open_threads(state, mr),
        'defaultSquashCommitMessage': mr['is'].get('message') or mr['title'], 'sourceBranchExists': bool(git(state, 'rev-parse', '--verify', '--quiet', f"refs/heads/{mr['source_branch']}")),
        'discussions': {'pageInfo': {'hasNextPage': False}, 'nodes': [{'resolvable': bool(each['notes'][0].get('resolvable')), 'resolved': all(note.get('resolved') for note in each['notes'] if note.get('resolvable')),
                        'notes': {'nodes': [{'system': note['system'], 'createdAt': note['created_at'], 'author': person(note['author']), 'systemNoteMetadata': {'action': 'commit'} if note['system'] and note['body'].startswith('added') else None}
                                            for note in each['notes']]}} for each in threads]},
    }


def asked_graphql(state, args, line):
    query = sent(args)['query']
    if 'pipelines(ref:' in query:  # a branch's pipelines: not this fake's
        return None
    mrs = [fresh(state, mr) for mr in state['mrs'].values()]
    if 'mergeRequestReviewerRereview' in query:
        return wrote(state, 'rereview', {'query': query}, lambda: {'data': {'mergeRequestReviewerRereview': {'errors': []}}})
    if 'currentUser' in query:
        nodes = [graphql(state, mr) for mr in mrs if mr['state'] == 'opened' and mr['author']['id'] == ME['id']]
        return {'data': {'currentUser': {'authoredMergeRequests': {'nodes': nodes}}}}
    several = re.search(r'(\w+: )?project\(fullPath: "[^"]*"\) \{ mergeRequests\(iids: (\[[^]]*\])', query)
    if several:
        nodes = [graphql(state, mr) for mr in mrs if str(mr['iid']) in json.loads(several.group(2))]
        return {'data': {(several.group(1) or 'project: ')[:-2]: {'mergeRequests': {'nodes': nodes}}}}
    one = re.search(r'mergeRequest\(iid: "(\d+)"\)', query)
    mr = one and next((mr for mr in mrs if str(mr['iid']) == one.group(1)), None)
    if not mr:
        return None
    if 'approvalsRequired' in query:
        wants = mr['is'].get('approvals')
        return {'data': {'project': {'mergeRequest': {'approvalsRequired': wants[0], 'approvalsLeft': wants[1]}}}} if wants else {'errors': [{'message': "Field 'approvalsRequired' doesn't exist on type 'MergeRequest'"}]}
    return {'data': {'project': {'mergeRequest': graphql(state, mr)}}}


# Writes

def wrote(state, what, fields, act):
    if what in state['refuse']:
        return Refused(state['refuse'][what])
    state['writes'].append({'what': what, **fields})
    return act()


class Refused(str):
    pass


def merge(state, mr, fields):
    state['writes'].append({'what': 'merge', 'mr': mr['iid'], **fields})
    silent = state['silent'].get('merge')
    if silent == 'before':
        return Refused(NO_ANSWER)
    if 'merge' in state['refuse']:
        return Refused(state['refuse']['merge'])
    if mr['state'] != 'opened' or any(status in ('FAILED', 'WARNING') for status in checks(state, mr).values()):
        return Refused('glab: 405 Method Not Allowed (HTTP 405)')
    if fields['sha'] != mr['sha']:
        return Refused(f"glab: SHA does not match HEAD of source branch: {mr['sha']} (HTTP 409)")
    if fields.get('auto_merge') and mr['is'].get('pipeline') in RUNNING:
        mr.update(merge_when_pipeline_succeeds=True, merge_user=ME)
        return rest(state, mr)
    do_merge(state, mr, fields)
    return Refused(NO_ANSWER) if silent == 'after' else rest(state, mr)


def do_merge(state, mr, fields):
    target, message = mr['target_branch'], fields.get('squash_commit_message') or mr['title']
    parents = ['-p', target] + ([] if fields.get('squash') else ['-p', mr['sha']])
    made = git(state, 'commit-tree', f"{mr['sha']}^{{tree}}", *parents, '-m', message)
    git(state, 'update-ref', f'refs/heads/{target}', made)
    git(state, 'update-ref', f"refs/merge-requests/{mr['iid']}/head", mr['sha'])
    if fields.get('should_remove_source_branch'):
        git(state, 'update-ref', '-d', f"refs/heads/{mr['source_branch']}")
    mr.update(state='merged', merged_at=now(), merge_user=ME, merge_when_pipeline_succeeds=False, merge_commit_sha=None if fields.get('squash') else made, squash_commit_sha=made if fields.get('squash') else None)


def put(state, mr, fields):
    what = 'reviewers' if 'reviewer_ids' in fields else 'text' if {'title', 'description'} & set(fields) else 'details'
    if state.get('versions') and 'lock_version' in fields and fields['lock_version'] != mr['lock_version']:
        return Refused('glab: 409 Conflict (HTTP 409)')

    def act():
        left = dict(fields)
        left.pop('lock_version', None)
        for name in ('assignee', 'reviewer'):
            numbers = left.pop(f'{name}_ids', None)
            if numbers is not None:
                people = [each for number in numbers for each in state['people'] if each['id'] == number]
                mr[f'{name}s'] = people[:1] if state.get('one') else people
        off, on = (list(filter(None, left.pop(way, '').split(','))) for way in ('remove_labels', 'add_labels'))
        mr['labels'] = [name for name in mr['labels'] if name not in off] + [name for name in on if name not in mr['labels']]
        if 'milestone_id' in left:
            number = left.pop('milestone_id')
            mr['milestone'] = next((each for each in state['milestones'] if each['id'] == number), None)
        if 'description' in left and state.get('keeps'):
            left['description'] = left['description'][:state['keeps']]
        mr.update(left)
        if state.get('versions'):
            mr['lock_version'] += 1
        return rest(state, fresh(state, mr))
    return wrote(state, what, {'mr': mr['iid'], **fields}, act)


def say(state, mr, fields, thread_id):
    number = 900 + len(state['writes'])
    note = {'id': number, 'type': 'DiscussionNote' if thread_id else None, 'body': fields['body'], 'author': ME, 'system': False, 'created_at': now(), 'resolvable': bool(thread_id), 'resolved': False, 'resolved_by': None}

    def act():
        if thread_id:
            next(each for each in talk_of(state, mr) if each['id'] == thread_id)['notes'].append(note)
        else:
            talk_of(state, mr).append({'id': f'n{number}', 'individual_note': True, 'notes': [note]})
        return note
    return wrote(state, 'say', {'mr': mr['iid'], 'thread': thread_id, **fields}, act)


def settle(state, mr, fields, thread_id):
    def act():
        for note in next(each for each in talk_of(state, mr) if each['id'] == thread_id)['notes']:
            note.update(resolved=fields['resolved'], resolved_by=ME if fields['resolved'] else None)
        return {}
    return wrote(state, 'settle', {'mr': mr['iid'], 'thread': thread_id, **fields}, act)


def make(state, fields):
    def act():
        iid = 1 + max([87, *(mr['iid'] for mr in state['mrs'].values())])
        mr = {'id': iid, 'iid': iid, 'project_id': 101, 'state': 'opened', 'draft': False, 'web_url': f'{HOST}/group/app/-/merge_requests/{iid}', 'references': {'full': f'group/app!{iid}'}, 'author': ME,
              'assignees': [ME], 'reviewers': [], 'labels': [], 'milestone': None, 'created_at': now(), 'updated_at': now(), 'merged_at': None, 'sha': None, 'merge_when_pipeline_succeeds': False, 'squash': False,
              'force_remove_source_branch': True, 'source_project_id': 101, 'target_project_id': 101, **{name: fields[name] for name in ('title', 'description', 'source_branch', 'target_branch')}, 'is': {}}
        mr['description'] = mr['description'][:state.get('keeps') or None]
        state['mrs'][f'101/{iid}'] = mr
        return rest(state, fresh(state, mr))
    return wrote(state, 'make', fields, act)


def someone_else(state, key):
    """What a colleague does between two reads of yours."""
    theirs = state.get('meanwhile', {}).get(key)
    if theirs and theirs['after'] <= 0:
        state['mrs'][key].update(theirs['fields'])
        del state['meanwhile'][key]
    elif theirs:
        theirs['after'] -= 1


def answer(state, args, line):
    if 'graphql' in line:
        return asked_graphql(state, args, line)
    if '-X POST markdown' in line:
        return {'html': drawn(sent(args)['text'])}
    if re.search(r'-X POST .*projects/101/merge_requests$', line):
        return make(state, sent(args))
    listed = re.search(r'-X GET projects/\d+/(users|labels|milestones)\b', line)
    if listed:
        return state[{'users': 'people'}.get(listed.group(1), listed.group(1))]
    if re.search(r'-X GET projects/101$', line):
        return {'id': 101, 'default_branch': 'develop', 'namespace': {'kind': 'user'}, **state['project']}
    wanted = re.search(r'merge_requests\?state=opened&source_branch=(\S+)$', line)
    if wanted:
        return [rest(state, fresh(state, mr)) for mr in state['mrs'].values() if mr['state'] == 'opened' and mr['source_branch'] == unquote(wanted.group(1))]
    related = re.search(r'issues/(\d+)/related_merge_requests', line)
    if related:
        return [rest(state, fresh(state, mr)) for mr in state['mrs'].values() if re.search(rf'#{related.group(1)}\b', mr['description'])]
    one = ONE.search(line)
    mr = one and state['mrs'].get(f'{one.group(2)}/{one.group(3)}')
    if not mr:
        return None
    return about_one(state, args, one, mr)


def about_one(state, args, one, mr):
    method, what, thread_id, is_reply = one.group(1), *one.group(4, 5, 6)
    fresh(state, mr)
    if method == 'GET':
        if not what:
            someone_else(state, f"{mr['project_id']}/{mr['iid']}")
        return talk_of(state, mr) if what else rest(state, fresh(state, mr))
    if what == 'merge':
        return merge(state, mr, sent(args))
    if what == 'cancel_auto_merge':
        mr['merge_when_pipeline_succeeds'] = False
        state['writes'].append({'what': 'cancel', 'mr': mr['iid']})
        return {'status': 'success'}
    if what == 'notes' or is_reply:
        return say(state, mr, sent(args), thread_id)
    return settle(state, mr, sent(args), thread_id) if what == 'discussions' else put(state, mr, sent(args))


def slow_for(state, line):
    """Writes wait outside the lock, so the page can go on reading."""
    names = {'merge': r'/merge$', 'say': r'/notes$', 'text': r'-X PUT .*merge_requests/\d+$', 'make': r'-X POST .*/merge_requests$', 'page': r'-X GET projects/\d+/merge_requests/\d+$'}
    return sum(seconds for what, seconds in state.get('slow', {}).items() if re.search(names[what], line))


def cue(number):
    """The page's way to say "now" to its test: waits until the test has done what comes next (MrServer.on_cue)."""
    path = f'{FILE}.cue-{number}'
    with open(path, 'w', encoding='utf-8'):
        pass
    while os.path.exists(path):
        time.sleep(0.05)
    return []


def about(args, line):
    """(whether it's about merge requests, the answer)."""
    cued = re.search(r'projects/(99\d)/milestones', line)
    if cued:
        return True, cue(cued.group(1))
    with open(FILE, encoding='utf-8') as file:
        fcntl.flock(file, fcntl.LOCK_SH)
        seconds = slow_for(json.load(file), line)
    time.sleep(seconds)
    with open(FILE, 'r+', encoding='utf-8') as file:
        fcntl.flock(file, fcntl.LOCK_EX)
        state = json.load(file)
        if state.get('down'):
            fail(state['down'])
        found = answer(state, args, line)
        file.seek(0)
        json.dump(state, file)
        file.truncate()
    if isinstance(found, Refused):
        fail(str(found))
    return found is not None, found
