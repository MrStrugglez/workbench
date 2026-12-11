"""Git's facts about each ticket's branch, for its next step (the ticket.facts slot): reading only, and never fetching. Counted as the Git screen
does, so the two agree."""

from concurrent.futures import ThreadPoolExecutor

import wb_git
from wb_git_run import GitFailed
from wb_git_snapshot import files_between, take
from wb_git_state import commit_of, count, merged, to_push

FACTS = ('uncommitted', 'unpushed', 'conflicts', 'behind', 'changed')
NONE = {'uncommitted': 0, 'unpushed': 0, 'conflicts': False, 'behind': 0}


def git_facts(tickets):
    with ThreadPoolExecutor(max_workers=4) as pool:
        return dict(zip([ticket['key'] for ticket in tickets], pool.map(facts_or_unknown, [ticket['workspace'] for ticket in tickets])))


git_facts.facts = FACTS


def facts_or_unknown(workspace):
    try:
        return branch_facts(workspace)
    except (wb_git.GitError, OSError):
        return {}


def branch_facts(workspace):
    """uncommitted (files where the branch is checked out), unpushed (commits), conflicts and behind (with the target as last
    fetched), changed (whether it has commits of its own or changed files). One that can't be told is left out."""
    repo, branch = workspace['repo'], workspace['branch']
    if not repo:
        return NONE
    uncommitted = uncommitted_in(workspace['folder']) if workspace['folder'] else 0
    local, pushed = commit_of(repo, f'refs/heads/{branch}'), commit_of(repo, f'refs/remotes/origin/{branch}')
    head, base = local or pushed, commit_of(repo, wb_git.target_ref(repo, workspace['target']))
    if not head:
        return {**NONE, 'uncommitted': uncommitted, 'changed': bool(uncommitted)}
    facts = {'uncommitted': uncommitted, 'unpushed': to_push(repo, head, pushed, base) if local and not workspace['merged'] else 0}
    if not base:
        return {**facts, **({'changed': True} if uncommitted else {})}
    behind = count(repo, base, head)
    return {**facts, 'behind': behind, 'conflicts': conflicting(repo, head, base) if behind else False,
            'changed': bool(uncommitted or wb_git.own_commit_at(repo, head, base))}


def uncommitted_in(folder):
    snapshot = take(folder)
    return len(files_between(folder, snapshot.head, snapshot.seen))


def conflicting(repo, head, base):
    """None when git can't tell."""
    try:
        return bool(merged(repo, head, base).conflicts)
    except GitFailed:
        return None


def fills(app):
    return {'ticket.facts': git_facts}
