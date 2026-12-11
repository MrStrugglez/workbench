"""Pipelines on GitLab, through glab: the latest pipelines of many projects in one GraphQL request, each project's
default branch and its last runs (the health strip), one pipeline with its jobs (stage by stage), a job and its log,
the failing tests a pipeline's test report holds for a job, and running, retrying, cancelling and playing them.
Projects are named by their full path everywhere."""

import json
import re
import time
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime
from urllib.parse import quote

import wb_ci_rules
import wb_gitlab

PROJECT = re.compile(r'^[\w.-]*\w[\w.-]*(/[\w.-]*\w[\w.-]*)+$')
LIST_SIZE = 30
GID = re.compile(r'/(\d+)$')
MR_REF = re.compile(r'^refs/merge-requests/(\d+)/')


def project_path(value):
    value = str(value or '')
    if not PROJECT.match(value):
        raise ValueError('Bad project.')
    return value


def number(value):
    value = str(value or '')
    if not value.isdigit():
        raise ValueError('Bad id.')
    return int(value)


def _project(path):
    return f'projects/{quote(path, safe="")}'


# Lists

LIST_FIELDS = ('nodes { id iid status ref sha duration createdAt finishedAt source user { username name } '
               'commit { title } stages { nodes { name status } } }')


def latest(paths, username=None):
    """{path: [pipeline]} for each project: its newest pipelines (only `username`'s when given)."""
    if not paths:
        return {}
    who = f', username: {json.dumps(username)}' if username else ''
    parts = [f'p{index}: project(fullPath: {json.dumps(path)}) {{ pipelines(first: {LIST_SIZE}{who}) {{ {LIST_FIELDS} }} }}'
             for index, path in enumerate(paths)]
    data = wb_gitlab.graphql('query { ' + ' '.join(parts) + ' }')
    return {path: [list_item(node, path) for node in (((data.get(f'p{index}') or {}).get('pipelines') or {}).get('nodes') or [])]
            for index, path in enumerate(paths)}


_roots = {}
ROOT_SECONDS = 600
HEALTH_RUNS = 20
FINISHED = ('success', 'failed')


def default_branches(paths):
    """{path: its default branch}, asked of GitLab together for the ones not known in the last ten minutes."""
    now = time.time()
    wanted = [p for p in paths if p not in _roots or now - _roots[p][0] > ROOT_SECONDS]
    if wanted:
        parts = [f'p{index}: project(fullPath: {json.dumps(path)}) {{ repository {{ rootRef }} }}' for index, path in enumerate(wanted)]
        data = wb_gitlab.graphql('query { ' + ' '.join(parts) + ' }')
        for index, path in enumerate(wanted):
            root = (((data.get(f'p{index}') or {}).get('repository') or {}).get('rootRef'))
            if root:
                _roots[path] = (now, root)
    return {path: _roots[path][1] for path in paths if path in _roots}


def health(paths):
    """Each project's default branch, its last runs there (newest first) and, when it's red, the run that turned it."""
    roots = default_branches(paths)
    if not roots:
        return []
    order = list(roots.items())
    parts = [f'p{index}: project(fullPath: {json.dumps(path)}) {{ pipelines(first: {HEALTH_RUNS}, ref: {json.dumps(ref)}) {{ {LIST_FIELDS} }} }}'
             for index, (path, ref) in enumerate(order)]
    data = wb_gitlab.graphql('query { ' + ' '.join(parts) + ' }')
    found = []
    for index, (path, ref) in enumerate(order):
        runs = [list_item(node, path) for node in (((data.get(f'p{index}') or {}).get('pipelines') or {}).get('nodes') or [])]
        found.append({'project': path, 'branch': ref, 'runs': runs, 'redSince': red_since(runs)})
    return found


def red_since(runs):
    """The first failed run of the failing streak the branch is in now (running and cancelled runs don't count)."""
    finished = [run for run in runs if run['status'] in FINISHED]
    if not finished or finished[0]['status'] != 'failed':
        return None
    first = finished[0]
    for run in finished:
        if run['status'] != 'failed':
            break
        first = run
    return {key: first.get(key) for key in ('id', 'at', 'user', 'sha', 'title')}


def for_ref(path, ref, count=10):
    """The newest pipelines run on a branch (and on its MR, whose pipelines run on refs/merge-requests/…)."""
    found = wb_gitlab.api(f'{_project(path)}/pipelines?ref={quote(ref, safe="")}&per_page={count}')
    return [rest_item(item, path) for item in found or []]


BRANCH_RUNS = 12


def rows(path, ref, mr=None):
    """The newest pipelines of a branch and of its merge request, as rows (stages, title, person, duration), newest first."""
    mine = f'mergeRequest(iid: {json.dumps(str(mr))}) {{ pipelines(first: {BRANCH_RUNS}) {{ {LIST_FIELDS} }} }}' if mr else ''
    query = (f'query {{ project(fullPath: {json.dumps(path)}) {{ pipelines(ref: {json.dumps(ref)}, first: {BRANCH_RUNS}) {{ {LIST_FIELDS} }} '
             f'{mine} }} }}')
    project = wb_gitlab.graphql(query).get('project') or {}
    nodes = ((project.get('pipelines') or {}).get('nodes') or []) + ((((project.get('mergeRequest') or {}).get('pipelines')) or {}).get('nodes') or [])
    found = {}
    for node in nodes:
        item = list_item(node, path)
        found[item['id']] = {**item, 'webUrl': f"https://{wb_gitlab.host()}/{path}/-/pipelines/{item['id']}"}
    return sorted(found.values(), key=lambda item: item['id'], reverse=True)[:BRANCH_RUNS]


def has_any(path):
    """Whether the project has had a pipeline at all (a project without CI has none)."""
    query = f'query {{ project(fullPath: {json.dumps(path)}) {{ pipelines(first: 1) {{ nodes {{ id }} }} }} }}'
    return bool((((wb_gitlab.graphql(query).get('project') or {}).get('pipelines')) or {}).get('nodes'))


def passed_on(path, ref, count=5):
    """The last passed pipelines on a branch, for how long one usually takes."""
    query = f'query {{ project(fullPath: {json.dumps(path)}) {{ pipelines(ref: {json.dumps(ref)}, status: SUCCESS, first: {count}) {{ {LIST_FIELDS} }} }} }}'
    project = wb_gitlab.graphql(query).get('project') or {}
    return [list_item(node, path) for node in ((project.get('pipelines') or {}).get('nodes') or [])]


DEPLOYMENT_PAGES = 20


def deploying(path, pipeline_id, made_at=None):
    """({name of a job GitLab gives an environment: the environment}, names of its manual jobs). A job deploys if it's either
    (rule 4); GitLab makes a deployment for each such job when the pipeline is made, so the deployments looked through are
    those changed since then (an older pipeline's aren't among the project's newest). Raises GitLabError when either
    can't be told: then it isn't known, and the page asks."""
    since = time.strftime('%Y-%m-%dT%H:%M:%SZ', time.gmtime(_epoch(made_at) - 60)) if made_at else None
    found = wb_gitlab.api_pages(f'{_project(path)}/deployments?order_by=updated_at&sort=asc'
                                + (f'&updated_after={quote(since)}' if since else ''), DEPLOYMENT_PAGES)
    if len(found) >= DEPLOYMENT_PAGES * 100:
        raise wb_gitlab.GitLabError("Too many deployments to tell which of this pipeline's jobs deploy.")
    environments = {(item.get('deployable') or {}).get('name'): (item.get('environment') or {}).get('name') for item in found
                    if ((item.get('deployable') or {}).get('pipeline') or {}).get('id') == pipeline_id}
    gid = json.dumps(f'gid://gitlab/Ci::Pipeline/{pipeline_id}')
    query = f'query {{ project(fullPath: {json.dumps(path)}) {{ pipeline(id: {gid}) {{ jobs(first: 100) {{ nodes {{ name manualJob }} }} }} }} }}'
    pipeline = (wb_gitlab.graphql(query).get('project') or {}).get('pipeline')
    if not pipeline or not isinstance(pipeline.get('jobs'), dict):
        raise wb_gitlab.GitLabError("GitLab didn't say which of this pipeline's jobs are manual.")
    environments.pop(None, None)
    return environments, {node['name'] for node in pipeline['jobs'].get('nodes') or [] if node.get('manualJob')}


def _epoch(at):
    return datetime.fromisoformat(at.replace('Z', '+00:00')).timestamp()


def list_item(node, path):
    stages = ((node.get('stages') or {}).get('nodes') or [])
    return {'project': path, 'id': int(GID.search(node['id']).group(1)), 'iid': int(node['iid']),
            'status': (node.get('status') or '').lower(), 'ref': node.get('ref'), 'tag': bool(node.get('tag')), 'mr': mr_of(node.get('ref')),
            'sha': (node.get('sha') or '')[:8], 'duration': node.get('duration'), 'at': node.get('createdAt'),
            'finishedAt': node.get('finishedAt'), 'source': node.get('source'),
            'user': (node.get('user') or {}).get('name'), 'username': (node.get('user') or {}).get('username'),
            'title': (node.get('commit') or {}).get('title') or '',
            'stages': [{'name': s['name'], 'status': (s.get('status') or '').lower()} for s in stages]}


def rest_item(item, path):
    return {'project': path, 'id': item['id'], 'iid': item.get('iid'), 'status': item.get('status'), 'ref': item.get('ref'),
            'tag': bool(item.get('tag')), 'mr': mr_of(item.get('ref')), 'sha': (item.get('sha') or '')[:8], 'at': item.get('created_at'),
            'webUrl': item.get('web_url'), 'source': item.get('source')}


def mr_of(ref):
    found = MR_REF.match(ref or '')
    return int(found.group(1)) if found else None


# One pipeline

def status_of(path, pipeline_id):
    item = wb_gitlab.api(f'{_project(path)}/pipelines/{pipeline_id}')
    return {**rest_item(item, path), 'status': item.get('status')}


def pipeline(path, pipeline_id):
    """A pipeline with its jobs grouped into stages, in the order they run, and the pipelines it triggered (its three
    requests side by side)."""
    base = f'{_project(path)}/pipelines/{pipeline_id}'
    with ThreadPoolExecutor(3) as pool:
        item = pool.submit(wb_gitlab.api, base)
        jobs = pool.submit(wb_gitlab.api_pages, f'{base}/jobs?include_retried=true', max_pages=5)
        bridges = pool.submit(wb_gitlab.api_pages, f'{base}/bridges', max_pages=2)
        item, jobs, bridges = item.result(), jobs.result(), bridges.result()
    summary = {**rest_item(item, path), 'duration': item.get('duration'), 'queued': item.get('queued_duration'),
               'startedAt': item.get('started_at'), 'finishedAt': item.get('finished_at'),
               'user': (item.get('user') or {}).get('name'), 'username': (item.get('user') or {}).get('username'),
               'yamlErrors': item.get('yaml_errors'), 'title': next((j['commit'].get('title') for j in jobs if j.get('commit')), '')}
    return {'pipeline': summary, 'stages': stages(jobs + bridges)}


def stages(jobs):
    """Jobs by stage, each job's latest try only; stages ordered by their first job, retried ones included (GitLab numbers
    jobs in the order of their stages, and gives a retried job a new, higher number: by its latest try a stage would move)."""
    first, latest = {}, {}
    for job in sorted(jobs, key=lambda j: j['id']):
        stage = job.get('stage') or 'test'
        first.setdefault(stage, job['id'])
        latest[(stage, job['name'])] = job
    by_stage = {stage: [] for stage in sorted(first, key=first.get)}
    for (stage, _), job in latest.items():
        by_stage[stage].append(job_item(job))
    return [{'name': name, 'status': stage_status(found), 'jobs': sorted(found, key=lambda j: j['name'])}
            for name, found in by_stage.items()]


STATUS_ORDER = wb_ci_rules.STATUS_ORDER
stage_status = wb_ci_rules.stage_state


def job_item(job):
    downstream = job.get('downstream_pipeline') or None
    return {'id': job['id'], 'name': job['name'], 'stage': job.get('stage'), 'status': job.get('status'),
            'duration': job.get('duration'), 'queued': job.get('queued_duration'), 'startedAt': job.get('started_at'),
            'finishedAt': job.get('finished_at'), 'allowFailure': bool(job.get('allow_failure')),
            'failureReason': job.get('failure_reason'), 'webUrl': job.get('web_url'),
            'runner': (job.get('runner') or {}).get('description'), 'bridge': 'downstream_pipeline' in job,
            'downstream': {'id': downstream['id'], 'status': downstream.get('status'), 'webUrl': downstream.get('web_url'),
                           'project': (downstream.get('web_url') or '').split('/-/')[0].split('/', 3)[-1]} if downstream else None,
            'artifacts': [{'type': a.get('file_type'), 'name': a.get('filename'), 'size': a.get('size')}
                          for a in job.get('artifacts') or [] if a.get('file_type') == 'archive'] if job.get('artifacts_file') else []}


# One job

def job(path, job_id):
    item = wb_gitlab.api(f'{_project(path)}/jobs/{job_id}')
    return {**job_item(item), 'ref': item.get('ref'), 'pipelineId': (item.get('pipeline') or {}).get('id'),
            'sha': (item.get('commit') or {}).get('short_id'), 'project': path}


def trace(path, job_id):
    """The raw log, carriage returns kept: progress bars redraw their line with them, and section marks end with one."""
    raw = wb_gitlab.glab_bytes('api', '--hostname', wb_gitlab.host(), f'{_project(path)}/jobs/{job_id}/trace')
    return raw.decode('utf-8', 'replace')


def artifacts_url(path, job_id):
    return f'https://{wb_gitlab.host()}/{path}/-/jobs/{job_id}/artifacts/download'


def failed_tests(path, pipeline_id, job_name):
    """The failing tests the pipeline's test report holds for a job (a parallel job's suite is named without its 1/3)."""
    report = wb_gitlab.api(f'{_project(path)}/pipelines/{pipeline_id}/test_report')
    return tests_for(report, job_name)


def failing_tests(path, detail):
    """{job name: its failing tests' names} for the pipeline's failed jobs, from one test report ({} when none)."""
    failed = [j['name'] for s in detail['stages'] for j in s['jobs'] if j['status'] == 'failed' and not j['bridge']]
    if not failed:
        return {}
    try:
        report = wb_gitlab.api(f"{_project(path)}/pipelines/{detail['pipeline']['id']}/test_report")
    except wb_gitlab.GitLabError:
        return {}
    found = {name: [t['name'] for t in tests_for(report, name)] for name in failed}
    return {name: names for name, names in found.items() if names}


def tests_for(report, job_name):
    base = re.sub(r' \d+/\d+$', '', job_name)
    found = []
    for suite in (report or {}).get('test_suites') or []:
        if suite.get('name') not in (job_name, base):
            continue
        for case in suite.get('test_cases') or []:
            if case.get('status') in ('failed', 'error'):
                found.append({'name': case.get('name') or '', 'classname': case.get('classname') or '',
                              'file': case.get('file'), 'message': (case.get('system_output') or '')[:4000],
                              'trace': (case.get('stack_trace') or '')[:4000]})
    return found


# Actions, each only from a button you press

JOB_ACTIONS = ('retry', 'cancel', 'play')
PIPELINE_ACTIONS = ('retry', 'cancel')
VARIABLE_KEY = re.compile(r'^[A-Za-z_][A-Za-z0-9_]{0,254}$')


def variables(values):
    """[{key, value}] with the rows left empty dropped; a key GitLab wouldn't take is refused."""
    found = []
    for row in values or []:
        key, value = str(row.get('key') or '').strip(), str(row.get('value') or '')
        if not key and not value:
            continue
        if not VARIABLE_KEY.match(key):
            raise ValueError(f'"{key}" is not a variable name: letters, digits and _ only, not starting with a digit.')
        found.append({'key': key, 'value': value})
    return found


def run(path, ref, values):
    """Starts a pipeline on a branch or tag, with variables; answers it."""
    if not ref or len(ref) > 255 or ref.startswith('-'):
        raise ValueError('Bad branch.')
    payload = {'ref': ref, 'variables': [{**v, 'variable_type': 'env_var'} for v in variables(values)]}
    return rest_item(wb_gitlab.api_json(f'{_project(path)}/pipeline', payload), path)


def act(path, kind, item_id, action, values=None):
    if kind == 'job' and action == 'play' and values:
        return wb_gitlab.api_json(f'{_project(path)}/jobs/{item_id}/play', {'job_variables_attributes': variables(values)})
    if kind == 'job' and action in JOB_ACTIONS:
        return wb_gitlab.api(f'{_project(path)}/jobs/{item_id}/{action}', method='POST')
    if kind == 'pipeline' and action in PIPELINE_ACTIONS:
        return wb_gitlab.api(f'{_project(path)}/pipelines/{item_id}/{action}', method='POST')
    raise ValueError('Bad action.')
