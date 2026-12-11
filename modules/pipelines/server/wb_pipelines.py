"""The Pipelines module's routes: the pipelines of your projects (or only yours) and each one's default-branch
health, one pipeline, a branch's latest ones for its ticket's Pipeline tab, a job with its failing tests, its log bit by
bit, running a pipeline, retry / cancel / play, watching pipelines (a push from Workbench watches the one it starts),
how many of your MRs' pipelines failed (the rail badge), and Ask Claude: a failed job told to its ticket's chat, or
handed back for a general chat when no ticket of yours has that branch."""

import copy
import os
import threading
import time
from collections import OrderedDict
from concurrent.futures import ThreadPoolExecutor

import wb_ci_ask
import wb_ci_gitlab as ci
import wb_ci_log
import wb_ci_ticket
import wb_ci_watch
import wb_gitlab
from wb_ci_gitlab import number, project_path
from wb_gitlab import GitLabError
from wb_shared import Conflict

DONE = ('success', 'failed', 'canceled', 'skipped')
KEPT = 60
FINAL_FOR_SECONDS = 60


class Kept:
    """The newest KEPT answers about things that are over (a finished pipeline, a finished job): they can't change, so
    looking at one again doesn't ask GitLab again. forget() drops one that's run again. `longest`: seconds an answer is
    used for (a finished pipeline can still be retried from GitLab, rule 5)."""

    def __init__(self, longest=None):
        self.items = OrderedDict()
        self.lock = threading.Lock()
        self.longest = longest

    def get(self, key):
        with self.lock:
            found = self.items.get(key)
            if found is None or (self.longest and time.time() - found[0] > self.longest):
                return None
            self.items.move_to_end(key)
            return copy.deepcopy(found[1])

    def keep(self, key, value):
        with self.lock:
            self.items[key] = (time.time(), copy.deepcopy(value))
            self.items.move_to_end(key)
            while len(self.items) > KEPT:
                self.items.popitem(last=False)

    def forget(self, test):
        with self.lock:
            for key in [k for k in self.items if test(k)]:
                del self.items[key]


class Pipelines:
    def __init__(self, app):
        self.app = app
        self.logs = wb_ci_log.Logs(ci.trace)
        self.pipelines, self.jobs = Kept(FINAL_FOR_SECONDS), Kept()
        self.ticket = wb_ci_ticket.TicketPipelines(self)
        self.watches = wb_ci_watch.Watches(os.path.join(app.data, 'modules', 'pipelines'), newest_on, ci.status_of)

    def projects(self):
        """Like the Board's: projects with tickets assigned to you and your clones that GitLab still has."""
        return wb_gitlab.projects_for_you(self.app.service('repos').by_project())

    # Reading

    def overview(self, query):
        """One cloned project (the one asked for, else the first): its newest pipelines (or only yours), newest first,
        each with its ticket if it has one, and its default branch's health. One project at a time keeps each GraphQL
        request under GitLab's complexity limit."""
        paths = self.projects()
        if not paths:
            return {'projects': [], 'project': None, 'pipelines': [], 'health': None}
        project = query.get('project') if query.get('project') in paths else paths[0]
        who = wb_gitlab.username() if query.get('who') == 'mine' else None
        with ThreadPoolExecutor(2) as pool:
            listed = pool.submit(ci.latest, [project], who)
            health = pool.submit(ci.health, [project])
            found, health = listed.result()[project], health.result()
        tickets = loaded_tickets()
        pipelines = [dict(p, ticket=ticket_of(tickets, project, p['ref'])) for p in found]
        return {'projects': paths, 'project': project, 'pipelines': pipelines, 'health': health[0] if health else None,
                'me': my_username()}

    def listed(self, query):
        return {'projects': self.projects()}

    def detail(self, path, pipeline_id):
        """A pipeline in full with its failing tests; a finished one from what's kept."""
        found = self.pipelines.get((path, pipeline_id))
        if found is None:
            found = ci.pipeline(path, pipeline_id)
            found['tests'] = ci.failing_tests(path, found)
            if found['pipeline']['status'] in DONE:
                self.pipelines.keep((path, pipeline_id), found)
        found['watched'] = any(w['project'] == path and w['id'] == pipeline_id for w in self.watches.listed())
        return found

    def one(self, query):
        path = project_path(query.get('project'))
        found = self.detail(path, number(query.get('id')))
        found['ticket'] = ticket_of(loaded_tickets(), path, found['pipeline']['ref'])
        return found

    def branch(self, query):
        """A branch's pipelines and its merge request's, newest first, and the newest one in full (wb_ci_ticket)."""
        path, ref = project_path(query.get('project')), query.get('ref') or ''
        if not ref:
            raise ValueError('Bad branch.')
        mr = number(query['mr']) if query.get('mr') else None
        picked = number(query['id']) if query.get('id') else None
        return {**self.ticket.branch(path, ref, mr, (query.get('target') or '').strip(), picked), 'me': my_username()}

    def why(self, query):
        """Why an earlier pipeline failed, in one line."""
        return self.ticket.why(project_path(query.get('project')), number(query.get('id')))

    def job(self, query):
        path, job_id = project_path(query.get('project')), number(query.get('id'))
        kept = self.jobs.get((path, job_id))
        if kept is not None:
            return self.with_about(path, kept)
        job = ci.job(path, job_id)
        tests = []
        if job['status'] == 'failed' and job.get('pipelineId'):
            try:
                tests = ci.failed_tests(path, job['pipelineId'], job['name'])
            except GitLabError:
                tests = []
        found = {'job': job, 'tests': tests, 'artifactsUrl': ci.artifacts_url(path, job['id']) if job['artifacts'] else None}
        if job['status'] in DONE:
            self.jobs.keep((path, job_id), found)
        return self.with_about(path, found)

    def with_about(self, path, found):
        """Whether the job deploys and why it failed are added each time, never kept with the job: whether it deploys may
        not have been known when it was asked."""
        job = dict(found['job'])
        return {**found, 'job': job, **self.ticket.about_job(path, job, found['tests'])}

    def log(self, query):
        path, job_id = project_path(query.get('project')), number(query.get('id'))
        return self.logs.since(path, job_id, int(query.get('from') or 0), query.get('done') == '1')

    def failed(self, query):
        """How many of your open MRs' pipelines failed, and which (the rail badge)."""
        found = [{'project': t['project'], 'ref': mr['sourceBranch'], 'mr': mr['iid'], 'title': t['title']}
                 for t in loaded_tickets() for mr in t['mergeRequests'] if mr['state'] == 'opened' and mr.get('pipeline') == 'failed']
        return {'count': len(found), 'failed': found}

    # Doing

    def act(self, body):
        path, item_id = project_path(body.get('project')), number(body.get('id'))
        ci.act(path, body.get('kind'), item_id, body.get('action'), body.get('variables'))
        # A retry or cancel changes other jobs too (the skipped ones after it start again, under the same ids): nothing
        # of the project's kept is trusted after it.
        self.logs.forget_project(path)
        self.jobs.forget(lambda key: key[0] == path)
        self.pipelines.forget(lambda key: key[0] == path)
        self.ticket.forget(path)
        return {'ok': True}

    def run(self, body):
        """Starts a pipeline and watches it."""
        path = project_path(body.get('project'))
        if path not in self.projects():
            raise Conflict('Only your projects (with tickets of yours or cloned here) can be run from here.')
        started = ci.run(path, (body.get('ref') or '').strip(), body.get('variables'))
        self.watches.add(path, started['ref'], started['id'], title=f"Run on {started['ref']}")
        return started

    def watch(self, body):
        path, pipeline_id = project_path(body.get('project')), number(body.get('id'))
        if body.get('on'):
            self.watches.add(path, body.get('ref') or '', pipeline_id, title=(body.get('title') or '')[:200])
        else:
            self.watches.remove(path, pipeline_id)
        return {'ok': True}

    def watched(self, query):
        return self.watches.check()

    def pushed(self, project, branch, mr_iid=None):
        """A branch went to GitLab from Workbench: watch the pipeline it starts."""
        self.watches.add(project, branch, mr=mr_iid, title=f'Pushed {branch}')

    def ask(self, body):
        """Tells the ticket's chat about the failure, or, with no ticket (or the tickets module off), answers the words
        for the page to start a general chat with."""
        path, job_id = project_path(body.get('project')), number(body.get('id'))
        job = ci.job(path, job_id)
        what = body.get('what') if body.get('what') in ('test', 'error', 'job') else 'job'
        log = '' if what == 'test' else wb_ci_log.excerpt(self.logs.text(path, job_id, job['status'] in DONE),
                                                          body.get('line') if what == 'error' else '')
        text = wb_ci_ask.message(job, path, what, body.get('test'), log, hands_off=bool(body.get('handsOff')))
        chat = self.ticket_chat(path, job.get('ref'), body.get('chatId'))
        if not chat:
            return {'text': text}
        chat.send(text)
        return {'chatId': chat.id, 'key': chat.meta.get('ticket')}

    def ticket_chat(self, path, ref, chat_id):
        tickets = self.app.service('tickets')
        key = ticket_of(loaded_tickets(), path, ref)
        if not tickets or not key:
            return None
        project_id, iid = (int(part) for part in key.split('-'))
        workspace = tickets.require_repo(project_id, iid)
        if not workspace['folder']:
            raise Conflict("This ticket's branch isn't checked out anywhere. Start work on it first, so Claude has a folder to fix it in.")
        return tickets.ticket_chat(tickets.ticket(project_id, iid), workspace, chat_id)


def newest_on(path, ref):
    found = ci.for_ref(path, ref, 1)
    return found[0] if found else None


def my_username():
    try:
        return wb_gitlab.username()
    except GitLabError:
        return None


def loaded_tickets():
    try:
        return wb_gitlab.tickets()
    except GitLabError:
        return []


def ticket_of(tickets, path, ref):
    """The key of your ticket whose branch (or open MR) the pipeline ran on, if any."""
    mr = ci.mr_of(ref)
    for ticket in tickets:
        if ticket['project'] != path:
            continue
        for found in ticket['mergeRequests']:
            if (mr and found['iid'] == mr) or (not mr and found['sourceBranch'] == ref):
                return f"{ticket['projectId']}-{ticket['iid']}"
        if not mr and (ref or '').startswith(f"{ticket['iid']}-"):
            return f"{ticket['projectId']}-{ticket['iid']}"
    return None


_made = []


def the_pipelines(app):
    """The one Pipelines of this server (this file is loaded once per start)."""
    if not _made:
        _made.append(Pipelines(app))
    return _made[0]


def fills(app):
    return {'ticket.pushed': lambda project, branch, mr_iid=None: the_pipelines(app).pushed(project, branch, mr_iid)}


def routes(app):
    pipelines = the_pipelines(app)
    return {
        'GET /api/pipelines': pipelines.overview,
        'GET /api/pipelines/projects': pipelines.listed,
        'POST /api/pipelines/run': pipelines.run,
        'POST /api/pipelines/watch': pipelines.watch,
        'GET /api/pipelines/watched': pipelines.watched,
        'GET /api/pipelines/one': pipelines.one,
        'GET /api/pipelines/branch': pipelines.branch,
        'GET /api/pipelines/job': pipelines.job,
        'GET /api/pipelines/log': pipelines.log,
        'GET /api/pipelines/failed': pipelines.failed,
        'GET /api/pipelines/why': pipelines.why,
        'POST /api/pipelines/act': pipelines.act,
        'POST /api/pipelines/ask': pipelines.ask,
    }
