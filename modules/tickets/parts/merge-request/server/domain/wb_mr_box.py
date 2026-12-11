"""The merge box of a merge request: its heading, its lines and whether it can be merged from here (docs/ticket-revamp/specs/merge-request.md,
rules 1 to 5). What blocks it, and how many things that is, comes from GitLab through wb_merge_checks and is only put into words here.

`mr` is the merge request as wb_ticket_mr.MrDesk.look gives it, with: approvals {required, given} or None (GitLab doesn't count them),
failedAt (the stage its pipeline failed at, if known) and canMerge. `work` is what isn't in it: {files, commits}."""

WORDS = {'draft_status': 'It’s still a draft', 'blocked_status': 'Another merge request has to be merged first', 'jira_association_missing': 'It names no Jira issue',
         'external_status_checks': 'An outside check hasn’t passed', 'status_checks_must_pass': 'An outside check hasn’t passed', 'locked_paths': 'It changes files somebody locked',
         'locked_lfs_files': 'It changes files somebody locked', 'security_policy_violations': 'It goes against a security policy',
         'security_policies_violations': 'It goes against a security policy', 'merge_time': 'It can’t be merged before its time',
         'title_regex': 'Its title isn’t as the project wants it', 'title_not_matching': 'Its title isn’t as the project wants it', 'commits_status': 'GitLab can’t read its commits'}
OWN_LINES = {'conflict', 'ci_must_pass', 'requested_changes', 'not_approved', 'discussions_not_resolved', 'need_rebase'}
RUNNING = {'running', 'pending', 'created', 'preparing', 'waiting_for_resource', 'waiting_for_callback', 'scheduled'}
STOPPED = {'failed': 'Pipeline failed', 'canceled': 'Pipeline cancelled', 'canceling': 'Pipeline cancelled'}
NOT_NEEDED = 'not needed to merge'


def plural(count, word):
    return f"{count} {word}{'' if count == 1 else 's'}"


def listed(names):
    return ''.join(names) if len(names) < 2 else f"{', '.join(names[:-1])} and {names[-1]}"


def shorts(people):
    return listed([person['short'] for person in people])


def box(mr, work):
    """{heading {kind, text}, count (None: not known), lines [{id, tone, text, note, needed}], merge}"""
    heading = heading_of(mr, work)
    is_shut = heading['kind'] in ('merged', 'closed', 'empty')
    return {'heading': heading, 'count': mr['stops']['count'] if mr['state'] == 'opened' else None, 'lines': [] if is_shut else lines_of(mr), 'merge': None if is_shut else merge_of(mr, heading['kind'])}


def heading_of(mr, work):
    stops, reviews = mr['stops'], mr['reviews']
    waiting = [person for person in reviews if not person['done']]
    if mr['state'] in ('merged', 'closed'):
        return said(mr['state'], f"Merged into {mr['targetBranch']}" if mr['state'] == 'merged' else 'Closed without merging')
    if mr['commits'] == 0:
        return said('empty', 'Nothing to merge yet')
    if not reviews:
        return said('ask', 'Ready for a review?')
    if stops['checking']:
        return said('checking', 'GitLab is still checking')
    only_approvals = stops['blocking'] == ['not_approved'] and bool(waiting)
    if stops['count'] and not only_approvals:
        return said('blocked', f"Merge blocked: {plural(stops['count'], 'thing')} to clear")
    if only_approvals or (waiting and all(not person['done'] and not person['changes'] for person in reviews)):
        return said('waiting', f'Waiting for {shorts(waiting)}')
    if stops['waits'] or (mr['autoMerge'] and mr['pipeline'] in RUNNING):
        return said('pipeline', 'Only the pipeline is left')
    return said('left', 'Ready, but some work isn’t in it') if work['files'] or work['commits'] else said('ready', 'Ready to merge')


def said(kind, text):
    return {'kind': kind, 'text': text}


# Its lines, in the order of rule 3; the last one says what's fine

def lines_of(mr):
    blocking = mr['stops']['blocking']
    others = [line(name, 'bad' if name != 'draft_status' else 'warn', WORDS.get(name, plain(name)), needed=True) for name in blocking if name not in OWN_LINES]
    rebase = [line('need_rebase', 'warn', f"GitLab wants {mr['targetBranch']} merged in first", needed=True)] if 'need_rebase' in blocking else []
    drafts = [each for each in others if each['id'] == 'draft_status']
    return [*conflict(mr), *pipeline(mr), *approvals(mr), *threads(mr), *drafts, *rebase, *(each for each in others if each not in drafts), *fine(mr)]


def line(name, tone, text, note='', needed=False):
    return {'id': name, 'tone': tone, 'text': text, 'note': note, 'needed': needed}


def plain(name):
    return name.replace('_', ' ').capitalize()


def conflict(mr):
    return [line('conflict', 'bad', f"Conflicts with {mr['targetBranch']}", needed=True)] if 'conflict' in mr['stops']['blocking'] else []


def pipeline(mr):
    status, needed = mr['pipeline'], 'ci_must_pass' in mr['stops']['blocking']
    if status in STOPPED:
        at = f" at {mr['failedAt']}" if mr.get('failedAt') and status == 'failed' else ''
        return [line('pipeline', 'bad' if needed else 'warn', STOPPED[status] + at, '' if needed else NOT_NEEDED, needed)]
    if needed:
        return [line('pipeline', 'bad', 'No pipeline has passed yet', needed=True)]
    if status in RUNNING:
        return [line('pipeline', 'run', 'Pipeline running', '' if mr['stops']['waits'] else NOT_NEEDED)]
    return [line('pipeline', 'ok', 'Pipeline passed')] if status == 'success' else []


def approvals(mr):
    reviews, counted, blocking = mr['reviews'], mr['approvals'], mr['stops']['blocking']
    approved, changes = [p for p in reviews if p['approved']], [p for p in reviews if p['changes']]
    waiting = [p for p in reviews if not p['done'] and not p['changes']]
    looked = [p for p in reviews if p['done'] and not p['approved']]
    if not reviews and not (counted and counted['required']) and 'not_approved' not in blocking:
        return []
    needed = 'not_approved' in blocking or 'requested_changes' in blocking
    number = f"{min(counted['given'], counted['required'])} of {plural(counted['required'], 'approval')}" if counted and counted['required'] else ''
    if not number and 'not_approved' in blocking:
        number = 'An approval is missing'
    asked = f'{shorts(changes)} requested changes' if changes else 'Changes are requested' if 'requested_changes' in blocking else ''
    parts = [f'{shorts(approved)} approved' if approved else '', f"{shorts(looked)} reviewed it" if looked else '', f'waiting for {shorts(waiting)}' if waiting else '']
    said_so = ', '.join(part for part in parts if part)
    title, *rest = [part for part in (asked, number, said_so) if part] or ['Nobody is asked to review it']
    is_missing = bool(counted and counted['given'] < counted['required'])
    tone = 'warn' if changes or asked else 'muted' if needed or waiting or is_missing else 'ok'
    note = ', '.join(sentence(part) if not n else part for n, part in enumerate(rest))
    if (changes or is_missing) and not needed:
        note = f'{note}, {NOT_NEEDED}' if note else NOT_NEEDED
    return [line('approvals', tone, sentence(title), note, needed)]


def sentence(text):
    return text[:1].upper() + text[1:]


def open_threads(mr):
    return sum(thread['resolvable'] and not thread['resolved'] for thread in mr['threads'])


def threads(mr):
    count, needed = open_threads(mr), 'discussions_not_resolved' in mr['stops']['blocking']
    if not count and not needed:
        return []
    return [line('threads', 'warn', plural(count, 'open thread') if count else 'A thread is open', '' if needed else NOT_NEEDED, needed)]


def fine(mr):
    if 'conflict' in mr['stops']['blocking'] or mr['stops']['checking']:
        return []
    settled = any(thread['resolvable'] for thread in mr['threads']) and not open_threads(mr)
    return [line('fine', 'ok', f"No conflicts with {mr['targetBranch']}{', and every thread is resolved' if settled else ''}")]


# Merging

def merge_of(mr, kind):
    """{now, auto (when its pipeline passes), outlined, caution (what the question adds), set (it merges by itself), why (you may not)}, None while
    GitLab wouldn't merge it."""
    stops, running = mr['stops'], mr['pipeline'] in RUNNING
    if mr['autoMerge']:
        return {'now': False, 'auto': False, 'outlined': True, 'caution': '', 'set': True, 'why': None}
    if stops['checking'] or stops['count']:
        return None
    changes = [person for person in mr['reviews'] if person['changes']]
    why = None if mr['canMerge'] else f"You can’t merge into {mr['targetBranch']}. Ask a maintainer."
    return {'now': not stops['waits'], 'auto': stops['waits'] or running, 'outlined': kind not in ('ready', 'pipeline') or bool(changes), 'caution': caution(mr['reviews'], changes, kind),
            'set': False, 'why': why}


def caution(reviews, changes, kind):
    if not reviews:
        return 'Nobody has reviewed it.'
    if changes:
        return f'{shorts(changes)} requested changes.'
    waiting = [person for person in reviews if not person['done']]
    return f"{shorts(waiting)} {'hasn’t' if len(waiting) == 1 else 'haven’t'} reviewed it." if kind == 'waiting' else ''
