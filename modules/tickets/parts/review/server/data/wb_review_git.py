"""The git behind a ticket's diff and review: where the branch left its base, the files now, which lines GitLab doesn't have,
versions of a file you reviewed (kept under refs/workbench/reviewed/), and a merged merge request's commits (kept under
refs/workbench/merged/). What it all means is in domain/wb_compare."""

import hashlib
import time

import wb_git
import wb_gitlab

FETCH_AGAIN_SECONDS = 60
_fetched = {}

head_ref = wb_git.head_ref
target_ref = wb_git.target_ref
commit_of = wb_git.rev
diff = wb_git.diff
versions = wb_git.blob_ids


# The two ends

def has_target(repo, target, may_fetch):
    """Whether the base branch is on this Mac, fetching it when it isn't (at most once a minute)."""
    if wb_git.ref_exists(repo, target_ref(repo, target)):
        return True
    if not may_fetch or time.time() - _fetched.get((repo, target), 0) < FETCH_AGAIN_SECONDS:
        return False
    _fetched[(repo, target)] = time.time()
    wb_git.fetch_quietly(repo, target)
    return wb_git.ref_exists(repo, target_ref(repo, target))


def left_at(repo, target, head):
    return wb_git.merge_base(repo, target_ref(repo, target), head)


def left_at_time(repo, target, head, at_ms):
    """Where the branch met its base at a moment, for reviews from before that was kept."""
    then = wb_git.commit_before(repo, head, at_ms) if at_ms else None
    return left_at(repo, target, then) if then else None


def files_now(workspace, head):
    """The files on disk where the branch is checked out (new ones too), else its last commit."""
    return wb_git.working_tree(workspace['folder']) if workspace['folder'] else commit_of(workspace['repo'], head)


def state(workspace, head):
    """Changes whenever the branch, its files on disk or GitLab's copy of it does."""
    repo, folder = workspace['repo'], workspace['folder']
    return ':'.join([commit_of(repo, head) or '', pushed(workspace) or '', wb_git.worktree_signature(folder) if folder else ''])


def pushed(workspace):
    return commit_of(workspace['repo'], f"origin/{workspace['branch']}") if workspace.get('remoteBranch') else None


# Which lines are where

def changed_paths(repo, old, new):
    """Every path that differs between two commits or trees, a renamed file's old one too: also what has no changed lines (a
    binary file, a new mode)."""
    return {path for _, *paths in wb_git.changed_names(repo, old, new) for path in paths}


def mark_layers(workspace, files, head, base, now):
    """Marks each file's new-side lines that aren't committed ('uncommitted') or aren't on GitLab ('local'). Returns how many
    files are uncommitted."""
    repo, on_gitlab = workspace['repo'], pushed(workspace) or base
    lines = wb_git.changed_lines(repo, head, now), wb_git.changed_lines(repo, on_gitlab, now)
    not_committed = wb_git.changed_names(repo, head, now)
    paths = {path for _, *both in not_committed for path in both}, changed_paths(repo, on_gitlab, now)
    for file in files:
        mine, not_pushed = (set(found.get(file['path'], ())) for found in lines)
        names = {file['path'], file['oldPath']}
        file['layers'] = {'uncommitted': sorted(mine), 'local': sorted(not_pushed - mine)}
        file['uncommitted'], file['unpushed'] = (bool(names & found) for found in paths)
    return len(not_committed)


# Versions of one file

def diff_versions(repo, old, new):
    """The diff between two versions of a file; None for a version means no file."""
    return wb_git.diff_versions(repo, old or wb_git.empty_blob(repo), new or wb_git.empty_blob(repo))


def merge_versions(repo, ours, before, after):
    return wb_git.merge_blob(repo, ours, before or wb_git.empty_blob(repo), after)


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


# A merge request's commits

def merged_ends(repo, merge_request):
    """(base, head) of a merged MR's own diff, fetched and kept the first time: its branch is usually gone from GitLab. None
    when they can't be had."""
    kept = f"refs/workbench/merged/{merge_request['projectId']}-{merge_request['iid']}"
    names = f'{kept}/base', f'{kept}/head'
    found = [commit_of(repo, name) for name in names]
    if all(found):
        return found
    ends = wb_gitlab.merge_request_ends(merge_request['projectId'], merge_request['iid'], final=True)
    commits = [ends.get('base_sha'), ends.get('head_sha')]
    if not all(commits) or not has_commits(repo, merge_request['iid'], commits):
        return None
    for name, commit in zip(names, commits):
        wb_git.pin(repo, name, commit)
    return commits


def has_commits(repo, mr_iid, commits):
    """Whether an MR's commits are here, fetching them when they aren't."""
    def here():
        return all(commit_of(repo, commit) for commit in commits)
    return here() or (wb_git.fetch_quietly(repo, f'refs/merge-requests/{mr_iid}/head') is None and here())


def paths_of_own_commits(repo, head, merged, target):
    """The files changed by the branch's commits that are neither in the merged MR (also not as a rebased copy) nor in the
    target, merges left out."""
    own = ('rev-list', '--no-merges', '--min-parents=1')
    not_merged = set(wb_git.git(repo, *own, '--cherry-pick', '--right-only', f'{merged}...{head}').split())
    if wb_git.ref_exists(repo, target_ref(repo, target)):
        not_merged &= set(wb_git.git(repo, *own, head, '--not', target_ref(repo, target)).split())
    return {path for commit in not_merged for path in changed_paths(repo, f'{commit}^', commit)}


def merge_request_lines(workspace, merge_request, path, side, head, base):
    """What wb_position needs for a line of `path`: the MR's last commit, the file's two names in the MR, the diff from the
    MR to here on that side, and the MR's own diff of it. None when the MR's commits can't be had."""
    repo = workspace['repo']
    ends = wb_gitlab.merge_request_ends(merge_request['projectId'], merge_request['iid'])
    commits = [ends.get('base_sha'), ends.get('head_sha')]
    if not all(commits) or not has_commits(repo, merge_request['iid'], commits):
        return None
    mr_base, mr_head = commits
    if side == 'new':
        new_path, moved = lines_up_to(repo, mr_head, files_now(workspace, head), path)
        old_path, lines = lines_up_to(repo, mr_base, mr_head, new_path)
    else:
        old_path, moved = lines_up_to(repo, mr_base, base, path)
        new_path = next((new for _, old, new in wb_git.changed_names(repo, mr_base, mr_head) if old == old_path), old_path)
        _, lines = lines_up_to(repo, mr_base, mr_head, new_path)
    return {'head': mr_head, 'path': new_path, 'oldPath': old_path, 'moved': moved, 'lines': lines}


def version_now(workspace, head, path):
    return versions(workspace['repo'], files_now(workspace, head), [path]).get(path)


def lines_up_to(repo, old, new, path):
    """A file of `new` since `old`: its path in old, and every line of the diff (none when it's the same)."""
    was = next((before for _, before, after in wb_git.changed_names(repo, old, new) if after == path), path)
    found = diff_versions(repo, versions(repo, old, [was]).get(was), versions(repo, new, [path]).get(path))
    return was, [line for hunk in (found or {'hunks': []})['hunks'] for line in hunk['lines']]
