#!/usr/bin/env python3
"""Workbench: a local app for working through your GitLab tickets with Claude. Tickets, branches, the diff with
line comments, the Claude chat itself, and creating the merge request.

  workbench.py serve <port> <data folder>

Started with Workbench.app (or the workbench script beside it) and stopped with the page's ⏻ button. It runs apart from any editor or
Claude session, so chats keep going whatever else is open. It only answers this computer (127.0.0.1), checks the
Host header against DNS rebinding, and takes changes (POST) only with the X-Workbench header, which another
website's page can't send.
"""

import hashlib
import json
import os
import re
import shutil
import signal
import subprocess
import sys
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import parse_qs, urlparse

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

import wb_compare  # noqa: E402
import wb_git  # noqa: E402
import wb_general  # noqa: E402
import wb_images  # noqa: E402
import wb_setup  # noqa: E402
import wb_gitlab  # noqa: E402
import wb_skills  # noqa: E402
import wb_agents  # noqa: E402
import wb_control  # noqa: E402
import wb_office  # noqa: E402
import wb_scopes  # noqa: E402
import wb_testing  # noqa: E402
import wb_usage  # noqa: E402
import wb_trace  # noqa: E402
import wb_worktrees  # noqa: E402
import wb_branch  # noqa: E402
import wb_context  # noqa: E402
import wb_lessons  # noqa: E402
import wb_loose  # noqa: E402
import wb_flow  # noqa: E402
import wb_ticket_cost  # noqa: E402
import wb_search  # noqa: E402
import wb_mentions  # noqa: E402
from datetime import date, datetime, time as dtime  # noqa: E402
from wb_chats import PERMISSION_MODES, ChatManager  # noqa: E402
from wb_git import GitError  # noqa: E402
from wb_gitlab import GitLabError  # noqa: E402
from wb_reviews import Reviews  # noqa: E402
from wb_shared import NUMBER, Conflict, NotFound, find_claude, one_shot, ticket_ids  # noqa: E402

VERSION = 3
# Modules that bring their own routes: each has routes(app), returning {'GET /api/x': handler(query), 'POST /api/y':
# handler(body)}, so a feature lives in its own file without growing the handler below.
FEATURE_MODULES = (wb_branch, wb_lessons, wb_loose, wb_flow, wb_ticket_cost, wb_search, wb_mentions, wb_control)
WEB_FOLDER = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), 'web')
STATIC_TYPES = {'.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8',
                '.js': 'text/javascript; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png',
                '.webmanifest': 'application/manifest+json'}
OFFICE_FILE = re.compile(r'^/office/(?:[a-z0-9_-]+/)*[a-z0-9_.-]+$')
DEFAULT_ROOTS = ('~/Development/Repositories', '~/Development', '~/Projects', '~/Code')
TEMP_FOLDERS = ('/tmp/', '/private/tmp/', '/var/folders/', '/private/var/folders/')
REPO_CACHE_SECONDS = 300
DRAFT_DIFF_LIMIT = 60000
COMMIT_DIFF_LIMIT = 30000
TICKET_CONTEXT_LIMIT = 8000
TICKET_LINE = re.compile(r'^(TITLE|LABELS):[ \t]*(.*)$', re.MULTILINE)
UPLOAD_TYPES = {'.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif', '.webp': 'image/webp',
                '.bmp': 'image/bmp', '.pdf': 'application/pdf', '.mp4': 'video/mp4', '.mov': 'video/quicktime'}
DEFAULT_MR_FORMAT = """Related to #<iid>

- <One short line per change a reviewer should know about.>

How to test: see #<iid>."""


class App:
    def __init__(self, data):
        self.data = data
        self.reviews = Reviews(os.path.join(data, 'reviews'))
        self.images = wb_images.Images(os.path.join(data, 'images'))
        self.chats = ChatManager(os.path.join(data, 'chats'), find_claude, self.on_assistant_text,
                                 lambda: self.config().get('scopeTexts', {}))
        self.repo_cache = {'at': 0.0, 'value': {}}
        self.worktree_cache = {'at': 0.0, 'value': {}}
        self.repo_lock = threading.Lock()
        self.tracker = wb_agents.Tracker()
        self.traces = wb_trace.Traces()
        self.office = wb_office.Feed()
        self.usage = wb_usage.Usage()
        self.started_at = time.time()
        self.detected_host = None
        wb_gitlab.set_host(self.gitlab_host())

    def on_assistant_text(self, chat, text):
        if chat.meta.get('ticket'):
            self.reviews.apply_replies(chat.meta['ticket'], text)
            self.reviews.apply_suggestions(chat.meta['ticket'], text, chat.meta['cwd'])

    # Settings: the folders whose sub-folders are your clones, plus clones picked by hand

    def config(self):
        try:
            with open(os.path.join(self.data, 'config.json'), encoding='utf-8') as file:
                config = json.load(file)
        except (OSError, ValueError):
            config = {}
        if 'roots' not in config:
            config['roots'] = [r for r in DEFAULT_ROOTS if os.path.isdir(os.path.expanduser(r))][:1]
        config.setdefault('repos', [])
        return config

    def gitlab_host(self, config=None):
        """The GitLab server: chosen in Settings, else worked out from glab's sign-ins and your clones' remotes."""
        chosen = (config or self.config()).get('gitlabHost')
        if chosen:
            return chosen
        if not self.detected_host:
            self.detected_host = wb_setup.detect_gitlab_host((config or self.config())['roots'])
        return self.detected_host

    def general_folder(self):
        config = self.config()
        return wb_general.folder(config['roots'], self.repos_by_project().values(), config.get('generalFolder', ''))

    def settings(self):
        """Everything the Settings window shows, with what each setting falls back to when left on automatic."""
        config = self.config()
        return {**config, 'home': os.path.expanduser('~'), 'generalFolderNow': self.general_folder(),
                'gitlabHostNow': self.gitlab_host(config),
                'gitlabHostDetected': self.detected_host or wb_setup.detect_gitlab_host(config['roots']),
                'gitlabHosts': wb_setup.glab_hosts()}

    def setup_check(self):
        """The checklist of what Workbench needs on this Mac (a few quick calls, so only when Settings asks)."""
        try:
            glab = wb_gitlab.glab_program()
        except GitLabError:
            glab = None
        try:
            claude = find_claude()
        except Conflict:
            claude = None
        return {'checks': wb_setup.checklist(claude, glab, wb_gitlab.host(), self.repos_by_project(), self.general_folder())}

    def reveal(self, body):
        """Opens one of Workbench's own folders in Finder (only those: the page can't open anything else)."""
        path = os.path.realpath(os.path.expanduser(body.get('path') or ''))
        config = self.config()
        known = {wb_control.ROOT, os.path.realpath(self.data), self.general_folder(), os.path.expanduser('~/.claude/projects'),
                 *(os.path.expanduser(r) for r in config['roots']), *self.repos_by_project().values(),
                 *self.worktrees_by_project()}
        if path not in {os.path.realpath(p) for p in known} or not os.path.isdir(path):
            raise NotFound("That isn't one of Workbench's folders.")
        wb_setup.reveal(path)
        return {'ok': True}

    def save_config(self, changes):
        config = self.config()
        if 'roots' in changes:
            roots = [r.strip() for r in changes['roots'] if r.strip()]
            missing = [r for r in roots if not os.path.isdir(os.path.expanduser(r))]
            if missing:
                raise Conflict(f"These folders don't exist: {', '.join(missing)}")
            config['roots'] = roots
            self.detected_host = None
        if 'repos' in changes:
            config['repos'] = changes['repos']
        if 'generalFolder' in changes:
            chosen = (changes['generalFolder'] or '').strip()
            if chosen and not os.path.isdir(os.path.expanduser(chosen)):
                raise Conflict(f"{chosen} doesn't exist.")
            config['generalFolder'] = chosen
        if 'gitlabHost' in changes:
            host = (changes['gitlabHost'] or '').strip().removeprefix('https://').removeprefix('http://').rstrip('/')
            if host and not wb_setup.valid_host(host):
                raise Conflict(f"{host} isn't a server name, like gitlab.example.com.")
            config['gitlabHost'] = host
        if 'hiddenAgents' in changes:
            config['hiddenAgents'] = sorted(set(changes['hiddenAgents']))
        if 'worktreeSetup' in changes:
            config['worktreeSetup'] = {project: {'copy': [p.strip() for p in setup.get('copy', []) if p.strip()],
                                                 'setup': (setup.get('setup') or '').strip()}
                                       for project, setup in changes['worktreeSetup'].items()}
        with open(os.path.join(self.data, 'config.json'), 'w', encoding='utf-8') as file:
            json.dump(config, file, indent=1)
        self.repo_cache['at'] = 0.0
        self.worktree_cache['at'] = 0.0
        wb_gitlab.set_host(self.gitlab_host(config))
        return {**config, 'projects': self.repos_by_project()}

    # Local repos

    def remember_repo(self, path):
        config = self.config()
        if path not in config['repos']:
            self.save_config({'repos': config['repos'] + [path]})

    def repos_by_project(self):
        """GitLab project path -> local clone, from the sub-folders of your folders and clones picked by hand."""
        with self.repo_lock:
            if time.time() - self.repo_cache['at'] < REPO_CACHE_SECONDS:
                return self.repo_cache['value']
            config = self.config()
            candidates = list(config['repos'])
            for root in config['roots']:
                root = os.path.expanduser(root)
                try:
                    candidates += [os.path.join(root, name) for name in sorted(os.listdir(root))]
                except OSError:
                    pass
            found = {}
            for path in candidates:
                if os.path.exists(os.path.join(path, '.git')):
                    project = wb_git.remote_project(path, wb_gitlab.host())
                    if project and project not in found:
                        found[project] = path
            self.repo_cache.update(at=time.time(), value=found)
            return found

    def worktrees_by_project(self):
        """Worktree folder -> the GitLab project of its clone, for every clone's worktrees (yours or Workbench's)."""
        with self.repo_lock:
            if time.time() - self.worktree_cache['at'] < REPO_CACHE_SECONDS:
                return self.worktree_cache['value']
        found = {w['path']: project for project, repo in self.repos_by_project().items() for w in wb_worktrees.listing(repo)}
        with self.repo_lock:
            self.worktree_cache.update(at=time.time(), value=found)
        return found

    def folders_by_project(self):
        """Every folder work on a project happens in (its clone and its worktrees) -> the project."""
        return {**{path: project for project, path in self.repos_by_project().items()}, **self.worktrees_by_project()}

    # Tickets and their branch

    def ticket(self, project_id, iid):
        ticket = wb_gitlab.cached_ticket(project_id, iid)
        if not ticket:
            raise NotFound('That ticket is not open and assigned to you.')
        return ticket

    def locate(self, project_id, iid):
        """Where a ticket's work lives: its clone, branch and target, and the folder its branch is checked out in (its
        worktree, the clone, or none: `place`). A few quick git calls; every request about a ticket starts here.
        workspace() adds what only the panel shows."""
        ticket = self.ticket(project_id, iid)
        mr = next((m for m in ticket['mergeRequests'] if m['state'] == 'opened'), None)
        repo = self.repos_by_project().get(ticket['project'])
        result = {
            'key': f'{project_id}-{iid}',
            'repo': repo,
            'mr': mr,
            'target': mr['targetBranch'] if mr else None,
            'branch': mr['sourceBranch'] if mr else f"{iid}-{wb_git.slug(ticket['title'])}",
            'place': None,
            'folder': None,
            'worktree': None,
            'checkedOut': False,
        }
        if not repo:
            result['target'] = result['target'] or self.default_branch(project_id)
            return result

        if not mr:
            result['branch'] = self.existing_branch(repo, iid) or result['branch']
            result['target'] = self.started_from(repo, result['branch']) or self.default_branch(project_id)
        branch = result['branch']
        refs = set(wb_git.git(repo, 'for-each-ref', '--format=%(refname)', f'refs/heads/{branch}',
                              f'refs/remotes/origin/{branch}', check=False).split())
        current = wb_git.current_branch(repo)
        place, folder, worktree = wb_worktrees.place_of(repo, branch, self.worktree_path(repo, iid), current)
        merged = any(m['state'] == 'merged' and m['sourceBranch'] == branch for m in ticket['mergeRequests'])
        result.update(mergedBranch=merged, currentBranch=current, checkedOut=folder is not None, place=place, folder=folder,
                      worktree={'path': worktree, 'setup': wb_worktrees.setup_state(worktree)} if worktree else None,
                      localBranch=f'refs/heads/{branch}' in refs, remoteBranch=f'refs/remotes/origin/{branch}' in refs)
        return result

    def worktree_path(self, repo, iid):
        return wb_worktrees.path_for(self.config()['roots'], repo, iid)

    def workspace(self, project_id, iid):
        """Everything the ticket's panel shows: where its work lives, plus uncommitted files, unpushed commits, its
        chats and the repo's skills."""
        result = self.locate(project_id, iid)
        key, repo, branch = result['key'], result['repo'], result['branch']
        folder = result['folder'] or repo
        result.update(chats=[chat.summary() for chat in self.chats.for_ticket(key)])
        if not repo:
            return result
        since = f'origin/{branch}' if result['remoteBranch'] else self.target_ref(repo, result['target'])
        result.update(
            uncommitted=wb_git.uncommitted_files(folder)[:200],
            unpushedCommits=wb_git.commits_between(repo, since, branch) if result['localBranch'] else [],
            aheadOfTarget=wb_git.count_between(repo, self.target_ref(repo, result['target']), branch) if result['localBranch'] else 0,
            skills=wb_skills.skills_for(folder),
        )
        return result

    # Branches: GitLab's default, where a ticket's branch started (its MR targets that), and the branches to start from

    @staticmethod
    def default_branch(project_id):
        try:
            return wb_gitlab.default_branch(project_id)
        except GitLabError:
            return 'main'

    def _load(self, name):
        try:
            with open(os.path.join(self.data, name), encoding='utf-8') as file:
                return json.load(file)
        except (OSError, ValueError):
            return {}

    def _save(self, name, value):
        with open(os.path.join(self.data, name), 'w', encoding='utf-8') as file:
            json.dump(value, file, indent=1)

    def started_from(self, repo, branch):
        return self._load('started-from.json').get(f'{repo}|{branch}')

    def remember_start(self, repo, branch, base):
        starts = self._load('started-from.json')
        starts[f'{repo}|{branch}'] = base
        self._save('started-from.json', starts)

    def branches(self, project_id, iid, fetch):
        """The branches a ticket's work can start from: GitLab's (newest first), then ones only on this Mac."""
        ticket = self.ticket(project_id, iid)
        repo = self.repos_by_project().get(ticket['project'])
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
        repos = self.repos_by_project()
        result = []
        for project in sorted({t['project'] for t in wb_gitlab.tickets()}):
            repo = repos.get(project)
            if not repo:
                continue
            out = wb_git.git(repo, 'for-each-ref', '--sort=-committerdate', '--count=40', '--format=%(refname:short)', 'refs/heads', check=False)
            result.append({'project': project, 'repo': repo, 'current': wb_git.current_branch(repo), 'branches': out.split(),
                           'worktrees': wb_worktrees.listing(repo)})
        return result

    def checkout(self, body):
        repo = self.repos_by_project().get(body.get('project') or '')
        branch = body.get('branch') or ''
        if not repo:
            raise Conflict('No local clone of that project.')
        if not wb_git.ref_exists(repo, f'refs/heads/{branch}'):
            raise Conflict(f'There is no local branch {branch}.')
        holder = next((w['path'] for w in wb_worktrees.listing(repo) if w['branch'] == branch), None)
        if holder:
            self.lend_branch(repo, holder, branch)
            return {'ok': True, 'lent': True}
        self.switch_to(repo, branch, '')
        return {'ok': True}

    # GitLab's comment threads on the ticket's MR, and more of a file's lines for the diff

    def mr_threads(self, project_id, iid):
        workspace = self.require_repo(project_id, iid)
        mr = workspace['mr']
        if not mr:
            return {'threads': []}
        threads = wb_gitlab.mr_discussions(mr['projectId'], mr['iid'])
        repo = workspace['repo']
        for thread in threads:
            thread['webUrl'] = f"{mr['webUrl']}#note_{thread['noteId']}"
            thread['lineText'] = None
            if thread['path'] and thread['line'] and thread['sha'] and wb_git.ref_exists(repo, thread['sha']):
                thread['lineText'] = wb_git.file_line(repo, thread['sha'], thread['path'], thread['line'])
        return {'threads': threads, 'mrIid': mr['iid']}

    # Answering on GitLab: posted as you, only from Workbench's buttons. Claude may draft a reply's text for you to edit;
    # it never posts.

    def open_mr(self, body):
        project_id, iid = ticket_ids(body)
        workspace = self.require_repo(project_id, iid)
        if not workspace['mr']:
            raise Conflict('This ticket has no open MR.')
        return workspace, workspace['mr']

    def gitlab_reply(self, body):
        _, mr = self.open_mr(body)
        text = (body.get('body') or '').strip()
        if not text:
            raise Conflict('Write a reply first.')
        wb_gitlab.reply_to_thread(mr['projectId'], mr['iid'], body.get('thread') or '', text)
        if body.get('resolve'):
            wb_gitlab.resolve_thread(mr['projectId'], mr['iid'], body.get('thread') or '', True)
        return {'ok': True}

    def gitlab_resolve(self, body):
        _, mr = self.open_mr(body)
        wb_gitlab.resolve_thread(mr['projectId'], mr['iid'], body.get('thread') or '', bool(body.get('resolved')))
        return {'ok': True}

    def gitlab_comment(self, body):
        _, mr = self.open_mr(body)
        text = (body.get('body') or '').strip()
        if not text:
            raise Conflict('Write a comment first.')
        wb_gitlab.start_thread(mr['projectId'], mr['iid'], text, body.get('position'))
        return {'ok': True}

    def gitlab_draft_reply(self, body):
        """Text for your reply on a GitLab thread, from one small request with no tools, for you to edit and post."""
        project_id, iid = ticket_ids(body)
        workspace, _ = self.open_mr(body)
        thread = next((t for t in self.mr_threads(project_id, iid)['threads'] if t['id'] == body.get('thread')), None)
        if not thread:
            raise NotFound('That thread is no longer on the MR.')
        notes = '\n\n'.join(f"{n['author']}{' (me)' if n['mine'] else ''}: {n['body']}" for n in thread['notes'])
        answers = self.reviews.load(workspace['key']).get('gitlab', {}).get(thread['short']) or []
        where = f"on {thread['path']} line {thread['line']}" if thread['path'] else 'on the merge request as a whole'
        prompt = (
            "Draft my reply to a colleague's code review thread on my merge request. Write as me, in the first person: "
            "short, friendly and to the point, in Markdown, in the reviewer's language. Don't promise anything the notes "
            "below don't support.\n\n"
            f"The thread, {where}:\n"
            + (f"```\n{thread['lineText']}\n```\n" if thread.get('lineText') else '')
            + f"{notes}\n\n"
            + (''.join(f"What my assistant did about it: {a.get('verdict', '')} — {a.get('body', '')}\n" for a in answers) + '\n' if answers else '')
            + (f"What I want to say: {body['hint'].strip()}\n\n" if (body.get('hint') or '').strip() else '')
            + (f"My draft so far, to improve: {body['draft'].strip()}\n\n" if (body.get('draft') or '').strip() else '')
            + 'Reply with the text of my reply only: no preamble, no quotes.'
        )
        return {'body': one_shot(prompt, workspace['folder'] or workspace['repo'], 'sonnet', 'the reply')}

    @staticmethod
    def existing_branch(repo, iid):
        out = wb_git.git(repo, 'for-each-ref', '--format=%(refname:short)', f'refs/heads/{iid}-*', f'refs/remotes/origin/{iid}-*', check=False)
        names = [name[len('origin/'):] if name.startswith('origin/') else name for name in out.split()]
        return names[0] if names else None

    @staticmethod
    def target_ref(repo, target):
        return wb_compare.target_ref(repo, target)

    def require_repo(self, project_id, iid):
        workspace = self.locate(project_id, iid)
        if not workspace['repo']:
            raise Conflict('No local clone of this project found. Start work once and pick its folder.')
        return workspace

    @staticmethod
    def head_ref(workspace):
        return wb_compare.head_ref(workspace)

    # Changes

    def changes(self, project_id, iid, query):
        workspace = self.require_repo(project_id, iid)
        review = self.reviews.load(workspace['key'])
        return wb_compare.compare(workspace, review, query.get('view') or 'all', query.get('from'), query.get('to'),
                                  query.get('fingerprint') == '1')

    def change_review(self, body):
        """A change to your review (a comment, a reply, a file marked reviewed). Marking a file reviewed keeps that
        version of it in git, so what changed since can always be shown."""
        project_id, iid = ticket_ids(body)
        key = f'{project_id}-{iid}'
        if body.get('action') == 'approve':
            workspace = self.require_repo(project_id, iid)
            wb_compare.pin_review(workspace['repo'], key, body.get('path') or '', body.get('version'))
            body['base'] = self.target_base(workspace)
        elif body.get('action') == 'unapprove':
            workspace = self.require_repo(project_id, iid)
            for path in (body.get('path'), body.get('oldPath')):
                if path:
                    wb_compare.unpin_review(workspace['repo'], key, path)
        return self.reviews.change(key, body['action'], body)

    def target_base(self, workspace):
        """Where the branch meets its target now, kept with a review so the target's later changes can be told apart."""
        head = self.head_ref(workspace)
        return wb_git.merge_base(workspace['repo'], self.target_ref(workspace['repo'], workspace['target']), head) if head else None

    def review_states(self, only=None):
        """For each ticket with an open MR (or just the `only` one): 'approved' when you've marked every changed file
        reviewed as it is now and no review comment is open, 'awaiting' when that's also all pushed and the MR isn't a
        draft (it's with your colleagues). What's still to do for 'approved' comes along as `left`."""
        states = {}
        for ticket in self.loaded_tickets():
            mr = next((m for m in ticket['mergeRequests'] if m['state'] == 'opened'), None)
            key = f"{ticket['projectId']}-{ticket['iid']}"
            if not mr or (only and key != only):
                continue
            try:
                found = self.changes(ticket['projectId'], ticket['iid'], {'view': 'all'})
            except (Conflict, NotFound, wb_git.GitError):
                continue
            review = self.reviews.load(key)
            approved = review.get('approved') or {}
            files = found['files']
            if not files or any(not wb_compare.approval_of(approved, f) or f.get('reviewedVersion', f['nowVersion']) != f['nowVersion'] for f in files):
                continue
            if any(t['status'] in ('open', 'draft') for t in review['threads']):
                continue
            unpushed = sum(1 for f in files if f['unpushed'])
            left = ([f"push {unpushed} file{'s' if unpushed != 1 else ''}"] if unpushed else []) + (['mark the MR ready'] if mr['draft'] else [])
            states[key] = {'state': 'approved', 'left': left} if left else {'state': 'awaiting'}
        return states

    # Starting work

    def start(self, body):
        """Creates the ticket's branch (or picks up the one on GitLab) in its own worktree, or in the clone when
        body['where'] is 'clone', and starts Claude on it when there's a first message. In a new worktree that message
        waits for the clone's setup command."""
        project_id, iid = int(body['projectId']), int(body['iid'])
        ticket = self.ticket(project_id, iid)
        repo = (body.get('repo') or '').strip() or self.repos_by_project().get(ticket['project'])
        if not repo or not wb_git.is_repo(repo):
            raise Conflict('Pick the folder of a local clone of this project.')
        project = wb_git.remote_project(repo, wb_gitlab.host())
        if project != ticket['project']:
            raise Conflict(f"{repo} is a clone of {project or 'something else'}, not {ticket['project']}.")
        self.remember_repo(repo)

        branch = body['branch'].strip()
        base = (body.get('base') or '').strip()
        where = 'clone' if body.get('where') == 'clone' else 'worktree'
        if not wb_git.is_valid_branch_name(repo, branch):
            raise Conflict(f'"{branch}" is not a valid branch name.')
        is_new = not wb_git.ref_exists(repo, f'refs/heads/{branch}') and not wb_git.ref_exists(repo, f'refs/remotes/origin/{branch}')
        created = False
        if where == 'clone':
            self.switch_to(repo, branch, base)
            folder = repo
        else:
            if wb_git.current_branch(repo) == branch:
                raise Conflict(f'{branch} is checked out in your clone. Work on it there, or switch the clone to another branch first.')
            folder, created = self.open_worktree(repo, iid, branch, base)
        if is_new and base:
            self.remember_start(repo, branch, base[len('origin/'):] if base.startswith('origin/') else base)

        chat = None
        prompt = (body.get('prompt') or '').strip()
        if prompt or wb_images.Images.clean(body.get('images')):
            chat = self.chats.create(f'{project_id}-{iid}', folder, f"#{iid} {ticket['title']}", body.get('mode', 'default'),
                                     facts=ticket_context(ticket, {'branch': branch, 'place': where, 'repo': repo}))
        first_message = (lambda: self.deliver(chat, {'text': prompt, 'images': body.get('images'), 'refs': body.get('refs')}, 'start')) if chat else None
        if created:
            self.set_up_worktree(repo, ticket['project'], folder, first_message)
        elif first_message:
            first_message()
        return {'chatId': chat.id if chat else None}

    def require_checked_out(self, workspace):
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

    def require_quiet(self, folder, name):
        """A branch can only move out of a folder when Claude isn't working there and nothing there is uncommitted."""
        busy = [chat for chat in self.chats.chats.values()
                if same_folder(chat.meta['cwd'], folder) and chat.state in ('working', 'starting')]
        if busy:
            raise Conflict(f"Claude is working in {name} ({busy[0].meta['title']}). Stop it or let it finish first.")
        dirty = wb_git.uncommitted_files(folder)
        if dirty:
            raise Conflict(f'{name[0].upper()}{name[1:]} has uncommitted changes. Commit or stash them first.', dirty[:30])

    def fetch_for(self, repo, branch, base):
        """Fetches what starting on the branch needs: the base it starts from, and the branch itself when it isn't here."""
        target_branch = base[len('origin/'):] if base.startswith('origin/') else None
        wb_git.fetch_quietly(repo, *([target_branch] if target_branch else []))
        if not wb_git.ref_exists(repo, f'refs/heads/{branch}'):
            wb_git.fetch_quietly(repo, branch)
        if not wb_git.ref_exists(repo, f'refs/heads/{branch}') and not wb_git.ref_exists(repo, f'refs/remotes/origin/{branch}') \
                and not wb_git.ref_exists(repo, base):
            raise Conflict(f'Can\'t find {base} to start the branch from.')

    def switch_to(self, repo, branch, base):
        if wb_git.current_branch(repo) == branch:
            return
        holder = next((w['path'] for w in wb_worktrees.listing(repo) if w['branch'] == branch), None)
        if holder:
            raise Conflict(f'{branch} is checked out in its worktree ({holder}). Use "Try it in my clone" to move it here.')
        self.require_quiet(repo, f"this clone ({wb_git.current_branch(repo) or 'a detached HEAD'})")
        self.fetch_for(repo, branch, base)
        if wb_git.ref_exists(repo, f'refs/heads/{branch}'):
            wb_git.git(repo, 'switch', branch)
        elif wb_git.ref_exists(repo, f'refs/remotes/origin/{branch}'):
            wb_git.git(repo, 'switch', '--track', '-c', branch, f'origin/{branch}')
        else:
            wb_git.git(repo, 'switch', '--no-track', '-c', branch, base)

    def switch(self, body):
        workspace = self.require_repo(int(body['projectId']), int(body['iid']))
        self.switch_to(workspace['repo'], workspace['branch'], f"origin/{workspace['target']}")
        return {'ok': True}

    # Tickets' worktrees (wb_worktrees): opening one, lending its branch to the clone and back, removing it

    def open_worktree(self, repo, iid, branch, base):
        """The ticket's worktree with the branch checked out: the one it has (checked out again if it was lent out), or
        a new one. Returns (its folder, whether it's new)."""
        path = self.worktree_path(repo, iid)
        mine = next((w for w in wb_worktrees.listing(repo) if w['path'] == path), None)
        if mine:
            if mine['branch'] not in (None, branch):
                raise Conflict(f"{path} has {mine['branch']} checked out, not {branch}.")
            if mine['branch'] is None:
                wb_worktrees.attach(path, branch)
            return path, False
        if os.path.exists(path):
            raise Conflict(f'{path} is in the way of the ticket\'s worktree: move or delete it first.')
        self.fetch_for(repo, branch, base)
        wb_worktrees.create(repo, path, branch, base)
        self.worktree_cache['at'] = 0.0
        return path, True

    def set_up_worktree(self, repo, project, path, then=None):
        """Copies the gitignored files the clone's settings list (and Claude's local settings), then runs its setup command."""
        setup = self.config().get('worktreeSetup', {}).get(project, {})
        wb_worktrees.copy_setup_files(repo, path, setup.get('copy', []))
        wb_worktrees.start_setup(path, setup.get('setup'), then)

    def worktree_open(self, body):
        """Puts the ticket's branch in its worktree: a new one, or back from the clone (which goes back to the branch it
        was on before, else the target)."""
        project_id, iid = int(body['projectId']), int(body['iid'])
        ticket = self.ticket(project_id, iid)
        workspace = self.require_repo(project_id, iid)
        repo, branch, target = workspace['repo'], workspace['branch'], workspace['target']
        if workspace['place'] == 'worktree':
            return {'ok': True}
        if not workspace['localBranch'] and not workspace['remoteBranch']:
            raise Conflict('Start work on the ticket first: there is no branch yet.')
        if workspace['place'] == 'clone':
            back = self.lent_from(repo, branch)
            if not back or any(w['branch'] == back for w in wb_worktrees.listing(repo)):
                back = target
            self.switch_to(repo, back, f'origin/{back}')
        self.remember_lent(repo, branch, None)
        path, created = self.open_worktree(repo, iid, branch, f'origin/{target}')
        if created:
            self.set_up_worktree(repo, ticket['project'], path)
        return {'ok': True}

    def worktree_lend(self, body):
        workspace = self.require_repo(int(body['projectId']), int(body['iid']))
        if workspace['place'] != 'worktree':
            raise Conflict(f"{workspace['branch']} isn't in its worktree.")
        self.lend_branch(workspace['repo'], workspace['folder'], workspace['branch'])
        return {'ok': True}

    def lend_branch(self, repo, path, branch):
        """Moves the branch from its worktree to the clone, remembering what the clone was on to go back to."""
        self.require_quiet(path, 'its worktree')
        self.require_quiet(repo, 'your clone')
        self.remember_lent(repo, branch, wb_git.current_branch(repo))
        wb_worktrees.lend(repo, path, branch)

    def worktree_remove(self, body):
        """Removes one of Workbench's worktrees (the branch stays): only when Claude isn't working there, nothing is
        uncommitted, and its commits are on a branch."""
        path = os.path.realpath(body.get('path') or '')
        root = os.path.realpath(wb_worktrees.root_for(self.config()['roots']))
        repo = next((repo for repo in self.repos_by_project().values()
                     if any(w['path'] == path for w in wb_worktrees.listing(repo))), None)
        if not repo or not path.startswith(root + os.sep):
            raise NotFound("That isn't one of Workbench's worktrees.")
        self.require_quiet(path, 'the worktree')
        detached = next(w for w in wb_worktrees.listing(repo) if w['path'] == path)['branch'] is None
        if detached and not wb_git.git(path, 'branch', '--all', '--contains', 'HEAD', check=False).strip():
            raise Conflict('The worktree is on commits no branch has. Put them on a branch first, or they\'d be lost.')
        wb_worktrees.remove(repo, path)
        self.worktree_cache['at'] = 0.0
        return {'ok': True}

    def worktrees(self):
        """Settings' list: for each clone, what a new worktree gets, and Workbench's worktrees of it with their state."""
        config = self.config()
        root = os.path.realpath(wb_worktrees.root_for(config['roots']))
        tickets = self.loaded_tickets()
        result = []
        for project, repo in sorted(self.repos_by_project().items()):
            found = []
            for worktree in wb_worktrees.listing(repo):
                path = worktree['path']
                if not path.startswith(root + os.sep):
                    continue
                iid = path.rsplit('-', 1)[-1]
                ticket = next((t for t in tickets if t['project'] == project and str(t['iid']) == iid), None)
                found.append({'path': path, 'branch': worktree['branch'], 'iid': int(iid) if iid.isdigit() else None,
                              'ticket': f"{ticket['projectId']}-{ticket['iid']}" if ticket else None,
                              'title': ticket['title'] if ticket else None,
                              'uncommitted': len(wb_git.uncommitted_files(path)), 'setup': wb_worktrees.setup_state(path)})
            setup = config.get('worktreeSetup', {}).get(project, {})
            result.append({'project': project, 'repo': repo, 'worktrees': found,
                           'copy': setup.get('copy', []), 'setup': setup.get('setup', '')})
        return {'root': root, 'always': list(wb_worktrees.ALWAYS_COPIED), 'projects': result}

    def open_folder(self, body):
        """Opens a clone or worktree in Finder or VS Code (only those: the page can't open anything else)."""
        path = os.path.realpath(body.get('path') or '')
        if path not in {os.path.realpath(folder) for folder in self.folders_by_project()} or not os.path.isdir(path):
            raise NotFound("That isn't a clone or worktree Workbench knows.")
        if body.get('app') == 'vscode':
            wb_setup.open_in_vscode(path)
        else:
            wb_setup.reveal(path)
        return {'ok': True}

    def lent_from(self, repo, branch):
        return self._load('lent.json').get(f'{repo}|{branch}')

    def remember_lent(self, repo, branch, previous):
        """What the clone was on before a ticket's branch was lent to it (None forgets it)."""
        lent = self._load('lent.json')
        lent.pop(f'{repo}|{branch}', None)
        if previous:
            lent[f'{repo}|{branch}'] = previous
        self._save('lent.json', lent)

    # Chats

    def new_chat(self, body):
        project_id, iid = int(body['projectId']), int(body['iid'])
        ticket = self.ticket(project_id, iid)
        workspace = self.require_repo(project_id, iid)
        self.require_checked_out(workspace)
        chat = self.chats.create(workspace['key'], workspace['folder'], f"#{iid} {ticket['title']}", body.get('mode', 'default'),
                                 facts=ticket_context(ticket, workspace))
        self.deliver(chat, body)
        return {'chatId': chat.id}

    def deliver(self, chat, body, source='you'):
        """Sends a message's text and pasted images (by id), if it has either, with what its @ mentions stand for."""
        text = (body.get('text') or '').strip()
        images = wb_images.Images.clean(body.get('images'))
        if text or images:
            mentions = wb_mentions.checked(self, body.get('refs')) if text else []
            chat.send(text, source, images, self.images.blocks(images), [ref for ref, _ in mentions], wb_mentions.note(mentions))

    def save_image(self, body):
        try:
            return self.images.save(body.get('dataUrl'))
        except wb_images.ImageError as error:
            raise Conflict(str(error))

    def image(self, image_id):
        try:
            return self.images.read(image_id)
        except wb_images.ImageError as error:
            raise NotFound(str(error))

    def chat(self, chat_id):
        chat = self.chats.get(chat_id or '')
        if not chat:
            raise NotFound('No such chat.')
        return chat

    # The Workbench control centre: chats that change Workbench itself

    def workbench_info(self):
        return {'root': wb_control.ROOT, 'chats': [chat.summary() for chat in self.chats.for_scope('workbench')],
                'startedAt': int(self.started_at * 1000), 'changed': wb_control.files_changed_since(self.started_at),
                'running': self.chats.any_running()}

    def workbench_chat(self, body):
        text = (body.get('text') or '').strip()
        title = f"Workbench: {text[:60]}" if text else 'Workbench'
        chat = self.chats.create(None, wb_control.ROOT, title, body.get('mode', 'default'), scope='workbench')
        self.deliver(chat, body)
        return {'chatId': chat.id}

    # General chats: questions that don't belong to a ticket

    def general_info(self):
        return {'root': self.general_folder(),
                'chats': [chat.summary() for chat in self.chats.for_scope('general')]}

    def general_chat(self, body):
        text = (body.get('text') or '').strip()
        repos = self.repos_by_project()
        chat = self.chats.create(None, self.general_folder(), text[:60] or 'Chat',
                                 body.get('mode', 'default'), facts=wb_general.facts(repos, wb_control.ROOT), scope='general')
        self.deliver(chat, body)
        return {'chatId': chat.id}

    # Chat scopes: the kinds of chat (wb_scopes), and rewriting what their chats are told

    def scope_edits(self):
        return self.config().get('scopeTexts', {})

    def scopes(self):
        counts = {}
        for chat in self.chats.chats.values():
            name = wb_scopes.name_of(chat.meta)
            counts[name] = counts.get(name, 0) + 1
        folders = {'workbench': wb_control.ROOT, 'general': self.general_folder()}
        return wb_scopes.catalogue(self.scope_edits(), folders, counts)

    def save_scope_text(self, body):
        """Rewrites one part of what chats are told (text None goes back to the default). Chats already running keep
        what they were told until they next start."""
        config = self.config()
        try:
            config['scopeTexts'] = wb_scopes.edited(config.get('scopeTexts', {}), {body.get('part'): body.get('text')})
        except ValueError as error:
            raise NotFound(str(error))
        with open(os.path.join(self.data, 'config.json'), 'w', encoding='utf-8') as file:
            json.dump(config, file, indent=1)
        return self.scopes()

    def redraft_scope_text(self, body):
        part = body.get('part')
        if not wb_scopes.is_editable(part):
            raise NotFound(f'No such chat scope: {part}')
        prompt = wb_scopes.redraft_prompt(part, body.get('text') or '', body.get('note') or '', self.scope_edits())
        draft = one_shot(prompt, wb_control.ROOT, 'sonnet', 'the instructions').strip()
        return {'text': re.sub(r'^```\w*\n|\n```$', '', draft).strip()}

    def send(self, body):
        chat = self.chat(body.get('chatId'))
        if chat.meta.get('ticket'):
            project_id, iid = (int(part) for part in chat.meta['ticket'].split('-'))
            self.require_here(chat.meta['cwd'], self.require_repo(project_id, iid))
        self.deliver(chat, body)
        return {'ok': True}

    # Reviews

    def submit_review(self, body):
        project_id, iid = int(body['projectId']), int(body['iid'])
        ticket = self.ticket(project_id, iid)
        workspace = self.require_repo(project_id, iid)
        repo, key = workspace['repo'], workspace['key']
        if not self.head_ref(workspace):
            raise Conflict('There is no branch to review yet.')
        self.require_checked_out(workspace)

        track = 'gitlab' if body.get('track') == 'gitlab' else 'mine'
        picked = set(body.get('gitlab') or []) if track == 'gitlab' else set()
        gitlab_threads = [t for t in self.mr_threads(project_id, iid)['threads'] if t['id'] in picked] if picked else []
        if track == 'gitlab' and not gitlab_threads:
            raise Conflict('Hand a GitLab thread to Claude first.')
        if track == 'mine' and not Reviews.has_drafts(self.reviews.load(key)) and not (body.get('summary') or '').strip():
            raise Conflict('Nothing to send: add a comment first.')

        tree = wb_git.working_tree(workspace['folder'])
        number = len(self.reviews.load(key)['rounds']) + 1
        commit = wb_git.keep_tree(repo, tree, f'refs/workbench/reviews/{key}/{number}', f'workbench review {key} round {number}')
        message, images, _ = self.reviews.submit(key, body.get('summary') or '', workspace['branch'], commit, gitlab_threads, track)
        chat = self.ticket_chat(ticket, workspace, body.get('chatId'))
        chat.send(message, 'review', images, self.images.blocks(images))
        return {'chatId': chat.id}

    def ticket_chat(self, ticket, workspace, chat_id):
        """The chat to send review work to: the one open on the page when it works in the branch's folder, else the
        ticket's first one there, else a new one."""
        key = workspace['key']
        chat = self.chats.get(chat_id or '')
        if not chat or chat.meta.get('ticket') != key or not same_folder(chat.meta['cwd'], workspace['folder']):
            chats = [c for c in self.chats.for_ticket(key) if same_folder(c.meta['cwd'], workspace['folder'])]
            chat = chats[0] if chats else self.chats.create(key, workspace['folder'], f"#{ticket['iid']} {ticket['title']}",
                                                             facts=ticket_context(ticket, workspace))
        return chat

    def ask_self_review(self, body):
        """Asks the ticket's chat to review a range of the branch itself, without editing; its findings come back as
        suggested comments (wb_reviews.apply_suggestions)."""
        project_id, iid = ticket_ids(body)
        ticket = self.ticket(project_id, iid)
        workspace = self.require_repo(project_id, iid)
        self.require_checked_out(workspace)
        review = self.reviews.load(workspace['key'])
        head = self.head_ref(workspace)
        start, _ = wb_compare.ends(body.get('view') or 'all', body.get('from'), body.get('to'))
        if start == 'pushed' and not workspace['remoteBranch']:
            start = 'target'
        try:
            base, label = wb_compare.point(workspace, review, head, start)
        except wb_compare.Unavailable as reason:
            raise Conflict(str(reason))
        self.reviews.ask_self_review(workspace['key'])
        message = (f"Self-review of `{workspace['branch']}`: look over the changes from {label} (`{base[:12]}`) to what's on "
                   "disk now, as a careful reviewer would: bugs, edge cases, unclear names, missing tests, anything that "
                   f"doesn't fit the codebase. See them with `git diff {base[:12]}` and `git status` for new files. "
                   "Don't change any files. End with a \"## Review suggestions\" section, one line per finding: "
                   "\"- path/to/file:line — what to change and why\" (path:start-end for a range of lines, paths from the "
                   "repo's root). Leave the section empty if nothing is worth raising.")
        chat = self.ticket_chat(ticket, workspace, body.get('chatId'))
        chat.send(message, 'review', [], [])
        return {'chatId': chat.id}

    # Merge requests

    def mr_preview(self, project_id, iid):
        workspace = self.require_repo(project_id, iid)
        if not workspace['localBranch']:
            raise Conflict('Start work on the ticket first: there is no local branch.')
        return workspace

    def mr_draft(self, body):
        project_id, iid = int(body['projectId']), int(body['iid'])
        ticket = self.ticket(project_id, iid)
        workspace = self.mr_preview(project_id, iid)
        repo, branch = workspace['repo'], workspace['branch']
        target_ref = self.target_ref(repo, body.get('target') or workspace['target'])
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
            f"{self.mr_format(workspace['folder'] or repo)}\n\n"
            f"The ticket: #{iid} {ticket['title']} ({ticket['project']}).\n"
            f'Commits:\n' + '\n'.join(f"- {c['subject']}" for c in commits) + '\n\n'
            f'Changed files:\n{stat}\n\nThe diff:\n{patch}\n\n'
            'Reply with the description only: no preamble and no code fence around it.'
        )
        return {'title': ticket['title'], 'description': one_shot(prompt, repo, 'sonnet', 'the description'), 'commits': commits}

    # Committing: plain git, no Claude. Claude only drafts the message, and only when you ask.

    def commit(self, body):
        workspace = self.require_repo(int(body['projectId']), int(body['iid']))
        self.require_checked_out(workspace)
        message = (body.get('message') or '').strip()
        if not message:
            raise Conflict('Write a commit message.')
        if not wb_git.uncommitted_files(workspace['folder']):
            raise Conflict('There is nothing to commit.')
        commit_hash, subject = wb_git.commit_all(workspace['folder'], message)
        if body.get('push'):
            wb_git.push(workspace['repo'], workspace['branch'])
            wb_gitlab.forget_tickets()
        return {'hash': commit_hash, 'subject': subject}

    def commit_draft(self, body):
        """A commit message for the uncommitted work, from one small request to a small model with no tools."""
        workspace = self.require_repo(int(body['projectId']), int(body['iid']))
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

    @staticmethod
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

    def mr_create(self, body):
        project_id, iid = int(body['projectId']), int(body['iid'])
        ticket = self.ticket(project_id, iid)
        workspace = self.mr_preview(project_id, iid)
        if workspace['mr']:
            raise Conflict(f"!{workspace['mr']['iid']} is already open for this ticket.")
        title, description = body['title'].strip(), body['description'].strip()
        target = (body.get('target') or workspace['target']).strip()
        if not title or not description:
            raise Conflict('The MR needs a title and a description.')

        wb_git.push(workspace['repo'], workspace['branch'])
        created = wb_gitlab.create_merge_request(workspace['repo'], ticket['project'], workspace['branch'], target, title, description)
        wb_gitlab.forget_tickets()
        return created

    def push(self, body):
        workspace = self.mr_preview(int(body['projectId']), int(body['iid']))
        wb_git.push(workspace['repo'], workspace['branch'])
        wb_gitlab.forget_tickets()
        return {'ok': True}

    # The Board view: moving tickets (or closing them), and the projects it can show

    def move_on_board(self, body):
        """Moves any open ticket in the project (yours or not) to a column, or closes it."""
        project_id, iid, column = int(body['projectId']), int(body['iid']), body['column']
        found = wb_gitlab.board(project_id) or {'columns': []}
        names = [c['name'] for c in found['columns']]
        if column not in ('open', 'closed') and column not in names:
            raise Conflict(f'The board changed: "{column}" is no longer one of its columns. It has been reloaded.')
        note = (body.get('note') or '').strip()
        wb_gitlab.move_ticket(project_id, iid, column, names)
        if column == 'closed' and note:
            wb_gitlab.comment_on_ticket(project_id, iid, note)
        return {'ok': True}

    # New tickets: Claude drafts one from a few words, and nothing reaches GitLab until you press Create.

    def ticket_draft(self, body):
        """A title, description and labels for a new ticket in the project, from one small request with no tools."""
        project, text = body.get('project') or '', (body.get('text') or '').strip()
        if not text:
            raise Conflict('Say what the ticket is about first.')
        labels = self.ticket_labels(project)
        prompt = (
            f'Write a GitLab ticket for the project {project} from what I say below. Keep it short and plain, in my '
            'language. The description has a sentence or two on what is wanted and why, then "### Acceptance criteria" '
            'with 2 to 5 checkboxes ("- [ ] …") a tester could check. Don\'t invent details I didn\'t give; where '
            'something important is missing, add it under "### Open questions".\n\n'
            + (f'Labels the project has: {", ".join(labels)}\n\n' if labels else '')
            + f'What I said:\n{text}\n\n'
            'Reply in exactly this form, with nothing before or after:\n'
            'TITLE: <a short title in the imperative or a plain description of the problem>\n'
            'LABELS: <up to 3 of the labels above, comma separated, or nothing>\n'
            '---\n<the description in Markdown>'
        )
        reply = one_shot(prompt, self.repos_by_project().get(project) or self.general_folder(), 'sonnet', 'the ticket')
        head, _, description = reply.partition('\n---')
        fields = {key: value.strip() for key, value in TICKET_LINE.findall(head)}
        suggested = [name.strip() for name in fields.get('LABELS', '').split(',')]
        return {'title': fields.get('TITLE') or text.splitlines()[0][:120],
                'description': description.strip() if description else reply,
                'labels': [name for name in suggested if name in labels]}

    @staticmethod
    def ticket_labels(project):
        """The project's labels, less its board's columns (a new ticket's column is picked on its own)."""
        project_id = wb_gitlab.project_path_id(project)
        columns = {c['name'] for c in (wb_gitlab.board(project_id) or {'columns': []})['columns']}
        return [name for name in wb_gitlab.project_labels(project_id) if name not in columns]

    def ticket_create(self, body):
        project = body.get('project') or ''
        title, description = (body.get('title') or '').strip(), (body.get('description') or '').strip()
        if not title:
            raise Conflict('The ticket needs a title.')
        project_id = wb_gitlab.project_path_id(project)
        labels = [name for name in body.get('labels') or [] if isinstance(name, str) and name]
        column = body.get('column') or 'open'
        if column != 'open':
            columns = [c['name'] for c in (wb_gitlab.board(project_id) or {'columns': []})['columns']]
            if column not in columns:
                raise Conflict(f'The board changed: "{column}" is no longer one of its columns.')
            labels.append(column)
        return wb_gitlab.create_ticket(project_id, title, description, labels, bool(body.get('assignMe')))

    # Testing steps: Claude drafts a checklist for testers, and it's saved into the ticket's description when you say.

    def testing_steps(self, project_id, iid):
        self.ticket(project_id, iid)
        return {'steps': wb_testing.current(wb_gitlab.ticket_description(project_id, iid))}

    def testing_draft(self, body):
        """Testing steps from the ticket, its MR and the branch's changes, in one small request with no tools."""
        project_id, iid = ticket_ids(body)
        ticket = self.ticket(project_id, iid)
        workspace = self.locate(project_id, iid)
        repo, commits, patch = workspace['repo'], [], ''
        if repo and (workspace.get('localBranch') or workspace.get('remoteBranch')):
            head = workspace['branch'] if workspace['localBranch'] else f"origin/{workspace['branch']}"
            base = wb_git.merge_base(repo, self.target_ref(repo, workspace['target']), head)
            if base:
                commits = [c['subject'] for c in wb_git.commits_between(repo, base, head)]
                patch = wb_testing.trimmed_patch(wb_git.git(repo, 'diff', '--no-color', base, head, check=False))
        description = clean_description(wb_testing.without_steps(ticket['description']))[:TICKET_CONTEXT_LIMIT]
        prompt = wb_testing.prompt({**ticket, 'description': description}, (workspace['mr'] or {}).get('description'),
                                   commits, patch)
        reply = one_shot(prompt, workspace['folder'] or repo or self.general_folder(), 'sonnet', 'the testing steps')
        steps = wb_testing.section(reply)
        if not steps:
            raise Conflict(f'Claude answered with something other than testing steps: {reply[:300]}')
        return {'steps': steps, 'fromChanges': bool(patch)}

    def testing_save(self, body):
        project_id, iid = ticket_ids(body)
        self.ticket(project_id, iid)
        steps = (body.get('steps') or '').strip()
        if not steps:
            raise Conflict('Write the testing steps first.')
        description = wb_gitlab.ticket_description(project_id, iid)
        wb_gitlab.set_ticket_description(project_id, iid, wb_testing.with_steps(description, steps))
        return {'ok': True}

    def board_projects(self):
        """The projects the Board view can show: those with tickets assigned to you and those with a clone here."""
        with_tickets = {t['project'] for t in wb_gitlab.tickets()}
        cloned = wb_gitlab.projects_that_exist(sorted(set(self.repos_by_project()) - with_tickets))
        return sorted(with_tickets | set(cloned), key=str.lower)

    # Agents and the dashboard

    def agents(self, window_ms):
        """Every agent active in the window (Workbench's chats, VS Code, the terminal) with its subagents, matched to
        its ticket. Workbench's own chats also say what's waiting for you. Agents run in a temporary folder (test
        setups) never show, nor ones you hid."""
        hidden = set(self.config().get('hiddenAgents', []))
        agents = [a for a in self.tracker.agents(window_ms)
                  if a['id'] not in hidden and not (a['cwd'] or '').startswith(TEMP_FOLDERS)]
        project_of = self.folders_by_project()
        tickets = self.loaded_tickets()
        general = self.general_folder().rstrip('/')
        for agent in agents:
            agent['project'] = project_of.get(os.path.realpath(agent['cwd'] or '')) or project_of.get(agent['cwd'])
            chat = self.chats.get(agent['id'])
            if not chat:
                if (agent['cwd'] or '').rstrip('/') == general:
                    agent['scope'] = 'general'  # started in the general chat folder (VS Code, the terminal): a Chat
                    continue
                agent['ticket'] = ticket_for(tickets, agent['project'], agent['branch'])
                continue
            agent.update(source='Workbench', chat=chat.id, ticket=chat.meta.get('ticket'), scope=chat.meta.get('scope'))
            waiting = chat.waiting_requests()
            if waiting:
                agent.update(state='waiting', waiting=[{**w, 'label': wb_agents.step_label(w['tool'], w['input'])} for w in waiting])
            elif chat.state in ('working', 'starting'):
                agent['state'] = 'working'
        return agents

    def chat_file(self, session_id, path):
        """A file a chat links to or used, as (bytes, content type), or None: one inside a repo Workbench knows (or
        Workbench itself, but not its data folder), or one in the chat's log. Nothing else on the Mac can be read this way."""
        if os.path.isabs(path) and os.path.isfile(path):
            real = os.path.realpath(path)
            roots = [os.path.realpath(root) for root in [*self.folders_by_project(), wb_control.ROOT]]
            private = os.path.realpath(self.data) + os.sep
            if any(real.startswith(root + os.sep) for root in roots) and not real.startswith(private):
                return wb_trace.read_file(real)
        return self.traces.file(session_id, None, path) if session_id else None

    @staticmethod
    def loaded_tickets():
        try:
            return wb_gitlab.tickets()
        except GitLabError:
            return []

    def waiting(self):
        """Every permission prompt and question a Workbench chat is waiting on you for, oldest first."""
        found = []
        for chat in self.chats.chats.values():
            for waiting in chat.waiting_requests():
                found.append({'kind': 'ask' if waiting['tool'] in ('AskUserQuestion', 'ExitPlanMode') else 'permission',
                              'chat': chat.id, 'ticket': chat.meta.get('ticket'), 'scope': chat.meta.get('scope'),
                              'title': chat.meta['title'], 'requestId': waiting['requestId'], 'tool': waiting['tool'],
                              'label': wb_agents.step_label(waiting['tool'], waiting['input']), 'at': waiting['at'],
                              **({'input': waiting['input']} if waiting['tool'] == 'AskUserQuestion' else {})})
        return sorted(found, key=lambda item: item.get('at') or 0)

    def dashboard(self):
        """What needs you, where each ticket stands, today in numbers, and token usage."""
        tickets = self.loaded_tickets()
        now = int(time.time() * 1000)
        midnight = int(datetime.combine(date.today(), dtime.min).timestamp() * 1000)
        by_key = {f"{t['projectId']}-{t['iid']}": t for t in tickets}

        attention = self.waiting()
        for key, ticket in by_key.items():
            mr = next((m for m in ticket['mergeRequests'] if m['state'] == 'opened'), None)
            if mr and mr['pipeline'] == 'failed':
                attention.append({'kind': 'pipeline', 'ticket': key, 'title': ticket['title'], 'mr': mr['iid'], 'webUrl': mr['webUrl']})
            for thread in self.reviews.load(key)['threads']:
                last = thread['replies'][-1] if thread['replies'] else None
                if thread['status'] == 'open' and last and last['who'] == 'claude' and last.get('verdict') == 'question':
                    attention.append({'kind': 'question', 'ticket': key, 'title': ticket['title'], 'thread': thread['id'],
                                      'label': last['body'][:200], 'at': last.get('at')})

        today = self.tracker.agents(now - midnight, now)
        minutes = {}
        edits = set()
        for agent in today:
            for start, end, kind, label, steps in agent['segments'] + [s for sub in agent['subagents'] for s in sub['segments']]:
                minutes[kind] = minutes.get(kind, 0) + (min(end, now) - max(start, midnight)) / 60000
                if kind == 'edit':
                    edits.add(label.split(' ', 1)[-1])
        waited = sum(chat.waiting_ms_since(midnight) for chat in self.chats.chats.values()) / 60000
        return {
            'attention': sorted(attention, key=lambda a: a.get('at') or 0),
            'stages': self.ticket_stages(tickets),
            'today': {'minutes': {k: round(v, 1) for k, v in minutes.items()}, 'waitedMinutes': round(waited, 1),
                      'sessions': len(today), 'subagents': sum(len(a['subagents']) for a in today),
                      'filesEdited': len(edits)},
            'usage': wb_usage.summarise(self.usage.replies_since(now), now, midnight, self.work_label(tickets)),
        }

    def work_label(self, tickets):
        """Names what a session's tokens went on: a Workbench chat by what it's for (its ticket, Workbench itself, or a
        general Chat); any other by the ticket its branch belongs to, else its project (Workbench's own folder counts as
        Workbench, wherever below it the chat looked)."""
        clones = sorted(self.folders_by_project().items(), key=lambda item: -len(item[0]))
        root = wb_control.ROOT

        def ticket_label(key):
            ticket = next((t for t in tickets if f"{t['projectId']}-{t['iid']}" == key), None)
            return f"#{ticket['iid']} {ticket['title']}" if ticket else None

        def label(session):
            chat = self.chats.get(session.get('id') or '')
            if chat:
                place = {'workbench': 'Workbench', 'general': 'Chat'}.get(chat.meta.get('scope'))
                if place:
                    return place
                if chat.meta.get('ticket'):
                    return ticket_label(chat.meta['ticket']) or chat.meta['title']
            cwd = (session.get('cwd') or '').rstrip('/')
            if cwd == root or cwd.startswith(root + '/'):
                return 'Workbench'
            project = next((project for path, project in clones if cwd == path or cwd.startswith(path + '/')), None)
            key = ticket_for(tickets, project, session.get('branch'))
            ticket = next((t for t in tickets if f"{t['projectId']}-{t['iid']}" == key), None) if key else None
            if ticket:
                return f"#{ticket['iid']} {ticket['title']}"
            return (project or session.get('cwd') or 'Other').rstrip('/').rsplit('/', 1)[-1]
        return label

    def ticket_stages(self, tickets):
        """Each ticket's stage, from GitLab and its clone's branches (one git call per clone). A draft MR is still in
        progress; an open one is in review (the page splits that by your own review of it)."""
        repos = self.repos_by_project()
        branches = {}
        stages = []
        for ticket in tickets:
            repo = repos.get(ticket['project'])
            if repo and repo not in branches:
                out = wb_git.git(repo, 'for-each-ref', '--format=%(refname:short)', 'refs/heads', 'refs/remotes/origin', check=False)
                branches[repo] = {name[len('origin/'):] if name.startswith('origin/') else name for name in out.split()}
            mr = next((m for m in ticket['mergeRequests'] if m['state'] == 'opened'), None)
            merged = next((m for m in ticket['mergeRequests'] if m['state'] == 'merged'), None)
            has_branch = any(b.startswith(f"{ticket['iid']}-") for b in branches.get(repo, ()))
            stage = 'review' if mr and not mr['draft'] else 'merged' if merged and not mr else 'working' if mr or has_branch else 'todo'
            stages.append({'ticket': f"{ticket['projectId']}-{ticket['iid']}", 'iid': ticket['iid'], 'title': ticket['title'],
                           'project': ticket['project'], 'stage': stage, 'mr': (mr or merged or {}).get('iid'),
                           'pipeline': mr['pipeline'] if mr else None, 'projectId': ticket['projectId'],
                           'updatedAt': ticket['updatedAt']})
        return stages


# HTTP

def make_handler(app, port, holder):
    allowed_hosts = {f'127.0.0.1:{port}', f'localhost:{port}'}
    allowed_origins = {f'http://{host}' for host in allowed_hosts}
    feature_routes = {}
    for module in FEATURE_MODULES:
        feature_routes.update(module.routes(app))

    class Handler(BaseHTTPRequestHandler):
        protocol_version = 'HTTP/1.1'

        def log_message(self, *args):
            pass

        def _allowed(self, needs_header):
            if self.headers.get('Host') not in allowed_hosts:
                return False
            origin = self.headers.get('Origin')
            if origin and origin not in allowed_origins:
                return False
            return not needs_header or self.headers.get('X-Workbench') == '1'

        def do_GET(self):
            if not self._allowed(False):
                return self.send_json(403, {'error': 'Forbidden'})
            url = urlparse(self.path)
            query = {k: v[0] for k, v in parse_qs(url.query).items()}
            self.run(lambda: self.get(url.path, query))

        def do_POST(self):
            if not self._allowed(True):
                return self.send_json(403, {'error': 'Forbidden'})
            length = int(self.headers.get('Content-Length') or 0)
            try:
                body = json.loads(self.rfile.read(length) or b'{}')
            except ValueError:
                return self.send_json(400, {'error': 'Bad JSON'})
            self.run(lambda: self.post(urlparse(self.path).path, body))

        def run(self, action):
            try:
                result = action()
                if result is not None:
                    self.send_json(200, result)
            except NotFound as error:
                self.send_json(404, {'error': str(error)})
            except Conflict as error:
                self.send_json(409, {'error': str(error), 'details': error.details})
            except GitLabError as error:
                self.send_json(503, {'error': str(error), 'kind': error.kind, 'command': error.command})
            except (GitError, ValueError, KeyError) as error:
                self.send_json(500, {'error': str(error) or error.__class__.__name__})
            except (BrokenPipeError, ConnectionResetError):
                pass

        def get(self, path, query):
            if path == '/' or (path.count('/') == 1 and os.path.splitext(path)[1] in STATIC_TYPES):
                return self.static('index.html' if path == '/' else path[1:])
            if OFFICE_FILE.match(path) and os.path.splitext(path)[1] in STATIC_TYPES:
                return self.static(path[1:])
            if path == '/api/version':
                return {'version': VERSION, 'runningChats': app.chats.any_running()}
            if path == '/api/tickets':
                return wb_gitlab.tickets(query.get('refresh') == '1')
            if path == '/api/chats':
                return app.chats.all_summaries()
            if path == '/api/scopes':
                return app.scopes()
            if path == '/api/chat/scope':
                return wb_scopes.describe(app.chat(query.get('chat')).meta, app.scope_edits())
            if path == '/api/waiting':
                return app.waiting()
            if path == '/api/review-states':
                return app.review_states(query.get('ticket'))
            if path == '/api/config':
                return app.settings()
            if path == '/api/setup':
                return app.setup_check()
            if path == '/api/projects':
                return app.projects()
            if path == '/api/worktrees':
                return app.worktrees()
            if path == '/api/agents':
                return {'agents': app.agents(int(query.get('window') or 3 * 3600 * 1000)), 'now': int(time.time() * 1000),
                        'hidden': app.config().get('hiddenAgents', [])}
            if path == '/api/agents/file':
                found = app.traces.file(query.get('id'), query.get('sub'), query.get('path') or '')
                if found is None:
                    raise NotFound("That file isn't in this agent's log.")
                return self.send(200, *found)
            if path == '/api/chat/file':
                found = app.chat_file(query.get('id'), query.get('path') or '')
                if found is None:
                    raise NotFound("That file isn't in a repo Workbench knows or in this chat's log.")
                return self.send(200, *found)
            if path == '/api/agents/trace':
                trace = app.traces.session(query.get('id'), query.get('sub'))
                if trace is None:
                    raise NotFound('That agent has no log.')
                return trace
            if path == '/api/office':
                return app.office.agents(int(query.get('window') or 3600 * 1000), int(query.get('since') or 0))
            if path == '/api/dashboard':
                return app.dashboard()
            if path == '/api/workbench':
                return app.workbench_info()
            if path == '/api/general':
                return app.general_info()
            if path == '/api/workbench/log':
                return {'log': wb_control.log_tail(app.data, min(1000, int(query.get('lines') or 200)))}
            if path.startswith('/api/images/'):
                return self.send(200, *app.image(path[len('/api/images/'):]))
            if path == '/api/upload':
                if not NUMBER.match(query.get('projectId', '')):
                    raise Conflict('Bad upload.')
                name = query.get('name', '')
                data = wb_gitlab.upload(int(query['projectId']), query.get('secret', ''), name)
                content_type = UPLOAD_TYPES.get(os.path.splitext(name)[1].lower(), 'application/octet-stream')
                return self.send(200, data, content_type)
            if path == '/api/chat/events':
                return self.stream_events(app.chat(query.get('chat')), int(query.get('after') or 0))

            if path == '/api/boards/projects':
                return app.board_projects()
            if path == '/api/boards/labels':
                return app.ticket_labels(query.get('project') or '')
            if path == '/api/boards/tickets':
                return wb_gitlab.board_tickets(query.get('project') or '')
            if f'GET {path}' in feature_routes:
                return feature_routes[f'GET {path}'](query)
            project_id, iid = ticket_ids(query)
            if path == '/api/testing':
                return app.testing_steps(project_id, iid)
            if path == '/api/ticket-description':
                return wb_gitlab.ticket_description_html(project_id, iid)
            if path == '/api/workspace':
                return app.workspace(project_id, iid)
            if path == '/api/mr-threads':
                return app.mr_threads(project_id, iid)
            if path == '/api/branches':
                return app.branches(project_id, iid, query.get('fetch') == '1')
            if path == '/api/changes':
                return app.changes(project_id, iid, query)
            if path == '/api/review':
                return app.reviews.load(f'{project_id}-{iid}')
            raise NotFound('Not found')

        def post(self, path, body):
            if path == '/api/start':
                return app.start(body)
            if path == '/api/switch':
                return app.switch(body)
            if path == '/api/worktree/open':
                return app.worktree_open(body)
            if path == '/api/worktree/lend':
                return app.worktree_lend(body)
            if path == '/api/worktree/remove':
                return app.worktree_remove(body)
            if path == '/api/folder/open':
                return app.open_folder(body)
            if path == '/api/chat/new':
                return app.new_chat(body)
            if path == '/api/images':
                return app.save_image(body)
            if path == '/api/chat/send':
                return app.send(body)
            if path == '/api/chat/answer':
                answered = app.chat(body.get('chatId')).answer(body['requestId'], body['behavior'], body.get('updatedInput'),
                                                               bool(body.get('always')), body.get('message'), body.get('answers'))
                if not answered:
                    raise Conflict('That prompt was already answered or its chat stopped.')
                return {'ok': True}
            if path == '/api/chat/stop':
                app.chat(body.get('chatId')).interrupt()
                return {'ok': True}
            if path == '/api/chat/mode':
                if body.get('mode') not in PERMISSION_MODES:
                    raise Conflict('Unknown mode.')
                app.chat(body.get('chatId')).set_mode(body['mode'])
                return {'ok': True}
            if path == '/api/review/change':
                return app.change_review(body)
            if path == '/api/review/submit':
                return app.submit_review(body)
            if path == '/api/review/self':
                return app.ask_self_review(body)
            if path == '/api/gitlab/reply':
                return app.gitlab_reply(body)
            if path == '/api/gitlab/resolve':
                return app.gitlab_resolve(body)
            if path == '/api/gitlab/comment':
                return app.gitlab_comment(body)
            if path == '/api/gitlab/draft-reply':
                return app.gitlab_draft_reply(body)
            if path == '/api/mr/draft':
                return app.mr_draft(body)
            if path == '/api/commit':
                return app.commit(body)
            if path == '/api/commit/draft':
                return app.commit_draft(body)
            if path == '/api/mr/create':
                return app.mr_create(body)
            if path == '/api/push':
                return app.push(body)
            if path == '/api/board/move':
                return app.move_on_board(body)
            if path == '/api/boards/draft-ticket':
                return app.ticket_draft(body)
            if path == '/api/boards/create-ticket':
                return app.ticket_create(body)
            if path == '/api/testing/draft':
                return app.testing_draft(body)
            if path == '/api/testing/save':
                return app.testing_save(body)
            if path == '/api/boards/take':
                return wb_gitlab.take_ticket(int(body['projectId']), int(body['iid'])) or {'ok': True}
            if path == '/api/config':
                return app.save_config(body)
            if path == '/api/scopes/save':
                return app.save_scope_text(body)
            if path == '/api/scopes/redraft':
                return app.redraft_scope_text(body)
            if path == '/api/reveal':
                return app.reveal(body)
            if path == '/api/checkout':
                return app.checkout(body)
            if path == '/api/pick-folder':
                return {'path': pick_folder(body.get('prompt'))}
            if path == '/api/quit':
                if app.chats.any_running() and not body.get('force'):
                    raise Conflict('Claude is working in a chat. Stopping Workbench stops it too.')
                threading.Timer(0.5, holder['server'].shutdown).start()
                return {'ok': True}
            if path == '/api/general/chat':
                return app.general_chat(body)
            if path == '/api/workbench/chat':
                return app.workbench_chat(body)
            if path == '/api/workbench/restart':
                if app.chats.any_running() and not body.get('force'):
                    raise Conflict('Claude is working in a chat. Restarting stops it; it can carry on afterwards.')
                holder['restart'] = True
                threading.Timer(0.5, holder['server'].shutdown).start()
                return {'ok': True}
            if path == '/api/workbench/rebuild':
                return wb_control.rebuild_app()
            if f'POST {path}' in feature_routes:
                return feature_routes[f'POST {path}'](body)
            raise NotFound('Not found')

        def static(self, name):
            path = os.path.realpath(os.path.join(WEB_FOLDER, name))
            folder = os.path.realpath(WEB_FOLDER)
            if os.path.commonpath([path, folder]) != folder or not os.path.isfile(path):
                raise NotFound('Not found')
            with open(path, 'rb') as file:
                self.send(200, file.read(), STATIC_TYPES[os.path.splitext(name)[1]])

        def stream_events(self, chat, after):
            self.send_response(200)
            self.send_header('Content-Type', 'text/event-stream')
            self.send_header('Cache-Control', 'no-store')
            self.send_header('Connection', 'close')
            self.end_headers()
            self.close_connection = True
            seq, live_version = after, None
            try:
                while True:
                    events, live, version = chat.events_after(seq, live_version, 15)
                    for event in events:
                        self.wfile.write(f'data: {json.dumps(event)}\n\n'.encode('utf-8'))
                    if events:
                        seq = events[-1]['seq']
                    if version != live_version:
                        self.wfile.write(f'event: live\ndata: {json.dumps(live)}\n\n'.encode('utf-8'))
                    elif not events:
                        self.wfile.write(b': ping\n\n')
                    live_version = version
                    self.wfile.flush()
            except (BrokenPipeError, ConnectionResetError, OSError):
                return None

        def send_json(self, status, value):
            self.send(status, json.dumps(value).encode('utf-8'), 'application/json')

        def send(self, status, body, content_type):
            self.send_response(status)
            self.send_header('Content-Type', content_type)
            self.send_header('Content-Length', str(len(body)))
            self.send_header('Cache-Control', 'no-store')
            if content_type == 'application/octet-stream':
                self.send_header('Content-Disposition', 'attachment')
            self.end_headers()
            self.wfile.write(body)

    return Handler


def pick_folder(prompt):
    """Opens the macOS folder picker and returns the chosen folder, or None when it was cancelled."""
    script = ['tell application "System Events"', 'activate',
              f'set chosen to POSIX path of (choose folder with prompt {json.dumps(prompt or "Choose a folder")})',
              'end tell', 'return chosen']
    args = ['osascript']
    for line in script:
        args += ['-e', line]
    try:
        result = subprocess.run(args, capture_output=True, text=True, timeout=600)
    except subprocess.TimeoutExpired:
        return None
    if result.returncode != 0:
        if '-128' in result.stderr:
            return None
        raise Conflict(f"Couldn't open the folder picker: {result.stderr.strip()}")
    return result.stdout.strip().rstrip('/') or None


def clean_description(text):
    """A ticket's description for Claude: images become [image: name] (it can't see them), long links (Outlook's
    'safe links' in forwarded emails) shrink to their site, and runs of blank lines collapse."""
    text = re.sub(r'!\[([^\]]*)\]\([^)]*\)', lambda m: f'[image: {m.group(1) or "image"}]', text)
    text = re.sub(r'https?://[^\s)\]>]{100,}', lambda m: urlparse(m.group(0)).netloc + '/…', text)
    return re.sub(r'\n{3,}', '\n\n', text).strip()


def ticket_for(tickets, project, branch):
    """The ticket a session is about, from its clone and branch (the MR's branch, or one named <iid>-…)."""
    if not project or not branch:
        return None
    for ticket in tickets:
        if ticket['project'] != project:
            continue
        mr = next((m for m in ticket['mergeRequests'] if m['state'] == 'opened'), None)
        if branch == (mr or {}).get('sourceBranch') or branch.startswith(f"{ticket['iid']}-"):
            return f"{ticket['projectId']}-{ticket['iid']}"
    return None


def same_folder(a, b):
    return os.path.realpath(a) == os.path.realpath(b)


def ticket_context(ticket, workspace):
    """What a ticket's chat knows from the start, so the first message can be short or empty."""
    description = clean_description(ticket.get('description') or '') or '(no description)'
    if len(description) > TICKET_CONTEXT_LIMIT:
        description = description[:TICKET_CONTEXT_LIMIT] + '\n… (cut short; it is on GitLab in full)'
    related = wb_context.for_chat(ticket, workspace)
    return (f"This chat is about GitLab ticket #{ticket['iid']} in {ticket['project']}: {ticket['title']}\n"
            f"Ticket: {ticket['webUrl']}\nThe branch {workspace['branch']} is checked out in the working directory.\n"
            + (f"The working directory is a git worktree of {workspace['repo']}, made for this ticket: files git ignores "
               f"(build output, fetched packages) aren't here unless the user's setup put them here.\n"
               if workspace['place'] == 'worktree' else '') +
            f"The ticket's description:\n{description}" + (f'\n\n{related}' if related else ''))


def serve(port, data):
    os.makedirs(data, exist_ok=True)
    app = App(data)
    holder = {}
    try:
        server = ThreadingHTTPServer(('127.0.0.1', port), make_handler(app, port, holder))
    except OSError as error:
        raise SystemExit(f'Port {port} is taken: {error}')
    server.daemon_threads = True
    holder['server'] = server

    def stop(*_):
        raise SystemExit(0)

    signal.signal(signal.SIGTERM, stop)
    try:
        server.serve_forever()
    finally:
        app.chats.close_all()
        server.server_close()
    # A restart from the control centre runs the server's code again in this same process (same pid), so the
    # workbench script and the app still find it.
    if holder.get('restart'):
        os.execv(sys.executable, [sys.executable, '-I', os.path.abspath(__file__), 'serve', str(port), data])


if __name__ == '__main__':
    if len(sys.argv) == 4 and sys.argv[1] == 'serve':
        serve(int(sys.argv[2]), os.path.expanduser(sys.argv[3]))
    else:
        raise SystemExit(__doc__)
