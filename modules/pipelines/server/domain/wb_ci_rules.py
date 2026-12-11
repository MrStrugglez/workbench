"""The rules of a branch's pipelines (docs/ticket-revamp/specs/pipelines.md): which one is the newest, a stage's state, how far a running one
is and how long it has left, which jobs deploy (and so ask before they're started, retried or cancelled), who started one in words,
and why one failed in one line. Plain values in, plain values out."""

from statistics import median

STATUS_ORDER = ('failed', 'running', 'canceling', 'waiting_for_callback', 'pending', 'preparing', 'waiting_for_resource', 'created', 'manual', 'scheduled',
                'canceled', 'success', 'skipped')
RUNNING = ('created', 'pending', 'preparing', 'waiting_for_resource', 'running', 'scheduled', 'canceling', 'waiting_for_callback')
DONE_STAGES = ('success', 'skipped')
COMPARED = 5
NEARLY_SECONDS = 60
SOURCES = {'push': 'pushed it', 'web': 'started it', 'api': 'started it', 'trigger': 'started it', 'chat': 'started it',
           'merge_request_event': 'merge request', 'schedule': 'schedule'}
# GitLab's reasons in plain words; a plain script failure says nothing the log doesn't.
REASONS = {'stuck_or_timeout_failure': 'It got stuck or ran too long', 'job_execution_timeout': 'It hit its time limit',
           'runner_system_failure': 'The runner failed, not the script', 'unmet_prerequisites': "A job it needs didn't finish",
           'scheduler_failure': "GitLab couldn't schedule it", 'api_failure': 'GitLab had an API failure',
           'missing_dependency_failure': 'Artifacts it needs from an earlier job are gone', 'archived_failure': 'The project is archived',
           'runner_unsupported': "The runner can't run it", 'stale_schedule': 'Its schedule was stale',
           'data_integrity_failure': 'GitLab lost track of it', 'forward_deployment_failure': 'A newer deployment already ran'}


def stage_state(jobs):
    """Rule 2: the first state in STATUS_ORDER that one of its jobs has; a failed job allowed to fail counts as passed."""
    states = {('success' if job.get('allowFailure') else 'failed') if job['status'] == 'failed' else job['status'] for job in jobs}
    return next((state for state in STATUS_ORDER if state in states), 'success')


def newest(runs):
    """Rule 1: the one made last, of the branch's and the merge request's together; of two a push made at once, the merge
    request's. Runs: [{id, at, sha, mr}]; at is ISO time, which sorts as text."""
    if not runs:
        return None
    last = max(runs, key=lambda run: (run.get('at') or '', run['id']))
    twin = [run for run in runs if run.get('mr') and run.get('sha') and run['sha'] == last.get('sha') and run is not last]
    return last if last.get('mr') or not twin else max(twin, key=lambda run: (run.get('at') or '', run['id']))


def is_running(status):
    return status in RUNNING


def progress(stages):
    """'2 of 4 stages done'."""
    done = sum(1 for stage in stages if stage['status'] in DONE_STAGES)
    return {'done': done, 'total': len(stages)}


def typical(branch_runs, base_runs):
    """Rule 3: the median duration of the branch's last five passed pipelines, or its base's when the branch has fewer than two."""
    for runs in (branch_runs, base_runs):
        took = [run['duration'] for run in runs if run.get('status') == 'success' and run.get('duration')][:COMPARED]
        if len(took) >= 2:
            return median(took)
    return None


def time_left(expected, elapsed):
    """Seconds left, 0 for "nearly done" (under a minute, or over its time), None when it can't be known."""
    if expected is None or elapsed is None:
        return None
    left = expected - elapsed
    return 0 if left < NEARLY_SECONDS else int(left)


def deploys(job, environments, manual):
    """Rule 4: GitLab gives it an environment, or it's a manual job, also after it was started. When that isn't known
    (environments None: GitLab couldn't say), it counts as deploying, so it asks."""
    if environments is None:
        return True
    return job['name'] in environments or job['status'] == 'manual' or job['name'] in manual


def asks_first(job, action, environments, manual):
    """Starting, retrying or cancelling a job that deploys asks first; playing one always does."""
    return action == 'play' or deploys(job, environments, manual)


def who_did(source):
    """How a pipeline came about, in words: "pushed it", "started it", "merge request", "schedule"."""
    return SOURCES.get(source or '', 'started it' if source else '')


def reason_words(reason):
    return REASONS.get(reason or '')


def why_failed(job, tests, error):
    """One line on why a failed job failed: its first failing test, else its log's error line, else GitLab's reason in words."""
    if tests:
        return f"{len(tests)} test{'s' if len(tests) != 1 else ''} failed: {tests[0]}" if len(tests) > 1 else f'{tests[0]} failed'
    if error:
        return error
    return reason_words(job.get('failureReason')) or None


def first_failed(stages):
    """The failed jobs that fail the pipeline, in the order they ran."""
    return [job for stage in stages for job in stage['jobs'] if job['status'] == 'failed' and not job.get('allowFailure') and not job.get('bridge')]
