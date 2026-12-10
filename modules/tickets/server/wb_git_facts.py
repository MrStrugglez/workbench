"""Git's facts about each ticket's branch, for its next step (the ticket.facts slot): reading only, and never fetching. The git
part takes this over once it's built (docs/ticket-revamp/plan.md, phase 5)."""

from concurrent.futures import ThreadPoolExecutor

import wb_branch
import wb_git
from wb_tickets import Tickets

FACTS = ('uncommitted', 'unpushed', 'conflicts', 'behind', 'changed')
NONE = {'uncommitted': 0, 'unpushed': 0, 'conflicts': False, 'behind': 0}


def git_facts(tickets):
    with ThreadPoolExecutor(max_workers=4) as pool:
        return dict(zip([ticket['key'] for ticket in tickets], pool.map(facts_or_unknown, [ticket['workspace'] for ticket in tickets])))


git_facts.facts = FACTS


def facts_or_unknown(workspace):
    try:
        return branch_facts(workspace)
    except wb_git.GitError:
        return {}


def branch_facts(workspace):
    """uncommitted (files where the branch is checked out), unpushed (commits), conflicts and behind (with the target as last
    fetched), changed (whether it has commits of its own or changed files). One that can't be told is left out."""
    head = wb_git.head_ref(workspace) if workspace['repo'] else None
    if not head:
        return {**NONE, 'changed': False} if workspace['repo'] else NONE
    repo, branch, target = workspace['repo'], workspace['branch'], wb_git.target_ref(workspace['repo'], workspace['target'])
    uncommitted = len(wb_git.uncommitted_files(workspace['folder'])) if workspace['folder'] else 0
    facts = {'uncommitted': uncommitted,
             'unpushed': len(Tickets.to_push(repo, branch, target, workspace['remoteBranch'])) if workspace['localBranch'] else 0}
    if uncommitted:
        facts['changed'] = True
    health = wb_branch.health(workspace, fetch=False)
    if 'behind' not in health:
        return facts
    return {**facts, 'behind': health['behind'], 'conflicts': None if health['conflicts'] is None else bool(health['conflicts']),
            'changed': bool(uncommitted or wb_git.own_commit_at(repo, head, target))}


def fills(app):
    return {'ticket.facts': git_facts}
