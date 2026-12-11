"""What stops a merge request merging, from what GitLab says, and how many things that is (docs/ticket-revamp/specs/merge-request.md,
rules 1 to 4). The one place that counts them: the merge request's screen and tab, the next step and My tickets all ask here."""

CHECKING = {'checking', 'unchecked', 'preparing', 'approvals_syncing'}
RUNNING = {'running', 'pending', 'created', 'preparing', 'waiting_for_resource', 'waiting_for_callback', 'scheduled'}
PIPELINE = 'ci_must_pass'
ORDER = ('conflict', PIPELINE, 'requested_changes', 'not_approved', 'discussions_not_resolved', 'draft_status', 'need_rebase')
# An older GitLab's one status, where a check is called something else.
SAME = {'broken_status': 'conflict', 'ci_still_running': PIPELINE, 'merge_request_blocked': 'blocked_status'}


def checks_of(nodes):
    """GraphQL's mergeabilityChecks as [{id, status}], None where GitLab has none."""
    return None if nodes is None else [{'id': check['identifier'].lower(), 'status': check['status'].lower()} for check in nodes]


def stops(checks, status, pipeline, open_threads):
    """{checking, blocking, count, waits}: `blocking` is which checks stop it, in the order they're shown; `waits` is whether a pipeline
    that must pass is still running, which isn't a blocker; `count` is None while GitLab is still checking."""
    failed = failed_checks(checks, status)
    waits = PIPELINE in failed and (pipeline in RUNNING or status == 'ci_still_running')
    checking = status in CHECKING or any(check['status'] == 'checking' and check['id'] != PIPELINE for check in checks or [])
    checking = checking or (PIPELINE in failed and not waits and is_checking(checks, PIPELINE))
    blocking = [check for check in failed if check != PIPELINE or not waits]
    count = sum(max(1, open_threads) if check == 'discussions_not_resolved' else 1 for check in blocking)
    if 'requested_changes' in blocking and 'not_approved' in blocking:
        count -= 1
    return {'checking': checking, 'blocking': blocking, 'count': None if checking else count, 'waits': waits}


def is_checking(checks, name):
    return any(check['id'] == name and check['status'] == 'checking' for check in checks or [])


def failed_checks(checks, status):
    if checks:
        wrong = {check['id'] for check in checks if check['status'] in ('failed', 'warning') or (check['id'] == PIPELINE and check['status'] == 'checking')}
    else:
        wrong = {status} if status and status != 'mergeable' and status not in CHECKING else set()
    wrong = {SAME.get(name, name) for name in wrong}
    return [*(name for name in ORDER if name in wrong), *sorted(wrong - set(ORDER))]
