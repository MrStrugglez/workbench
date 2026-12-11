"""What a ticket's diff compares, and what counts as reviewed. Two levels are worked out here: 'all' (where the branch left
its base → the files now, each with what changed since you reviewed it, so the page's "Since I reviewed" is the same
answer with the reviewed files left out) and 'uncommitted' (the last commit → now). A merged ticket has GitLab's own diff
of its merge request instead. `git` is the data side (wb_review_git), handed in."""

import hashlib
import json
from collections import Counter

LEVELS = ('all', 'uncommitted', 'reply')
GONE_REPLY = "That reply's changes are no longer kept here."

NOT_CHECKED_OUT = "The branch isn't checked out anywhere, so nothing is uncommitted."


class Unavailable(ValueError):
    """Nothing to compare, with the reason."""


def compare(git, workspace, review, level='all', fingerprint_only=False, reply=None):
    """{files, counts, fingerprint…}, or a `note` saying why there's nothing. The fingerprint alone is cheap to work out,
    so the page can ask for it every few seconds and read the diff again only when it changed. `reply`: (start, end) of one of
    Claude's replies, for the level 'reply': the files it changed, as it left them."""
    if workspace.get('merged'):
        return compare_merged(git, workspace, fingerprint_only)
    level = level if level in LEVELS else 'all'
    try:
        head = head_of(git, workspace)
        base = base_of_diff(git, workspace, head, may_fetch=not fingerprint_only)
        if level == 'uncommitted' and not workspace['folder']:
            raise Unavailable(NOT_CHECKED_OUT)
        if level == 'reply' and not reply:
            raise Unavailable(GONE_REPLY)
    except Unavailable as reason:
        return nothing(reason)
    approved = review.get('approved') or {}
    state = git.state(workspace, head)
    fingerprint = digest(level, base, state, json.dumps(approved, sort_keys=True), reply)
    if fingerprint_only:
        return {'fingerprint': fingerprint}

    now = git.files_now(workspace, head)
    files = git.diff(workspace['repo'], base, now)
    uncommitted = git.mark_layers(workspace, files, head, base, now)
    add_since_review(git, workspace, files, approved, head, base, now)
    undone = undone_files(git, workspace, files, approved, head, base, now)
    reviewed = sum(is_reviewed(approved, file) for file in files)
    shown = {'all': lambda: files + undone, 'uncommitted': lambda: uncommitted_files(git, workspace, files + undone, approved, head, now),
             'reply': lambda: uncommitted_files(git, workspace, files + undone, approved, reply[0], now, reply[1])}[level]
    return {
        'files': shown(),
        'counts': {'all': len(files), 'reviewed': reviewed, 'since': len(files) - reviewed + len(undone), 'uncommitted': uncommitted},
        'fingerprint': fingerprint, 'level': level, 'target': workspace['target'], 'targetFrom': workspace.get('targetFrom'),
        'checkedOut': bool(workspace['folder']),
    }


def nothing(reason):
    return {'files': [], 'fingerprint': f'none:{reason}', 'note': str(reason)}


def digest(*parts):
    return hashlib.sha1(':'.join(str(part) for part in parts).encode('utf-8', 'replace')).hexdigest()


def head_of(git, workspace):
    head = git.head_ref(workspace)
    if not head:
        raise Unavailable('No branch yet.')
    return head


def base_of_diff(git, workspace, head, may_fetch=True):
    """The commit where the branch left its base."""
    target = workspace['target']
    if not git.has_target(workspace['repo'], target, may_fetch):
        raise Unavailable(f"{target} isn't on this Mac and couldn't be fetched from GitLab, so there's nothing to compare with.")
    base = git.left_at(workspace['repo'], target, head)
    if not base:
        raise Unavailable(f"{workspace['branch']} has nothing in common with {target}.")
    return base


def start_of(git, workspace, level):
    """Where a level starts, as (commit, what to call it)."""
    head = head_of(git, workspace)
    if level == 'uncommitted':
        return git.commit_of(workspace['repo'], head), 'the last commit'
    return base_of_diff(git, workspace, head), f"where it left {workspace['target']}"


# Reviewed: a mark is for the whole file as it was then. It still counts while the only changes since came from the base.

def approval_of(approved, file):
    found = approved.get(file['path'])
    if not found and file['status'] == 'R':
        found = approved.get(file['oldPath'])
    return found


def is_reviewed(approved, file):
    approval = approval_of(approved, file)
    return bool(approval) and file['nowVersion'] in (approval['version'], file.get('reviewedVersion', approval['version']))


def add_since_review(git, workspace, files, approved, head, base, now):
    """Each file's version now, and for one you reviewed that changed since: the version you reviewed with the base's later
    changes carried in (`reviewedVersion`) and the diff from that to now (`sinceReview`)."""
    versions = git.versions(workspace['repo'], now, [file['path'] for file in files])
    for file in files:
        file['nowVersion'] = versions.get(file['path'])
        approval = approval_of(approved, file)
        if not approval or approval['version'] == file['nowVersion']:
            continue
        reviewed, carried = carry_forward(git, workspace, file, approval, head, base)
        file['reviewedVersion'] = reviewed
        if reviewed != file['nowVersion']:
            file['sinceReview'] = since(git, workspace, approval, reviewed, carried, file['nowVersion'])


def since(git, workspace, approval, reviewed, carried, now):
    """The diff from the version you reviewed to now; None when git no longer has that version."""
    found = git.diff_versions(workspace['repo'], reviewed, now)
    return found and {**found, 'from': approval['version'], 'target': carried}


def carry_forward(git, workspace, file, approval, head, base):
    """The version of a file you reviewed with the base's changes to it since applied, and how that went: None (the base
    didn't change it), 'applied', or 'overlap' (both changed the same lines, so it stays as you reviewed it)."""
    repo, version = workspace['repo'], approval['version']
    then = approval.get('base') or git.left_at_time(repo, workspace['target'], head, approval.get('at'))
    if not version or not then or then == base:
        return version, None
    path = file.get('oldPath') or file['path']
    before, after = (git.versions(repo, commit, [path]).get(path) for commit in (then, base))
    if before == after:
        return version, None
    if not after:
        return (version, 'overlap') if file['nowVersion'] else (None, 'applied')
    carried = git.merge_versions(repo, version, before, after)
    return (carried, 'applied') if carried else (version, 'overlap')


def undone_files(git, workspace, files, approved, head, base, now):
    """Files you reviewed whose change has since been taken back, so the branch's diff no longer has them."""
    known = {path for file in files for path in (file['path'], file['oldPath'] if file['status'] == 'R' else None)}
    gone = [path for path in sorted(approved) if path not in known]
    versions, found = git.versions(workspace['repo'], now, gone), []
    for path in gone:
        approval, version = approved[path], versions.get(path)
        if approval['version'] == version:
            continue
        file = {'path': path, 'oldPath': path, 'newPath': path, 'nowVersion': version, 'undone': True, 'uncommitted': False, 'unpushed': False}
        reviewed, carried = carry_forward(git, workspace, file, approval, head, base)
        change = None if reviewed == version else since(git, workspace, approval, reviewed, carried, version)
        if change:
            found.append({**file, 'status': 'D' if not version else 'M' if reviewed else 'A', 'version': version, 'reviewedVersion': reviewed,
                          'sinceReview': change, 'binary': change['binary'], 'hunks': change['hunks'],
                          'additions': change['additions'], 'deletions': change['deletions']})
    return found


# Uncommitted: part of the branch's change, so a file may have more to review than it shows there.

def uncommitted_files(git, workspace, branch_files, approved, head, now, end=None):
    """The files changed from `head` to now (or to `end`: a reply's), each with what of the branch's change it doesn't show."""
    whole = {file['path']: file for file in branch_files}
    files = git.diff(workspace['repo'], head, end or now)
    versions = git.versions(workspace['repo'], now, [file['path'] for file in files])
    for file in files:
        same = whole.get(file['path'])
        file['nowVersion'] = versions.get(file['path'])
        if same:
            file.update({name: same[name] for name in ('reviewedVersion', 'sinceReview') if name in same})
        file['unseen'] = 0 if not same or is_reviewed(approved, same) else unseen_lines(same, file)
    return files


def unseen_lines(whole, shown):
    """How many changed lines you haven't reviewed that this part of the change doesn't show."""
    left = changed(whole.get('sinceReview') or whole) - changed(shown)
    return sum(left.values())


def changed(diff):
    return Counter((line['type'], line['text']) for hunk in diff['hunks'] for line in hunk['lines'] if line['type'] != 'context')


# Merged: GitLab decides that, and its diff of the merge request is what went in, however it was merged.

def compare_merged(git, workspace, fingerprint_only):
    merge_request = workspace['merged']
    head = git.head_ref(workspace)
    fingerprint = digest('merged', merge_request['projectId'], merge_request['iid'], git.state(workspace, head) if head else '')
    if fingerprint_only:
        return {'fingerprint': fingerprint}
    result = {'files': [], 'fingerprint': fingerprint, 'level': 'merged', 'target': workspace['target'], 'left': []}
    if not workspace['key'].startswith(f"{merge_request['projectId']}-"):
        return {**result, 'note': f"!{merge_request['iid']} was merged in another project: see its changes on GitLab."}
    ends = git.merged_ends(workspace['repo'], merge_request)
    if not ends:
        return {**result, 'note': f"!{merge_request['iid']}'s commits couldn't be fetched from GitLab: see its changes there."}
    base, merged = ends
    return {**result, 'files': git.diff(workspace['repo'], base, merged), 'left': never_merged(git, workspace, head, merged) if head else []}


def never_merged(git, workspace, head, merged):
    """The files with work left in a merged ticket's branch or folder: not in the merge request, nor in its target since."""
    repo, now = workspace['repo'], git.files_now(workspace, head)
    paths = sorted(git.paths_of_own_commits(repo, head, merged, workspace['target']) | git.changed_paths(repo, head, now))
    mine, theirs, target = (git.versions(repo, tree, paths) for tree in (now, merged, git.target_ref(repo, workspace['target'])))
    return [path for path in paths if mine.get(path) not in (theirs.get(path), target.get(path))]
