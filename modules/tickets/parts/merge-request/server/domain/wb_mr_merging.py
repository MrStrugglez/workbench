"""Merging, and setting it to merge by itself: one call to GitLab, never a second by itself (docs/ticket-revamp/specs/merge-request.md, rules 6
and 7). Whatever GitLab answers, what's told is what's true: the merge request is read again wherever the answer doesn't say."""

import re

SHA = re.compile(r'^[0-9a-f]{7,64}$')
CHECKING = {'outcome': 'checking', 'said': ''}
MOVED = 'Someone pushed to this branch since you looked. Nothing was merged.'


def payload(wanted):
    """What's sent, from the page's choices. The commit has to be the one the page showed."""
    if not SHA.match(wanted.get('sha') or ''):
        raise ValueError('The page didn’t say which commit it showed. Nothing was merged.')
    message = (wanted.get('message') or '').strip()
    return {'sha': wanted['sha'], 'squash': bool(wanted.get('squash')), 'should_remove_source_branch': bool(wanted.get('remove')),
            **({'squash_commit_message': message} if wanted.get('squash') and message else {}), **({'auto_merge': True} if wanted.get('auto') else {})}


def merged(send, read, wanted):
    """send(payload) → {mr} or {status (HTTP's, None), said, unreached}. read() → {state, autoMerge}, None when GitLab doesn't answer.
    → {outcome, said}: merged · set (merges by itself) · moved (a newer commit) · refused · forbidden · checking (GitLab didn't say whether it
    merged: the page goes on reading until that's known)."""
    answer = send(payload(wanted))
    if 'mr' in answer:
        return now_is(answer['mr'], wanted) or now_is(read(), wanted) or CHECKING
    if answer['status'] == 409 and 'sha' in answer['said'].lower():
        return {'outcome': 'moved', 'said': MOVED}
    if answer['status'] in (401, 403):
        return now_is(read(), wanted) or {'outcome': 'forbidden', 'said': ''}
    if answer['unreached'] or (answer['status'] or 0) >= 500:
        return now_is(read(), wanted) or CHECKING
    return now_is(read(), wanted) or {'outcome': 'refused', 'said': answer['said']}


def now_is(mr, wanted):
    if mr and mr['state'] == 'merged':
        return {'outcome': 'merged', 'said': ''}
    if mr and wanted.get('auto') and mr['autoMerge']:
        return {'outcome': 'set', 'said': ''}
    return None
