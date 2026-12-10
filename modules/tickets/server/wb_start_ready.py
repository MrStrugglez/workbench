"""What's looked at before a ticket is started: the name, the base, and the folder. Nothing is made until all of it is right
(docs/ticket-revamp/specs/starting.md, rules 1 to 4). Answers the new start, or raises NotStarted."""

import os
import time
from concurrent.futures import ThreadPoolExecutor

import wb_board_columns as board
import wb_git
import wb_start_git
import wb_start_gitlab
from wb_gitlab import GitLabError
from wb_shared import Conflict
from wb_start_names import NotStarted, check_free, check_name, cleaned
from wb_start_steps import UNKNOWN, steps_for
from wb_ticket_branch import own_merge_requests


def new_start(app, tickets, ticket, workspace, body):
    repo, iid, way = workspace['repo'], ticket['iid'], body['way']
    name, base = cleaned(body.get('branch')), (body.get('base') or workspace['target']).strip()
    where, use = 'clone' if body.get('where') == 'clone' else 'worktree', bool(body.get('use'))
    check_name(name, iid, wb_git.is_valid_branch_name(repo, name))
    with ThreadPoolExecutor(max_workers=3) as pool:
        there = pool.submit(on_gitlab, repo, name)
        fetched = pool.submit(wb_git.fetch_quietly, repo, f'+refs/heads/{base}:refs/remotes/origin/{base}')
        columns = pool.submit(columns_of, ticket) if way != 'own' else None
    own = own_merge_requests(ticket)
    here = wb_start_git.here(repo, name)
    check_free(name, iid, there.result(), here, *({mr['sourceBranch'] for mr in own if mr['state'] == state} for state in ('opened', 'merged')), use)
    check_place(app, tickets.worktrees(), repo, iid, name, where)
    tip = here or there.result() or base_commit(repo, base, fetched.result())
    columns = columns.result() if columns else None
    column = UNKNOWN if columns is None else board.in_progress(columns)
    return {'way': way, 'steps': steps_for(way, column), 'branch': name, 'base': base, 'where': where, 'column': column,
            'worked': [], 'failed': {}, 'left': False, 'finished': False, 'made': {}, 'repo': repo, 'iid': iid, 'tip': tip, 'use': bool(here or there.result()),
            'setUpAt': None, 'at': int(time.time() * 1000), 'mr': None, 'mode': body.get('mode', 'auto'), 'chatId': None,
            'cardWas': UNKNOWN if columns is None else board.card_column(columns, [label['name'] for label in ticket['labels']]),
            'words': {name: body.get(name) for name in ('text', 'images', 'refs')} if way == 'own' else None}


def on_gitlab(repo, name):
    """The commit of GitLab's branch; the last one seen when GitLab can't be asked: starting on this Mac goes on without it."""
    try:
        return wb_start_git.on_gitlab(repo, name)
    except wb_git.GitError:
        return wb_start_git.copy_of_gitlabs(repo, name)


def columns_of(ticket):
    try:
        return wb_start_gitlab.columns(ticket['projectId'])
    except GitLabError:
        return None


def base_commit(repo, base, problem):
    gone = problem and "couldn't find remote ref" in problem
    commit = None if gone else wb_start_git.copy_of_gitlabs(repo, base)
    if not commit:
        raise NotStarted(f'{base} isn’t on GitLab{" any more" if gone else ""}. Nothing was made. Choose another branch to start from.', 'base')
    return commit


def check_place(app, worktrees, repo, iid, name, where):
    holder = next((each['path'] for each in wb_git.worktree_list(repo) if each['branch'] == name), None)
    if where == 'clone':
        if holder:
            raise NotStarted(f'That branch is checked out in {holder}. Start it in its own worktree.', 'where')
        if wb_git.current_branch(repo) != name:
            check_leaves(app, repo, 'your clone')
        return
    if wb_git.current_branch(repo) == name:
        raise NotStarted('That branch is checked out in your clone. Start it in my clone.', 'where')
    if not holder:
        check_worktree(app, worktrees.path(repo, iid), repo, name)


def check_worktree(app, path, repo, name):
    if not path:
        raise NotStarted('Worktrees are turned off (Settings → Modules). Start it in my clone.', 'where')
    there = next((each for each in wb_git.worktree_list(repo) if each['path'] == path), None)
    if there and there['branch']:
        raise NotStarted(f"Its worktree still has {there['branch']} checked out. Remove that worktree in Settings, or start in my clone.", 'where')
    if there:
        check_leaves(app, path, 'its worktree')
    elif os.path.exists(path):
        raise NotStarted(f'{path} is in the way of its worktree. Move it, or start in my clone.', 'where')


def check_leaves(app, folder, called):
    """Whether what's checked out in the folder can be left without losing anything."""
    try:
        app.require_quiet(folder, called, untracked=True)
    except Conflict as why:
        raise NotStarted(f'{why}', 'where')
    if not wb_start_git.is_on_a_branch(folder):
        raise NotStarted(f'{called[0].upper()}{called[1:]} is on commits no branch has. Put them on a branch first.', 'where')
