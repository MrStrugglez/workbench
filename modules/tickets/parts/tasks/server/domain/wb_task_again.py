"""Running again from a step (docs/ticket-revamp/specs/tasks.md, rules 29 and 30), and the steps of a new run: those before the step are kept,
ticked with their old line and output, and the rest run with today's commands.

A run's step: { label, said, state, took, code, line, error, saved }; state wait | run | done | bad | stopped | skip | kept."""


def failed_at(run):
    return next((n for n, step in enumerate(run.get('steps') or []) if step['state'] == 'bad'), None)


def again_from(run, now, folder, cleaned):
    """{ from: the step to start at (0 based) or None, why } for a failed run. now: today's steps [{ label, said }]; folder: where the branch is
    now; cleaned: when a flutter clean last ended in that folder, outside this run (ms, or None)."""
    at = failed_at(run)
    steps = run.get('steps') or []
    if run.get('state') != 'failed' or at is None or len(steps) < 2:
        return {'from': None, 'why': None}
    if at == 0:
        return {'from': None, 'why': None}
    if folder != run.get('folder'):
        return {'from': None, 'why': 'The branch is in another folder than this run was'}
    if [step['label'] for step in now] != [step['label'] for step in steps]:
        return {'from': None, 'why': "The task's steps are others now"}
    changed = next((step['label'] for step, today in zip(steps[:at], now) if step.get('said') != today['said']), None)
    if changed:
        return {'from': None, 'why': f'The command of {changed} changed'}
    if cleaned and cleaned > (run.get('started') or 0):
        return {'from': None, 'why': 'A flutter clean ran in this folder since'}
    return {'from': at, 'why': None}


def fresh_steps(now, kept_from=None, old=None):
    """The steps of a new run: today's, those before kept_from copied from the old run as kept (their time isn't counted)."""
    steps = []
    for n, step in enumerate(now):
        if kept_from is not None and n < kept_from:
            before = old['steps'][n]
            steps.append({**before, 'state': 'kept', 'from': old['id'], 'took': None})
        else:
            steps.append({'label': step['label'], 'said': step['said'], 'state': 'wait', 'took': None, 'code': None, 'line': None, 'error': None})
    return steps


def stopped(steps, at):
    """Rule 31: the step that ran is Stopped, later ones Didn't run."""
    return [dict(step, state='stopped') if n == at else dict(step, state='skip') if n > at and step['state'] == 'wait' else step
            for n, step in enumerate(steps)]


def failed(steps, at):
    """Rule 32: a step that ends with anything but 0 fails the run; later steps don't run."""
    return [dict(step, state='skip') if n > at and step['state'] == 'wait' else step for n, step in enumerate(steps)]
