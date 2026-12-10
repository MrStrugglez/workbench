"""The Changes tab's diff: a ticket's branch between two points of its history (a Compare view), each file marked with
which of its lines are only on this Mac (committed but not pushed, or not committed), and, for files you reviewed that
changed since, the diff from the version you reviewed to now. Changes the target branch brought in since (develop merged
or rebased in) are carried into what you reviewed first, so only the branch's own changes show as new."""

import hashlib
import json
import re

import wb_git

# Where each Compare view's diff starts and ends. 'now' is what's on disk when the branch is checked out (else its last
# commit); 'todo' is 'all', and the page leaves out the files you've reviewed as they are now.
VIEWS = {
    'all': ('target', 'now'), 'todo': ('target', 'now'), 'gitlab': ('target', 'pushed'),
    'unpushed': ('pushed', 'now'), 'uncommitted': ('head', 'now'), 'since': ('round', 'now'),
}
COMMIT_ID = re.compile(r'^[0-9a-f]{7,40}$')


class Unavailable(Exception):
    """A view that has nothing to show for this branch (nothing pushed yet, say), with the reason."""


target_ref = wb_git.target_ref
head_ref = wb_git.head_ref


def ends(view, start=None, end=None):
    if view == 'custom':
        return start or 'target', end or 'now'
    return VIEWS.get(view, VIEWS['all'])


def point(workspace, review, head, name):
    """A point in the branch's history as (commit, label)."""
    repo, branch = workspace['repo'], workspace['branch']
    if name == 'target':
        ref = target_ref(repo, workspace['target'])
        base = wb_git.merge_base(repo, ref, head)
        if not base:
            raise Unavailable(f'{head} has nothing in common with {ref}.')
        return base, ref
    if name == 'pushed':
        if not workspace.get('remoteBranch'):
            raise Unavailable('Nothing is on GitLab yet: push the branch first.')
        return wb_git.rev(repo, f'origin/{branch}'), f'origin/{branch}'
    if name == 'head':
        if not workspace.get('folder'):
            raise Unavailable("The branch isn't checked out anywhere, so nothing is uncommitted.")
        return wb_git.rev(repo, head), 'the last commit'
    if name == 'round':
        rounds = review['rounds']
        if not rounds:
            raise Unavailable('No review round yet.')
        return rounds[-1]['commit'], f"review round {rounds[-1]['number']}"
    if name.startswith('round:') and name[6:].isdigit():
        number = int(name[6:])
        if 0 < number <= len(review['rounds']):
            return review['rounds'][number - 1]['commit'], f'review round {number}'
    if name.startswith('commit:') and COMMIT_ID.match(name[7:]):
        found = wb_git.rev(repo, name[7:])
        if found:
            subject = wb_git.git(repo, 'log', '-1', '--format=%s', found, check=False).strip()
            return found, f'{found[:7]} {subject}'.strip()
    raise Unavailable(f'There is no {name} to compare with.')


def compare(workspace, review, view, start=None, end=None, fingerprint_only=False):
    repo, folder, branch = workspace['repo'], workspace['folder'], workspace['branch']
    head = head_ref(workspace)
    if not head:
        return {'files': [], 'fingerprint': 'none', 'note': 'No branch yet.'}
    start, end = ends(view, start, end)
    if start == 'pushed' and not workspace.get('remoteBranch'):
        start = 'target'
    try:
        if start == 'now':
            raise Unavailable('A comparison has to start before now.')
        # What's on GitLab started where the pushed branch met the target, not where the local one (maybe with the
        # target merged in since) does.
        tip = f'origin/{branch}' if end == 'pushed' and workspace.get('remoteBranch') else head
        target, target_label = point(workspace, review, tip, 'target')
        base, base_label = (target, target_label) if start == 'target' else point(workspace, review, head, start)
        upto, upto_label = (None, 'now') if end == 'now' else point(workspace, review, head, end)
    except Unavailable as reason:
        return {'files': [], 'fingerprint': f'none:{reason}', 'note': str(reason), 'view': view, 'rounds': len(review['rounds'])}

    # Cheap to work out (git status, the commits and file times), so the page can ask every few seconds; only a real
    # change loads the diff again.
    last = wb_git.rev(repo, head)
    origin = wb_git.rev(repo, f'origin/{branch}') if workspace.get('remoteBranch') else ''
    state = wb_git.worktree_signature(folder) if folder else last
    approvals = json.dumps(review.get('approved') or {}, sort_keys=True)
    fingerprint = hashlib.sha1(f'{view}:{base}:{upto}:{state}:{origin}:{last}:{approvals}'.encode()).hexdigest()
    if fingerprint_only:
        return {'fingerprint': fingerprint}

    if start.startswith('round'):
        base, base_label = carry_round_forward(repo, base, base_label, target, target_label)
    now = wb_git.working_tree(folder) if folder else last
    files = wb_git.diff(repo, base, now if end == 'now' else upto)
    if end == 'now':
        mark_layers(repo, files, now, last if folder else None, origin or target)
    # From the tree rather than the diff: a deleted file has no version now, and a rename or mode change with no edits
    # has no blob id in its diff (the diff's own version for it is a hash of the diff text, not a git object).
    versions = wb_git.blob_ids(repo, now, [f['path'] for f in files])
    for file in files:
        file['nowVersion'] = versions.get(file['path'])
    add_since_review(repo, files, review.get('approved') or {}, end == 'now', head, target_label, target)
    end_label = upto_label if end != 'now' else 'on disk' if folder else 'the last commit'
    return {'files': files, 'fingerprint': fingerprint, 'view': view, 'from': start, 'to': end,
            'baseLabel': base_label, 'targetLabel': target_label, 'endLabel': end_label, 'endCommit': upto, 'rounds': len(review['rounds']),
            'checkedOut': bool(folder), 'pushed': bool(origin), 'commits': wb_git.commits_between(repo, target, head)}


def mark_layers(repo, files, now, last, pushed):
    """Which new-side lines aren't on GitLab yet ('local': committed, not pushed) or aren't committed
    ('uncommitted'); the rest of the branch's lines are on GitLab."""
    uncommitted = wb_git.changed_lines(repo, last, now) if last else {}
    not_pushed = wb_git.changed_lines(repo, pushed, now)
    for file in files:
        mine = set(uncommitted.get(file['path'], ()))
        file['layers'] = {'uncommitted': sorted(mine),
                          'local': [n for n in not_pushed.get(file['path'], ()) if n not in mine]}
        file['uncommitted'] = file['path'] in uncommitted or file['oldPath'] in uncommitted
        file['unpushed'] = file['path'] in not_pushed or file['oldPath'] in not_pushed


def approval_of(approved, file):
    found = approved.get(file['path'])
    if not found and file['status'] == 'R':
        found = approved.get(file['oldPath'])
    return found


def carry_round_forward(repo, commit, label, target, target_label):
    """A review round's commit with the target's changes since applied, so 'Since review N' leaves out what came in
    from the target. As it was, with a note in the label, when the two changed the same lines."""
    then = wb_git.merge_base(repo, target_label, commit)
    if not then or then == target:
        return commit, label
    carried = wb_git.merge_tree(repo, commit, then, target)
    if carried:
        return carried, f"{label}, plus {target_label}'s changes since"
    return commit, f"{label} (includes {target_label}'s changes since: they overlap the branch's)"


def add_since_review(repo, files, approved, ends_now, head, target_label, target):
    """For a file you reviewed that has changed since: the version you reviewed with the target's changes since carried
    in (`reviewedVersion`, which counts as reviewed) and the diff from that to now."""
    for file in files:
        approval = approval_of(approved, file)
        if not approval or approval['version'] == file['nowVersion']:
            continue
        reviewed, carried = carry_review_forward(repo, file, approval, head, target_label, target)
        file['reviewedVersion'] = reviewed
        if ends_now and reviewed != file['nowVersion']:
            file['sinceReview'] = wb_git.diff_versions(repo, reviewed, file['nowVersion'])
            if file['sinceReview'] is not None:
                file['sinceReview'].update({'from': approval['version'], 'target': carried})


def carry_review_forward(repo, file, approval, head, target_label, target):
    """The version of a file you reviewed with the target's changes to it since applied, and how that went: None (the
    target didn't change it), 'applied', or 'overlap' (both changed the same lines, so it stays as you reviewed it)."""
    then = approval.get('base') or base_at(repo, head, target_label, approval.get('at'))
    if not then or then == target:
        return approval['version'], None
    path = file.get('oldPath') or file['path']
    before = wb_git.blob_ids(repo, then, [path]).get(path)
    after = wb_git.blob_ids(repo, target, [path]).get(path)
    if before == after:
        return approval['version'], None
    carried = after and wb_git.merge_blob(repo, approval['version'], before or wb_git.empty_blob(repo), after)
    return (carried, 'applied') if carried else (approval['version'], 'overlap')


def base_at(repo, head, target_label, at_ms):
    """Where the branch met the target at a moment (for reviews from before that was kept): the merge base of the
    target and the branch's commit then."""
    then = wb_git.commit_before(repo, head, at_ms) if at_ms else None
    return wb_git.merge_base(repo, target_label, then) if then else None


def pin_review(repo, key, path, version):
    """Keeps the version of a file you reviewed, so its changes since can always be shown."""
    if wb_git.BLOB_ID.match(version or ''):
        try:
            wb_git.pin(repo, review_pin(key, path), version)
        except wb_git.GitError:
            pass  # The mark still counts; only what changed since can't be shown once git prunes that version.


def unpin_review(repo, key, path):
    wb_git.unpin(repo, review_pin(key, path))


def review_pin(key, path):
    return f"refs/workbench/reviewed/{key}/{hashlib.sha1(path.encode('utf-8', 'replace')).hexdigest()[:16]}"
