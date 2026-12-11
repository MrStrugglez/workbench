"""Asking before a run (docs/ticket-revamp/specs/tasks.md, rules 23 to 28): the reasons, as one question whose title is the first of public,
production, hot reload, another task; and whether a "yes" covers them. The server decides and refuses; the page only draws the question.

    reasons = found(steps, public, iid, busy)    public: [(kind, step label)] from wb_tasks_json.reasons
    question(reasons) → { title, lines, yes, reasons: [key] } or None
    missing(reasons, yes) → the reasons the yes didn't cover"""

ORDER = ('public', 'production', 'reload', 'other')


def cleans(step):
    """A step runs `flutter clean` (by its command, never its name)."""
    said = ' '.join(str(step.get('said') or '').split())
    return 'flutter clean' in said


def found(steps, public, iid, busy):
    """Every reason to ask, in ORDER. busy: what else is at work in the folder ([{ kind, what, run?, reloads? }], folder.busy's answer)."""
    reasons = []
    for kind, step in public:
        if kind == 'public':
            reasons.append({'kind': 'public', 'key': f'public {step}', 'title': 'Puts a build where others get it. Run anyway?',
                            'line': f'{step} puts it there.'})
        else:
            reasons.append({'kind': 'production', 'key': f'production {step}', 'title': f"Builds production from #{iid}'s branch. Run anyway?",
                            'line': f'{step} builds production.'})
    clean = next((step for step in steps if cleans(step)), None)
    if clean:
        for running in (each for each in busy if each.get('kind') == 'app' and each.get('reloads')):
            reasons.append({'kind': 'reload', 'key': f"reload {running['reloads']}", 'title': f"Stops hot reload on {running['reloads']}. Run anyway?",
                            'line': f"{clean['label']} deletes the build the app is running from."})
    for task in (each for each in busy if each.get('kind') == 'task'):
        reasons.append({'kind': 'other', 'key': f"other {task.get('run') or task['what']}", 'title': 'Only one task at a time in a folder',
                        'line': f"{task['what']} runs here now. Running this stops it.", 'run': task.get('run'), 'ours': bool(task.get('run'))})
    return sorted(reasons, key=lambda reason: ORDER.index(reason['kind']))


def question(reasons):
    """One question for every reason: the first one's title, the rest's lines under it (rule 25)."""
    if not reasons:
        return None
    first, rest = reasons[0], reasons[1:]
    lines = [first['line']] + [each['title'] if each['kind'] == 'other' else each['title'].replace(' Run anyway?', '.') for each in rest]
    stops = any(each['kind'] == 'other' for each in reasons)
    return {'title': first['title'], 'lines': lines, 'yes': 'Stop it and run' if stops else 'Run anyway', 'reasons': [each['key'] for each in reasons]}


def missing(reasons, yes):
    """Reasons the yes doesn't cover: it holds for those reasons only, so a new one asks again (rule 27)."""
    said = set(yes or [])
    return [each for each in reasons if each['key'] not in said]


def foreign(reasons):
    """Another task here that Tasks can't stop (started elsewhere): it has to be stopped where it was started."""
    return next((each for each in reasons if each['kind'] == 'other' and not each['ours']), None)


def for_claude(reasons):
    """Claude can't say yes (rule 28): why its run is refused, or None."""
    if not reasons:
        return None
    lines = [reasons[0]['title'].replace(' Run anyway?', '.')] + [each['line'] for each in reasons]
    return ' '.join(lines) + ' Only the user can run it: ask them to press Run on the ticket\'s Tasks screen.'
