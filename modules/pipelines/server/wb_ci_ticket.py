"""What a ticket's Pipelines screen, its merge request box and its tab share (specs/pipelines.md): the branch's and its merge request's
pipelines as rows, the newest one in full with which jobs deploy, how far it is and how long it has left, and why it failed; why an earlier
one failed, asked for one at a time and kept."""

import threading
import time
from datetime import datetime, timezone

import wb_ci_error
import wb_ci_gitlab as ci
import wb_ci_log
import wb_ci_rules as rules
from wb_gitlab import GitLabError

BASE_SECONDS = 600
SHOWN_WHY = 3


def seconds_since(at, now=None):
    if not at:
        return None
    then = datetime.fromisoformat(at.replace('Z', '+00:00'))
    return max(0, (now or time.time()) - then.timestamp())


class TicketPipelines:
    """Handed the module's Pipelines (its kept answers and logs)."""

    def __init__(self, pipelines):
        self.pipelines = pipelines
        self.lock = threading.Lock()
        self.base_runs = {}
        self.deploys = {}
        self.whys = {}

    def branch(self, path, ref, mr, target, picked):
        """{runs, newest, any, shown}: rows newest first, the newest's id by rule 1, whether the project has any pipeline, and the
        newest (or the picked one) in full with `facts`."""
        runs = ci.rows(path, ref, mr)
        newest = rules.newest(runs)
        wanted = picked or (newest['id'] if newest else None)
        for run in runs:
            run['who'] = rules.who_did(run.get('source'))
        shown = self.full(path, wanted, runs, target) if wanted else None
        return {'runs': runs, 'newest': newest['id'] if newest else None, 'any': bool(runs) or ci.has_any(path), 'shown': shown}

    def full(self, path, pipeline_id, runs, target):
        detail = self.pipelines.detail(path, pipeline_id)
        environments, manual = self.deploying(path, pipeline_id, detail['pipeline'].get('at'))
        for stage in detail['stages']:
            for job in stage['jobs']:
                job['deploys'] = rules.deploys(job, environments, manual)
                job['environment'] = (environments or {}).get(job['name'])
                job['deploysUnknown'] = environments is None
        pipeline = detail['pipeline']
        pipeline['who'] = rules.who_did(pipeline.get('source'))
        facts = {'progress': rules.progress(detail['stages']), 'left': None, 'failed': self.failed_jobs(path, detail)}
        if rules.is_running(pipeline['status']):
            expected = rules.typical(runs, self.base_passed(path, target, runs))
            facts['left'] = rules.time_left(expected, seconds_since(pipeline.get('startedAt') or pipeline.get('at')))
        detail['facts'] = facts
        return detail

    def deploying(self, path, pipeline_id, made_at=None):
        """Which jobs deploy doesn't change once the pipeline is made: asked once per pipeline. When GitLab can't say,
        (None, None): not known, so every job asks first (rule 4), and it's asked again next time."""
        key = (path, pipeline_id)
        with self.lock:
            if key in self.deploys:
                return self.deploys[key]
        try:
            found = ci.deploying(path, pipeline_id, made_at)
        except GitLabError:
            return None, None
        with self.lock:
            self.deploys[key] = found
        return found

    def base_passed(self, path, target, runs):
        """The base's last passed pipelines (the project's default branch when none is named), only needed when the branch has fewer
        than two; kept ten minutes."""
        if sum(1 for run in runs if run['status'] == 'success') >= 2:
            return []
        try:
            target = target or ci.default_branches([path]).get(path)
        except GitLabError:
            target = None
        if not target:
            return []
        key = (path, target)
        with self.lock:
            known = self.base_runs.get(key)
        if known and time.time() - known[0] < BASE_SECONDS:
            return known[1]
        try:
            found = ci.passed_on(path, target)
        except GitLabError:
            found = []
        with self.lock:
            self.base_runs[key] = (time.time(), found)
        return found

    def failed_jobs(self, path, detail):
        """The jobs that fail the pipeline, each with why in one line (the first few)."""
        failed = rules.first_failed(detail['stages'])
        return [{'id': job['id'], 'name': job['name'], 'stage': job['stage'], 'duration': job.get('duration'),
                 'why': self.why_job(path, job, (detail.get('tests') or {}).get(job['name']) or []) if index < SHOWN_WHY else None}
                for index, job in enumerate(failed)]

    def why_job(self, path, job, tests):
        error = None
        if not tests:
            try:
                found = wb_ci_error.error_line(wb_ci_log.sectioned_lines(self.pipelines.logs.text(path, job['id'], True)))
                error = found[1] if found else None
            except GitLabError:
                error = None
        return rules.why_failed(job, tests, error)

    def about_job(self, path, job, tests):
        """For a job's log panel: whether it deploys (and where), and why it failed."""
        environments, manual = self.deploying(path, job['pipelineId']) if job.get('pipelineId') else (None, None)
        job['environment'] = (environments or {}).get(job['name'])
        why = self.why_job(path, job, [test['name'] for test in tests]) if job['status'] == 'failed' else None
        job['deploysUnknown'] = environments is None
        return {'deploys': rules.deploys(job, environments, manual), 'why': why}

    def why(self, path, pipeline_id):
        """Why an earlier pipeline failed, in one line: a finished one doesn't change, so it's asked for once."""
        key = (path, pipeline_id)
        with self.lock:
            if key in self.whys:
                return self.whys[key]
        detail = self.pipelines.detail(path, pipeline_id)
        failed = self.failed_jobs(path, detail)[:1]
        found = {'why': failed[0]['why'] if failed else None, 'job': failed[0]['name'] if failed else None}
        if detail['pipeline']['status'] in ('failed', 'success', 'canceled', 'skipped'):
            with self.lock:
                self.whys[key] = found
        return found

    def forget(self, path):
        with self.lock:
            self.whys = {key: value for key, value in self.whys.items() if key[0] != path}
