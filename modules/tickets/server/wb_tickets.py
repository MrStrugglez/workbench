"""Your tickets and where their work lives: the ticket list, each clone's branches, a ticket's clone, branch, target and
the folder its branch is checked out in, starting work (a branch in its own worktree or in the clone), switching the
clone to it, and a ticket's chats with what they're told from the start."""

import os
import re
from urllib.parse import urlparse

import wb_git
import wb_gitlab
from wb_gitlab import GitLabError
from wb_shared import Conflict, NotFound, same_folder, ticket_ids
from wb_next_step import to_answer
from wb_ticket_branch import base_of, last_merged, new_work, open_one, own_merge_requests
from wb_ticket_folders import folders

TICKET_CONTEXT_LIMIT = 8000


class Tickets:
    """The tickets service: what the modules that need tickets get from app.service."""

    def __init__(self, app):
        self.app = app
        # Tickets that left your list (closed, given away) since the server started: a page still open on one goes on working.
        self.left = {}
        self.chosen_branch = lambda repo, iid: None  # the name a start gave the ticket's branch, whatever it is (wb_starts)
        self.mr_desk = None  # a ticket's merge request, for the part that shows it (wb_ticket_mr)

    def repos(self):
        return self.app.service('repos')

    def worktrees(self):
        return folders(self.app)

    def ticket(self, project_id, iid):
        ticket = wb_gitlab.cached_ticket(project_id, iid) or self.left.get(f'{project_id}-{iid}')
        if not ticket:
            raise NotFound('That ticket is not open and assigned to you.')
        return ticket

    @staticmethod
    def loaded():
        try:
            return wb_gitlab.tickets()
        except GitLabError:
            return []

    def waiting_threads(self, mr, threads):
        """The ids of a merge request's threads (wb_gitlab.mr_discussions) that wait for you: the rule of the next step, so the
        comments on the page and "Answer Lena" agree. Only GraphQL says who is a bot, so that's taken from My tickets' answer."""
        known = [each for ticket in self.loaded() for each in ticket['mergeRequests'] if each.get('threads')]
        bots = {note['who']['username'] for each in known for thread in each['threads'] for note in thread['notes'] if note['who']['bot']}
        asked = [{**thread, 'notes': [{'at': note['at'], 'who': {'username': note['username'], 'bot': note['username'] in bots}} for note in thread['notes']]}
                 for thread in threads]
        me = wb_gitlab.username()
        return {thread['id'] for thread, _ in to_answer(asked, me, me in mr['people'])}

    def locate(self, project_id, iid):
        """Where a ticket's work lives: its clone, branch and target, and the folder its branch is checked out in (its
        worktree, the clone, or none: `place`). `merged` is its merged MR, once there's no open one and no work since;
        `targetFrom` says where the target comes from ('mr', 'started', 'default'). A few quick git calls; every request
        about a ticket starts here. workspace() adds what only the panel shows."""
        return self.locate_ticket(self.ticket(project_id, iid))

    def locate_ticket(self, ticket):
        project_id, iid = ticket['projectId'], ticket['iid']
        own = own_merge_requests(ticket)
        mr = open_one(own, project_id, self.me() if sum(m['state'] == 'opened' for m in own) > 1 else None)
        merged = None if mr else last_merged(own)
        repo = self.repos().by_project().get(ticket['project'])
        result = {
            'key': f'{project_id}-{iid}',
            'repo': repo,
            'mr': mr,
            'merged': merged,
            'target': (mr or merged or {}).get('targetBranch'),
            'targetFrom': 'mr' if mr or merged else 'default',
            'branch': (mr or merged or {}).get('sourceBranch') or f"{iid}-{wb_git.slug(ticket['title'])}",
            'place': None,
            'folder': None,
            'worktree': None,
            'checkedOut': False,
        }
        if not repo:
            result['target'] = result['target'] or self.default_branch(project_id)
            return result

        if merged:
            since = new_work(own, self.numbered_branches(repo, iid, merged['targetBranch']))
            if since:
                result.update(merged=None, branch=since)
        elif not mr:
            result['branch'] = self.existing_branch(repo, iid) or result['branch']
        if not mr and not result['merged']:
            result['target'], result['targetFrom'] = base_of(
                [(self.started_from(repo, result['branch']), 'started'), (merged and merged['targetBranch'], 'started'),
                 (self.default_branch(project_id), 'default')],
                lambda name: wb_git.ref_exists(repo, wb_git.target_ref(repo, name)))
        branch = result['branch']
        refs = set(wb_git.git(repo, 'for-each-ref', '--format=%(refname)', f'refs/heads/{branch}',
                              f'refs/remotes/origin/{branch}', check=False).split())
        current = wb_git.current_branch(repo)
        place, folder, worktree = self.worktrees().place(repo, branch, iid, current)
        result.update(currentBranch=current, checkedOut=folder is not None, place=place, folder=folder,
                      worktree={'path': worktree, 'setup': self.worktrees().setup_state(worktree)} if worktree else None,
                      localBranch=f'refs/heads/{branch}' in refs, remoteBranch=f'refs/remotes/origin/{branch}' in refs)
        return result

    def workspace(self, project_id, iid):
        """Everything the ticket's panel shows: where its work lives, plus uncommitted files, unpushed commits and
        its chats."""
        result = self.locate(project_id, iid)
        key, repo, branch = result['key'], result['repo'], result['branch']
        folder = result['folder'] or repo
        result.update(chats=[chat.summary() for chat in self.app.chats.for_ticket(key)])
        if not repo:
            return result
        target = wb_git.target_ref(repo, result['target'])
        here = result['localBranch'] and not result['merged']
        result.update(
            uncommitted=wb_git.uncommitted_files(folder)[:200],
            unpushedCommits=self.to_push(repo, branch, target, result['remoteBranch']) if here else [],
            aheadOfTarget=wb_git.count_between(repo, target, branch) if here else 0,
        )
        return result

    @staticmethod
    def to_push(repo, branch, target, on_gitlab):
        """The branch's commits GitLab doesn't have. Merging the target in counts as the one merge, not as all the commits
        it brought: GitLab has those."""
        known = [ref for ref in (target, f'origin/{branch}' if on_gitlab else None) if ref and wb_git.ref_exists(repo, ref)]
        return wb_git.commits_not_in(repo, branch, *known)

    @staticmethod
    def me():
        try:
            return wb_gitlab.username()
        except GitLabError:
            return None

    def require_repo(self, project_id, iid):
        workspace = self.locate(project_id, iid)
        if not workspace['repo']:
            raise Conflict('No local clone of this project found. Start work once and pick its folder.')
        return workspace

    @staticmethod
    def require_checked_out(workspace):
        """Work on a ticket happens where its branch is checked out (its worktree or the clone), so there has to be one."""
        if not workspace['folder']:
            raise Conflict(f"{workspace['branch']} isn't checked out anywhere. Open its worktree (or check it out in "
                           f"your clone) first, so Claude works on the right branch.")

    def require_here(self, folder, workspace):
        """A chat stays in the folder it started in, so it can only work while the ticket's branch is checked out there."""
        self.require_checked_out(workspace)
        if same_folder(folder, workspace['folder']):
            return
        if workspace['place'] == 'clone':
            raise Conflict(f"{workspace['branch']} is in your clone right now, and this chat works in the ticket's worktree. "
                           f"Hand it back to Claude to carry on here, or start a new chat to work in your clone.")
        raise Conflict(f"This chat worked in {folder}, and {workspace['branch']} is checked out in {workspace['folder']} now. "
                       f"Start a new chat to carry on there.")

    # Branches: GitLab's default, where a ticket's branch started (its MR targets that), and the branches to start from

    @staticmethod
    def default_branch(project_id):
        try:
            return wb_gitlab.default_branch(project_id)
        except GitLabError:
            return 'main'

    def started_from(self, repo, branch):
        return self.app._load('started-from.json').get(f'{repo}|{branch}')

    def remember_start(self, repo, branch, base):
        starts = self.app._load('started-from.json')
        starts[f'{repo}|{branch}'] = base
        self.app._save('started-from.json', starts)

    def forget_start(self, repo, branch):
        starts = self.app._load('started-from.json')
        if starts.pop(f'{repo}|{branch}', None):
            self.app._save('started-from.json', starts)

    def branches_numbered(self, repo, iid):
        """{name: ref} of the branches named <iid>-… and the one a start chose (first), on this Mac (the ref used) or only in its copy of
        GitLab's."""
        chosen = self.chosen_branch(repo, iid)
        names = [f'{iid}-*', *([chosen] if chosen else [])]
        out = wb_git.git(repo, 'for-each-ref', '--format=%(refname)', *(f'refs/heads/{name}' for name in names),
                         *(f'refs/remotes/origin/{name}' for name in names), check=False)
        found = {}
        for ref in out.split():
            name = re.sub(r'^refs/(heads|remotes/origin)/', '', ref)
            if name == chosen or name.startswith(f'{iid}-'):  # git also gives <chosen>/…
                found.setdefault(name, ref)
        return {chosen: found.pop(chosen), **found} if chosen in found else found

    def existing_branch(self, repo, iid):
        return next(iter(self.branches_numbered(repo, iid)), None)

    def numbered_branches(self, repo, iid, target):
        """The ticket's branches, as new_work wants them."""
        out = {wb_git.current_branch(repo), *(worktree['branch'] for worktree in wb_git.worktree_list(repo))}
        return [{'name': name, 'checkedOut': name in out, 'ownCommitAt': wb_git.own_commit_at(repo, ref, wb_git.target_ref(repo, target))}
                for name, ref in self.branches_numbered(repo, iid).items()]

    def branches(self, project_id, iid, fetch):
        """The branches a ticket's work can start from: GitLab's (newest first), then ones only on this Mac."""
        ticket = self.ticket(project_id, iid)
        repo = self.repos().by_project().get(ticket['project'])
        if not repo:
            return {'remote': [], 'local': [], 'default': self.default_branch(project_id)}
        error = wb_git.fetch_quietly(repo) if fetch else None
        remote = wb_git.git(repo, 'for-each-ref', '--sort=-committerdate', '--format=%(refname:short)', 'refs/remotes/origin', check=False).split()
        remote = [name[len('origin/'):] for name in remote if name.startswith('origin/') and name != 'origin/HEAD']
        local = wb_git.git(repo, 'for-each-ref', '--sort=-committerdate', '--format=%(refname:short)', 'refs/heads', check=False).split()
        return {'remote': remote, 'local': [name for name in local if name not in remote],
                'default': self.default_branch(project_id), 'fetchError': error}

    # Each project's clone: the branch it's on, its recent local branches (to switch between from the ticket list) and
    # its worktrees (a branch in one is lent to the clone when picked)

    def projects(self):
        repos = self.repos().by_project()
        result = []
        for project in sorted({t['project'] for t in wb_gitlab.tickets()}):
            repo = repos.get(project)
            if not repo:
                continue
            out = wb_git.git(repo, 'for-each-ref', '--sort=-committerdate', '--count=40', '--format=%(refname:short)', 'refs/heads', check=False)
            result.append({'project': project, 'repo': repo, 'current': wb_git.current_branch(repo), 'branches': out.split(),
                           'worktrees': wb_git.worktree_list(repo)})
        return result

    def checkout(self, body):
        repo = self.repos().by_project().get(body.get('project') or '')
        branch = body.get('branch') or ''
        if not repo:
            raise Conflict('No local clone of that project.')
        if not wb_git.ref_exists(repo, f'refs/heads/{branch}'):
            raise Conflict(f'There is no local branch {branch}.')
        holder = next((w['path'] for w in wb_git.worktree_list(repo) if w['branch'] == branch), None)
        if holder:
            self.worktrees().lend(repo, holder, branch)
            return {'ok': True, 'lent': True}
        self.worktrees().switch_to(repo, branch, '')
        return {'ok': True}

    # Starting work

    def remember_clone(self, ticket, repo):
        """The folder, once it's a clone of the ticket's project; it's found from now on."""
        if not repo or not wb_git.is_repo(repo):
            raise Conflict('Pick the folder of a local clone of this project.')
        project = wb_git.remote_project(repo, wb_gitlab.host())
        if project != ticket['project']:
            raise Conflict(f"{repo} is a clone of {project or 'something else'}, not {ticket['project']}.")
        self.repos().remember(repo)
        return repo

    def start(self, body):
        """Creates the ticket's branch (or picks up the one on GitLab) in its own worktree, or in the clone when
        body['where'] is 'clone', and starts Claude on it when there's a first message. In a new worktree that message
        waits for the clone's setup command."""
        project_id, iid = int(body['projectId']), int(body['iid'])
        ticket = self.ticket(project_id, iid)
        repo = self.remember_clone(ticket, (body.get('repo') or '').strip() or self.repos().by_project().get(ticket['project']))

        branch = body['branch'].strip()
        base = (body.get('base') or '').strip()
        where = 'clone' if body.get('where') == 'clone' else 'worktree'
        if not wb_git.is_valid_branch_name(repo, branch):
            raise Conflict(f'"{branch}" is not a valid branch name.')
        is_new = not wb_git.ref_exists(repo, f'refs/heads/{branch}') and not wb_git.ref_exists(repo, f'refs/remotes/origin/{branch}')
        created = False
        worktrees = self.worktrees()
        if where == 'clone':
            worktrees.switch_to(repo, branch, base)
            folder = repo
        else:
            if wb_git.current_branch(repo) == branch:
                raise Conflict(f'{branch} is checked out in your clone. Work on it there, or switch the clone to another branch first.')
            folder, created = worktrees.open(repo, iid, branch, base)
        if is_new and base:
            self.remember_start(repo, branch, base[len('origin/'):] if base.startswith('origin/') else base)

        chat = None
        prompt = (body.get('prompt') or '').strip()
        if prompt or self.app.images.clean(body.get('images')):
            chat = self.app.chats.create(f'{project_id}-{iid}', folder, f"#{iid} {ticket['title']}", body.get('mode', 'auto'),
                                         facts=ticket_context(self.app, ticket, {'branch': branch, 'place': where, 'repo': repo}))
        first_message = (lambda: self.app.deliver(chat, {'text': prompt, 'images': body.get('images'), 'refs': body.get('refs')}, 'start')) if chat else None
        if created:
            worktrees.set_up(repo, ticket['project'], folder, first_message)
        elif first_message:
            first_message()
        return {'chatId': chat.id if chat else None}

    def switch(self, body):
        workspace = self.require_repo(int(body['projectId']), int(body['iid']))
        self.worktrees().switch_to(workspace['repo'], workspace['branch'], f"origin/{workspace['target']}")
        return {'ok': True}

    def open_worktree(self, body):
        """Puts the ticket's branch in its worktree (worktrees does the moving, and remembers what to lend back)."""
        project_id, iid = int(body['projectId']), int(body['iid'])
        return self.worktrees().open_for(self.require_repo(project_id, iid), iid, self.ticket(project_id, iid)['project'])

    def lend_worktree(self, body):
        return self.worktrees().lend_for(self.require_repo(int(body['projectId']), int(body['iid'])))

    # A ticket's chats

    def new_chat(self, body):
        project_id, iid = int(body['projectId']), int(body['iid'])
        ticket = self.ticket(project_id, iid)
        workspace = self.require_repo(project_id, iid)
        self.require_checked_out(workspace)
        chat = self.app.chats.create(workspace['key'], workspace['folder'], f"#{iid} {ticket['title']}", body.get('mode', 'auto'),
                                     facts=ticket_context(self.app, ticket, workspace))
        self.app.deliver(chat, body)
        return {'chatId': chat.id}

    def ticket_chat(self, ticket, workspace, chat_id):
        """The chat to send review work to: the one open on the page when it works in the branch's folder, else the
        ticket's first one there, else a new one."""
        key = workspace['key']
        chats = self.app.chats
        chat = chats.get(chat_id or '')
        if not chat or chat.meta.get('ticket') != key or not same_folder(chat.meta['cwd'], workspace['folder']):
            found = [c for c in chats.for_ticket(key) if same_folder(c.meta['cwd'], workspace['folder'])]
            chat = found[0] if found else chats.create(key, workspace['folder'], f"#{ticket['iid']} {ticket['title']}",
                                                       facts=ticket_context(self.app, ticket, workspace))
        return chat


def clean_description(text):
    """A ticket's description for Claude: images become [image: name] (it can't see them), long links (Outlook's
    'safe links' in forwarded emails) shrink to their site, and runs of blank lines collapse."""
    text = re.sub(r'!\[([^\]]*)\]\([^)]*\)', lambda m: f'[image: {m.group(1) or "image"}]', text)
    text = re.sub(r'https?://[^\s)\]>]{100,}', lambda m: urlparse(m.group(0)).netloc + '/…', text)
    return re.sub(r'\n{3,}', '\n\n', text).strip()


def ticket_context(app, ticket, workspace):
    """What a ticket's chat knows from the start, so the first message can be short or empty. Modules may add to it
    through the ticket.context slot (fill(ticket, workspace) → text, '' for nothing)."""
    description = clean_description(ticket.get('description') or '') or '(no description)'
    if len(description) > TICKET_CONTEXT_LIMIT:
        description = description[:TICKET_CONTEXT_LIMIT] + '\n… (cut short; it is on GitLab in full)'
    related = '\n\n'.join(text for text in app.slots.call('ticket.context', ticket, workspace) if text)
    return (f"This chat is about GitLab ticket #{ticket['iid']} in {ticket['project']}: {ticket['title']}\n"
            f"Ticket: {ticket['webUrl']}\nThe branch {workspace['branch']} is checked out in the working directory.\n"
            + (f"The working directory is a git worktree of {workspace['repo']}, made for this ticket: files git ignores "
               f"(build output, fetched packages) aren't here unless the user's setup put them here.\n"
               if workspace['place'] == 'worktree' else '') +
            f"The ticket's description:\n{description}" + (f'\n\n{related}' if related else ''))


# Skills only ticket chats have: /handle-ticket hands Claude the whole ticket.
PLUGIN = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'plugin')

TICKET_TOLD = """Work on the branch that's checked out and stay on it. Don't commit or push unless asked: the user commits,
pushes and opens the merge request from Workbench."""


def fills(app):
    def check_send(chat):
        if not chat.meta.get('ticket'):
            return
        project_id, iid = (int(part) for part in chat.meta['ticket'].split('-'))
        tickets = the_tickets(app)
        tickets.require_here(chat.meta['cwd'], tickets.require_repo(project_id, iid))

    return {'chat.scopes': lambda: {'ticket': {
        'label': 'Ticket', 'purpose': "Works on one ticket, on the ticket's branch in its own worktree (or in your clone).",
        'access': 'edits', 'accessNote': "Changes files in the ticket's worktree (or your clone), asking as the permission mode says.",
        'runsIn': "The ticket's worktree, or your clone", 'told': TICKET_TOLD,
        'facts': "the ticket's number, title, link, branch and description, and its related tickets and merge requests",
        'check_send': check_send, 'gitlab': 'mrs', 'plugins': [PLUGIN]}},
        'dashboard.attention': mr_attention}


# What on an open MR needs you on the Dashboard: (words, tone).
MR_TROUBLE = {'conflict': ('has merge conflicts', 'bad'), 'need_rebase': ('needs a rebase', 'bad'),
              'requested_changes': ('has changes requested', 'bad')}


def mr_attention(tickets):
    """For the Dashboard: each ticket whose open MR's pipeline failed, has conflicts, needs a rebase or has changes
    requested."""
    found = []
    for ticket in tickets:
        mr = next((m for m in ticket['mergeRequests'] if m['state'] == 'opened'), None)
        if not mr:
            continue
        trouble = MR_TROUBLE.get(mr.get('mergeStatus'))
        if trouble:
            what, kind = f"!{mr['iid']} {trouble[0]}", 'mr'
        elif mr['pipeline'] == 'failed':
            what, kind = f"Pipeline failed on !{mr['iid']}", 'pipeline'
        else:
            continue
        found.append({'kind': kind, 'ticket': f"{ticket['projectId']}-{ticket['iid']}", 'title': ticket['title'],
                      'what': what, 'mark': '✕', 'tone': 'bad', 'link': {'href': mr['webUrl'], 'label': f"Open !{mr['iid']}"}})
    return found


_made = []


def the_tickets(app):
    """The one Tickets of this server (this file is loaded once per start)."""
    if not _made:
        _made.append(Tickets(app))
    return _made[0]


def service(app):
    return the_tickets(app)


def routes(app):
    tickets = the_tickets(app)
    return {
        'GET /api/tickets': lambda query: wb_gitlab.tickets(query.get('refresh') == '1'),
        'GET /api/projects': lambda query: tickets.projects(),
        'GET /api/workspace': lambda query: tickets.workspace(*ticket_ids(query)),
        'GET /api/branches': lambda query: tickets.branches(*ticket_ids(query), query.get('fetch') == '1'),
        'GET /api/ticket-description': lambda query: wb_gitlab.ticket_description_html(*ticket_ids(query)),
        'POST /api/start': tickets.start,
        'POST /api/switch': tickets.switch,
        'POST /api/checkout': tickets.checkout,
        'POST /api/chat/new': tickets.new_chat,
        'POST /api/worktree/open': tickets.open_worktree,
        'POST /api/worktree/lend': tickets.lend_worktree,
    }
