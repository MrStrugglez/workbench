"""What Claude is told when you press Ask Claude on a failed job: which job, branch and pipeline it was, the failing test
or the log around the error you pressed it on (or the log's end), and how to read the rest itself."""

FENCE = '````'


def message(job, project, what, test=None, log='', hands_off=False):
    """`what` is 'test' (one failing test), 'error' (a line of the log) or 'job' (the job as a whole)."""
    where = f"`{job['name']}` (stage {job.get('stage') or '?'}) failed on `{job.get('ref') or '?'}`"
    reason = f", GitLab says: {job['failureReason'].replace('_', ' ')}" if job.get('failureReason') not in (None, 'script_failure') else ''
    lines = [f"The pipeline job {where}{reason}.",
             f"Project {project}, pipeline {job.get('pipelineId')}, job {job['id']}: {job.get('webUrl') or ''}".rstrip(': ')]
    if what == 'test' and test:
        name = ' › '.join(part for part in (test.get('classname'), test.get('name')) if part)
        lines += ['', f'Failing test: {name}' + (f" ({test['file']})" if test.get('file') else '')]
        detail = '\n'.join(part for part in (test.get('message'), test.get('trace')) if part).strip()
        if detail:
            lines += [FENCE, detail[:6000], FENCE]
    elif log:
        lines += ['', 'The log around the error:' if what == 'error' else 'The end of its log:', FENCE, log[-8000:], FENCE]
    lines += ['', f'Read the whole log with `glab ci trace {job["id"]} -R {project}` if you need more. Find out why it '
                  'failed. If the cause is in this branch, fix it; if it looks flaky or like the runner or CI setup, say so '
                  'and why instead of changing code.' + (" Don't commit or push." if hands_off else '')]
    return '\n'.join(lines)
