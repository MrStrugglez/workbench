"""Committing, pushing and the merge request for a ticket's branch: plain git and glab, no Claude. Claude only drafts
the commit message or the MR's description, and only when you ask."""

import os
import re

import wb_git
import wb_git_turn
import wb_gitlab
from wb_shared import Conflict, one_shot
from wb_tickets import the_tickets

DRAFT_DIFF_LIMIT = 60000
COMMIT_DIFF_LIMIT = 30000
DEFAULT_MR_FORMAT = """Related to #<iid>

- <One short line per change a reviewer should know about.>

How to test: see #<iid>."""


def with_local_branch(app, project_id, iid):
    workspace = the_tickets(app).require_repo(project_id, iid)
    if not workspace['localBranch']:
        raise Conflict('Start work on the ticket first: there is no local branch.')
    return workspace


def mr_draft(app, body):
    project_id, iid = int(body['projectId']), int(body['iid'])
    ticket = the_tickets(app).ticket(project_id, iid)
    workspace = with_local_branch(app, project_id, iid)
    repo, branch = workspace['repo'], workspace['branch']
    target_ref = wb_git.target_ref(repo, body.get('target') or workspace['target'])
    base = wb_git.merge_base(repo, target_ref, branch)

    commits = wb_git.commits_between(repo, base, branch)
    if body.get('draft') is False:
        return {'title': ticket['title'], 'commits': commits}
    stat = wb_git.git(repo, 'diff', '--stat', base, branch)
    patch = wb_git.git(repo, 'diff', '--no-color', base, branch)
    if len(patch) > DRAFT_DIFF_LIMIT:
        patch = patch[:DRAFT_DIFF_LIMIT] + '\n… (diff cut short)'

    prompt = (
        'Write the description of a GitLab merge request. Follow this format and its rules exactly:\n\n'
        f"{mr_format(workspace['folder'] or repo)}\n\n"
        f"The ticket: #{iid} {ticket['title']} ({ticket['project']}).\n"
        f'Commits:\n' + '\n'.join(f"- {c['subject']}" for c in commits) + '\n\n'
        f'Changed files:\n{stat}\n\nThe diff:\n{patch}\n\n'
        'Reply with the description only: no preamble and no code fence around it.'
    )
    return {'title': ticket['title'], 'description': one_shot(prompt, repo, 'sonnet', 'the description'), 'commits': commits}


def mr_format(repo):
    try:
        with open(os.path.join(repo, '.claude', 'skills', 'mr', 'SKILL.md'), encoding='utf-8') as file:
            text = file.read()
        section = re.search(r'^## The MR\n(.*?)(?=^## )', text, re.DOTALL | re.MULTILINE)
        if section:
            return section.group(1).strip()
    except OSError:
        pass
    return DEFAULT_MR_FORMAT


def mr_create(app, body):
    project_id, iid = int(body['projectId']), int(body['iid'])
    ticket = the_tickets(app).ticket(project_id, iid)
    workspace = with_local_branch(app, project_id, iid)
    if workspace['mr']:
        raise Conflict(f"!{workspace['mr']['iid']} is already open for this ticket.")
    title, description = body['title'].strip(), body['description'].strip()
    target = (body.get('target') or workspace['target']).strip()
    if not title or not description:
        raise Conflict('The MR needs a title and a description.')

    wb_git.push(workspace['repo'], workspace['branch'])
    created = wb_gitlab.create_merge_request(workspace['repo'], ticket['project'], workspace['branch'], target, title, description)
    wb_gitlab.forget_tickets()
    pushed(app, ticket['project'], workspace['branch'], created.get('iid'))
    return created


def pushed(app, project, branch, mr_iid=None):
    """Tells the ticket.pushed slot a branch went to GitLab (its pipeline is about to start)."""
    app.slots.call('ticket.pushed', project, branch, mr_iid)


def push(app, body):
    """Pushes the branch; with pull, first rebases its commits onto origin's copy. When GitLab refuses because its copy
    has commits this one doesn't, answers {rejected, incoming} (those commits) so you can choose to pull them in."""
    workspace = with_local_branch(app, int(body['projectId']), int(body['iid']))
    project = the_tickets(app).ticket(int(body['projectId']), int(body['iid']))['project']
    if body.get('pull'):
        pull(workspace)
    try:
        wb_git.push(workspace['repo'], workspace['branch'])
    except wb_git.PushRejected:
        return {'rejected': True, 'incoming': incoming(workspace)}
    wb_gitlab.forget_tickets()
    pushed(app, project, workspace['branch'], (workspace['mr'] or {}).get('iid'))
    return {'ok': True}


def incoming(workspace):
    """The commits on origin's copy of the branch that aren't here, fetched fresh."""
    repo, branch = workspace['repo'], workspace['branch']
    wb_git.fetch_quietly(repo, branch)
    return wb_git.commits_between(repo, branch, f'origin/{branch}')


def pull(workspace):
    """Rebases the branch's own commits onto origin's copy where it's checked out, as git pull --rebase would: they
    aren't on GitLab yet, so rewriting them is safe. Refused with uncommitted changes, and undone when it conflicts."""
    folder, branch = workspace['folder'], workspace['branch']
    if not folder:
        raise Conflict(f"{branch} isn't checked out anywhere. Open its worktree first, so the commits can be pulled in.")
    if wb_git.uncommitted_files(folder, untracked=False):
        raise Conflict('Commit or put aside your uncommitted changes first, so pulling doesn\'t mix them in.')
    try:
        wb_git.fetch(workspace['repo'], branch)
    except wb_git.GitError as error:
        raise Conflict(f"Couldn't fetch {branch}: {error}")
    with wb_git_turn.turn(workspace['repo'], 'pull'):
        try:
            wb_git.git(folder, 'rebase', '--quiet', '--rebase-merges', f'origin/{branch}', timeout=120)
        except wb_git.GitError:
            wb_git.git(folder, 'rebase', '--abort', check=False)
            raise Conflict(f"Your commits conflict with the ones on GitLab, so nothing changed. Ask Claude to pull "
                           f"origin/{branch} in and resolve it.")


def commit(app, body):
    workspace = the_tickets(app).require_repo(int(body['projectId']), int(body['iid']))
    the_tickets(app).require_checked_out(workspace)
    message = (body.get('message') or '').strip()
    if not message:
        raise Conflict('Write a commit message.')
    if not wb_git.uncommitted_files(workspace['folder']):
        raise Conflict('There is nothing to commit.')
    project = the_tickets(app).ticket(int(body['projectId']), int(body['iid']))['project'] if body.get('push') else None
    with wb_git_turn.turn(workspace['repo'], 'commit'):
        commit_hash, subject = wb_git.commit_all(workspace['folder'], message)
    if body.get('push'):
        wb_git.push(workspace['repo'], workspace['branch'])
        wb_gitlab.forget_tickets()
        pushed(app, project, workspace['branch'], (workspace['mr'] or {}).get('iid'))
    return {'hash': commit_hash, 'subject': subject}


def commit_draft(app, body):
    """A commit message for the uncommitted work, from one small request to a small model with no tools."""
    workspace = the_tickets(app).require_repo(int(body['projectId']), int(body['iid']))
    repo = workspace['folder'] or workspace['repo']
    patch = wb_git.git(repo, 'diff', 'HEAD', '-M', '--no-color', check=False)
    untracked = wb_git.git(repo, 'ls-files', '--others', '--exclude-standard').split()
    if len(patch) > COMMIT_DIFF_LIMIT:
        patch = patch[:COMMIT_DIFF_LIMIT] + '\n… (diff cut short)'
    recent = wb_git.git(repo, 'log', '-10', '--no-merges', '--format=%s', check=False).strip()
    prompt = (
        'Write a git commit message for these changes. One subject line in the imperative mood, at most 72 '
        'characters, in the same style as the recent subjects below; add a short body after a blank line only if '
        'the subject alone would leave out something important.\n\n'
        f'Recent subjects:\n{recent}\n\n'
        + (f'New files:\n' + '\n'.join(untracked[:100]) + '\n\n' if untracked else '')
        + f'The diff:\n{patch}\n\nReply with the message only: no preamble, no quotes, no code fence.'
    )
    return {'message': one_shot(prompt, repo, 'haiku', 'the commit message')}


def routes(app):
    return {
        'POST /api/commit': lambda body: commit(app, body),
        'POST /api/commit/draft': lambda body: commit_draft(app, body),
        'POST /api/push': lambda body: push(app, body),
        'POST /api/mr/draft': lambda body: mr_draft(app, body),
        'POST /api/mr/create': lambda body: mr_create(app, body),
    }
