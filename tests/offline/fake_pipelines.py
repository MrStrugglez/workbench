"""GitLab's pipelines for the glab stand-in, in a file that really changes: the one WORKBENCH_OFFLINE_PIPELINES names. Reads answer as GitLab
19.6 does for the calls Workbench makes (GraphQL rows by branch and merge request, REST pipelines, jobs, traces, deployments); writes (run,
retry, cancel, play) are kept in `writes` and change the pipelines the way GitLab would, so a test sees what was sent and what follows.

{ project, host, pipelines: [{ id, iid, status, ref, sha, source, title, user, at, startedAt, finishedAt, duration, mr, jobs: [{ id, name, stage,
status, duration, startedAt, allowFailure, environment, manual, failureReason, runner }] }], traces: { job id: text }, tests: { pipeline id: test report },
writes: [every write], refuse: { run | retry | cancel | play: GitLab's words }, down: what every call fails with }"""

import fcntl
import json
import os
import re
import sys
import time

FILE = os.environ.get('WORKBENCH_OFFLINE_PIPELINES')
ME = {'id': 1, 'username': 'tester', 'name': 'Test User'}
ENDED = ('success', 'failed', 'canceled', 'skipped', 'manual')
REST = re.compile(r'-X (GET|POST) (?:.* )?projects/([^/ ]+)/(pipelines?|jobs|deployments)(?:/(\d+))?(?:/(\w+))?(?:\?(\S*))?$')
TRACE = re.compile(r'projects/[^/ ]+/jobs/(\d+)/trace$')


def now():
    return time.strftime('%Y-%m-%dT%H:%M:%SZ', time.gmtime())


def fail(words):
    sys.stderr.write(words)
    sys.exit(1)


def node(state, p):
    return {'id': f"gid://gitlab/Ci::Pipeline/{p['id']}", 'iid': str(p['iid']), 'status': p['status'].upper(), 'ref': p['ref'], 'sha': p['sha'],
            'duration': p.get('duration'), 'createdAt': p['at'], 'finishedAt': p.get('finishedAt'), 'source': p['source'],
            'user': {'username': p['user']['username'], 'name': p['user']['name']}, 'commit': {'title': p['title']},
            'stages': {'nodes': [{'name': name, 'status': status} for name, status in stages(p)]}}


def stages(p):
    order = ('failed', 'running', 'pending', 'preparing', 'waiting_for_resource', 'created', 'manual', 'scheduled', 'canceled', 'success', 'skipped')
    found = {}
    for job in p['jobs']:
        found.setdefault(job['stage'], set()).add('success' if job['status'] == 'failed' and job.get('allowFailure') else job['status'])
    return [(name, next(s for s in order if s in states)) for name, states in found.items()]


def rest_pipeline(state, p):
    return {'id': p['id'], 'iid': p['iid'], 'status': p['status'], 'ref': p['ref'], 'sha': p['sha'], 'source': p['source'], 'created_at': p['at'],
            'started_at': p.get('startedAt'), 'finished_at': p.get('finishedAt'), 'duration': p.get('duration'), 'queued_duration': 2, 'user': p['user'],
            'web_url': f"{state['host']}/{state['project']}/-/pipelines/{p['id']}", 'yaml_errors': None}


def rest_job(state, p, job):
    return {'id': job['id'], 'name': job['name'], 'stage': job['stage'], 'status': job['status'], 'duration': job.get('duration'),
            'queued_duration': 1, 'started_at': job.get('startedAt'), 'finished_at': None, 'allow_failure': bool(job.get('allowFailure')),
            'failure_reason': job.get('failureReason'), 'web_url': f"{state['host']}/{state['project']}/-/jobs/{job['id']}",
            'runner': {'description': job.get('runner', 'mac-mini-2')}, 'ref': p['ref'], 'pipeline': {'id': p['id']},
            'commit': {'short_id': p['sha'][:8], 'title': p['title']}, 'artifacts': [], 'artifacts_file': None}


def by_ref(state, ref, mr=None, success=False):
    found = [p for p in state['pipelines'] if (p['ref'] == ref or (mr and p.get('mr') == mr)) and (not success or p['status'] == 'success')]
    return sorted(found, key=lambda p: p['id'], reverse=True)


def graphql(state, query):
    if 'pipeline(id:' in query:
        wanted = int(re.search(r'Ci::Pipeline/(\d+)', query).group(1))
        p = next((p for p in state['pipelines'] if p['id'] == wanted), None)
        return {'data': {'project': {'pipeline': p and {'jobs': {'nodes': [{'name': j['name'], 'manualJob': bool(j.get('manual'))} for j in p['jobs']]}}}}}
    ref = re.search(r'pipelines\(ref: "([^"]+)"', query)
    if not ref:
        return {'data': {'project': {'pipelines': {'nodes': [{'id': p['id']} for p in state['pipelines'][:1]]}}}}
    mr = re.search(r'mergeRequest\(iid: "(\d+)"\)', query)
    count = int(re.search(r'first: (\d+)', query).group(1))
    own = [node(state, p) for p in by_ref(state, ref.group(1), success='status: SUCCESS' in query)[:count]]
    project = {'pipelines': {'nodes': own}}
    if mr:
        project['mergeRequest'] = {'pipelines': {'nodes': [node(state, p) for p in by_ref(state, None, int(mr.group(1)))[:count]]}}
    return {'data': {'project': project}}


def write(state, kind, item_id, action, sent):
    state['writes'].append({'kind': kind, 'id': item_id, 'action': action, **({'sent': sent} if sent else {})})
    if action in state.get('refuse', {}):
        return fail(state['refuse'][action])
    if kind == 'pipeline' and action == 'run':
        number = max([p['id'] for p in state['pipelines']] + [900]) + 1
        p = {'id': number, 'iid': number - 800, 'status': 'created', 'ref': sent['ref'], 'sha': 'f00dfeed', 'source': 'web', 'title': 'Run by hand',
             'user': ME, 'at': now(), 'startedAt': None, 'mr': None, 'jobs': [{'id': number * 10, 'name': 'analyze', 'stage': 'check', 'status': 'created'}]}
        state['pipelines'].append(p)
        return rest_pipeline(state, p)
    for p in state['pipelines']:
        jobs = p['jobs'] if kind == 'pipeline' and p['id'] == item_id else [j for j in p['jobs'] if kind == 'job' and j['id'] == item_id]
        for job in jobs:
            if action == 'retry' and job['status'] in ('failed', 'canceled') + (('success',) if kind == 'job' else ()):
                job.update(status='pending', duration=None)
            elif action == 'cancel' and job['status'] not in ENDED:
                job['status'] = 'canceled'
            elif action == 'play' and job['status'] == 'manual':
                job['status'] = 'pending'
        if jobs:
            p['status'] = 'running' if any(j['status'] in ('pending', 'running') for j in p['jobs']) else ('canceled' if action == 'cancel' else p['status'])
            return rest_job(state, p, jobs[0]) if kind == 'job' else rest_pipeline(state, p)
    return fail('404 Not found')


def rest(state, args, method, _project, what, item_id, more, query):
    pipelines = {p['id']: p for p in state['pipelines']}
    jobs = {j['id']: (p, j) for p in state['pipelines'] for j in p['jobs']}
    if method == 'POST':
        sent = {}
        if '--input' in args:
            with open(args[args.index('--input') + 1], encoding='utf-8') as file:
                sent = json.load(file)
        kind = 'job' if what == 'jobs' else 'pipeline'
        return write(state, kind, int(item_id) if item_id else None, more or 'run', sent)
    if what == 'deployments':
        return [{'id': j['id'], 'environment': {'name': j['environment']}, 'deployable': {'id': j['id'], 'name': j['name'], 'pipeline': {'id': p['id']}}}
                for p in state['pipelines'] for j in p['jobs'] if j.get('environment')]
    if what == 'jobs' and item_id:
        p, job = jobs[int(item_id)]
        return rest_job(state, p, job)
    if what == 'pipelines' and not item_id:
        ref = re.search(r'ref=([^&]+)', query or '')
        return [rest_pipeline(state, p) for p in by_ref(state, ref.group(1) if ref else None)] if ref else []
    p = pipelines.get(int(item_id))
    if not p:
        return fail('404 Not found')
    if more == 'jobs':
        return [rest_job(state, p, j) for j in p['jobs']]
    if more == 'bridges':
        return []
    if more == 'test_report':
        return state.get('tests', {}).get(str(p['id']), {'test_suites': []})
    return rest_pipeline(state, p)


def about(args, line):
    """(whether it's about pipelines, the answer)."""
    graph = 'graphql' in args and ('pipelines(' in line or 'pipeline(id:' in line)
    found = REST.search(line)
    trace = TRACE.search(line)
    if not (graph or found or trace):
        return False, None
    with open(FILE, 'r+', encoding='utf-8') as file:
        fcntl.flock(file, fcntl.LOCK_EX)
        state = json.load(file)
        if state.get('down'):
            fail(state['down'])
        if trace:
            return True, state.get('traces', {}).get(trace.group(1), '')
        if graph:
            return True, graphql(state, line)
        try:
            return True, rest(state, args, *found.groups())
        finally:
            file.seek(0)
            json.dump(state, file)
            file.truncate()
