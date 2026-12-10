"""The Loose ends page's server side, in three parts across every clone and worktree Workbench knows: your unfinished
work (uncommitted changes, commits not pushed, your draft MRs), open MRs waiting for your review, and things to clean
up (worktrees whose ticket closed or MR merged, per clone its leftover local branches, which it can delete, and chats
untouched for a week, which it can clear).

Git runs one thread per clone and its answer is kept for half a minute; GitLab's part is a few list calls and one
GraphQL query kept for five minutes, with at most a handful of single ticket lookups. The only things it changes are
deleting leftover branches when you ask, and then only branches whose work is safe on GitLab, and clearing old chats
when you ask, and then only ones still old and quiet. Clones come from the
repos module, the worktrees folder from the worktrees module; your tickets straight from GitLab (wb_gitlab's list)."""

import os
import re
import threading
import time
from concurrent.futures import ThreadPoolExecutor
from datetime import date, datetime, timedelta

import wb_git
import wb_gitlab
from wb_gitlab import GitLabError

GIT_SECONDS = 30
GITLAB_SECONDS = 300
STALE_DAYS = 30
STALE_CHAT_DAYS = 7
RECENT_DAYS = 90
MAX_LOOKUPS = 8
MAX_FILES_DATED = 50
MAIN_BRANCHES = {'main', 'master', 'develop', 'development', 'dev', 'trunk', 'staging', 'production', 'release'}
TICKET_BRANCH = re.compile(r'^(\d+)-')
AHEAD = re.compile(r'ahead (\d+)')
DAY_MS = 24 * 3600 * 1000
REVIEW_HINTS = {'REQUESTED_CHANGES': 'You asked for changes', 'REVIEWED': 'You commented'}

REVIEWS_QUERY = '''query { currentUser { reviewRequestedMergeRequests(state: opened, first: 100) { nodes {
  iid title webUrl createdAt draft project { fullPath } author { name }
  reviewers { nodes { username mergeRequestInteraction { reviewState approved } } } } } } }'''


def _ms(stamp):
    try:
        return int(datetime.fromisoformat((stamp or '').replace('Z', '+00:00')).timestamp() * 1000)
    except ValueError:
        return None


def _plural(count, word):
    return f"{count} {word}{'' if count == 1 else 's'}"


def _project_of(item, mark):
    """The project path in a GitLab item's full reference ("group/app!12" -> "group/app")."""
    return ((item.get('references') or {}).get('full') or '').rsplit(mark, 1)[0]


# Git: one clone and its worktrees

def _changed_at(folder, lines):
    """When the newest of the uncommitted files was changed (deleted ones can't say)."""
    times = []
    for line in lines[:MAX_FILES_DATED]:
        try:
            times.append(os.path.getmtime(os.path.join(folder, line[3:].split(' -> ')[-1].strip('"').rstrip('/'))))
        except OSError:
            pass
    return int(max(times) * 1000) if times else None


def _folder_state(path, branch, is_worktree):
    lines = [line for line in wb_git.git(path, 'status', '--porcelain=v1', check=False).splitlines() if len(line) > 3]
    return {'path': path, 'branch': branch, 'worktree': is_worktree, 'files': len(lines),
            'changedAt': _changed_at(path, lines) if lines else None}


def _branches(repo):
    """Every local branch with its upstream, how far ahead of it, its last commit and where it's checked out."""
    out = wb_git.git(repo, 'for-each-ref', '--format=%(refname:short)%00%(upstream:short)%00%(upstream:track)%00'
                     '%(committerdate:unix)%00%(worktreepath)%00%(objectname)', 'refs/heads', check=False)
    found = []
    for parts in (line.split('\0') for line in out.splitlines()):
        if len(parts) != 6:
            continue
        name, upstream, track, at, folder, tip = parts
        gone = '[gone]' in track
        if upstream and not gone:
            ahead = AHEAD.search(track)
            unpushed = int(ahead.group(1)) if ahead else 0
        else:
            count = wb_git.git(repo, 'rev-list', '--count', name, '--not', '--remotes', check=False).strip()
            unpushed = int(count) if count.isdigit() else 0
        found.append({'name': name, 'upstream': '' if gone else upstream, 'gone': gone, 'unpushed': unpushed,
                      'at': int(at) * 1000 if at.isdigit() else None, 'folder': folder or None, 'tip': tip})
    return found


def scan_clone(project, repo):
    head = wb_git.git(repo, 'symbolic-ref', '--quiet', '--short', 'refs/remotes/origin/HEAD', check=False).strip()
    folders = [_folder_state(repo, wb_git.current_branch(repo), False)]
    folders += [_folder_state(w['path'], w['branch'], True) for w in wb_git.worktree_list(repo) if os.path.isdir(w['path'])]
    return {'project': project, 'repo': repo, 'folders': folders, 'branches': _branches(repo),
            'main': head[len('origin/'):] if head.startswith('origin/') else None}


# GitLab: your MRs and tickets, and the MRs waiting for your review

def review_requests():
    """Open MRs where you're a requested reviewer and haven't approved yet."""
    me = wb_gitlab.username()
    user = wb_gitlab.graphql(REVIEWS_QUERY).get('currentUser') or {}
    rows = []
    for mr in (user.get('reviewRequestedMergeRequests') or {}).get('nodes') or []:
        mine = next((r for r in (mr.get('reviewers') or {}).get('nodes') or [] if r.get('username') == me), {})
        interaction = mine.get('mergeRequestInteraction') or {}
        if not interaction.get('approved'):
            rows.append({'kind': 'review', 'project': (mr.get('project') or {}).get('fullPath') or '',
                         'what': f"!{mr['iid']} {mr.get('title') or ''}", 'author': (mr.get('author') or {}).get('name'),
                         'at': _ms(mr.get('createdAt')), 'webUrl': mr.get('webUrl'), 'draft': bool(mr.get('draft')),
                         'hint': REVIEW_HINTS.get(interaction.get('reviewState'))})
    return rows


class GitLabFacts:
    def __init__(self, tickets, found, error):
        self.tickets = tickets
        self.error = error
        self.reviews = found['reviews']
        self.drafts = [mr for mr in found['opened'] if mr.get('draft') or mr.get('work_in_progress')]
        self.open_mr = {(_project_of(mr, '!'), mr.get('source_branch')) for mr in found['opened']}
        self.merged_mr = {(_project_of(mr, '!'), mr.get('source_branch')): mr for mr in found['merged']}
        self.closed = {(_project_of(issue, '#'), issue['iid']): issue for issue in found['closed']}
        self.open_ticket = {(t['project'], t['iid']): t for t in tickets}
        self.ticket_of_branch = {(t['project'], mr['sourceBranch']): t for t in tickets for mr in t['mergeRequests']
                                 if mr['state'] == 'opened'}

    def ticket_for(self, project, branch):
        """The open ticket assigned to you that a branch is for: its open MR's, else the one its name starts with."""
        if not branch:
            return None
        number = TICKET_BRANCH.match(branch)
        return self.ticket_of_branch.get((project, branch)) or (
            self.open_ticket.get((project, int(number.group(1)))) if number else None)


def _worktree_iid(own_path, branch):
    """The ticket a worktree is for: Workbench's are named <clone>-<iid>, others go by their branch's name."""
    suffix = own_path.rsplit('-', 1)[-1]
    if suffix.isdigit():
        return int(suffix)
    number = TICKET_BRANCH.match(branch or '')
    return int(number.group(1)) if number else None


def loaded_tickets():
    try:
        return wb_gitlab.tickets()
    except GitLabError:
        return []


def _ticket_ref(ticket):
    return {'projectId': ticket['projectId'], 'iid': ticket['iid'], 'title': ticket['title']} if ticket else None


class LooseEnds:
    def __init__(self, app):
        self.app = app
        self.lock = threading.Lock()
        self.cache = {'at': 0.0, 'value': None}
        self.facts_cache = {'at': 0.0, 'value': None}
        self.issue_states = {}

    def page(self, query):
        force = query.get('refresh') == '1'
        with self.lock:
            if not force and self.cache['value'] and time.time() - self.cache['at'] < GIT_SECONDS:
                return self.cache['value']
            repos = sorted(self.app.service('repos').by_project().items())
            with ThreadPoolExecutor(max_workers=8) as pool:
                facts = pool.submit(self.gitlab_facts, force)
                scans = list(pool.map(lambda item: scan_clone(*item), repos))
                facts = facts.result()
            root = self.app.service('worktrees').root()
            mine, cleanup = self.sections(scans, facts, root)
            chats = stale_chats(self.app.chats, facts, int(time.time() * 1000))
            if chats:
                cleanup.append({'kind': 'chats', 'project': None, 'branch': None, 'ticket': None,
                                'what': f"{_plural(len(chats), 'chat')} untouched for a week or more", 'at': None,
                                'folder': None, 'chats': chats})
            value = {'mine': mine, 'review': facts.reviews, 'cleanup': cleanup, 'count': len(mine) + len(facts.reviews),
                     'staleDays': STALE_DAYS, 'staleChatDays': STALE_CHAT_DAYS, 'clones': len(repos), 'gitlabError': facts.error}
            self.cache.update(at=time.time(), value=value)
            return value

    def gitlab_facts(self, force):
        if not force and self.facts_cache['value'] and time.time() - self.facts_cache['at'] < GITLAB_SECONDS:
            return self.facts_cache['value']
        since = (date.today() - timedelta(days=RECENT_DAYS)).isoformat()
        calls = {'opened': 'merge_requests?scope=created_by_me&state=opened',
                 'merged': f'merge_requests?scope=created_by_me&state=merged&updated_after={since}',
                 'closed': f'issues?scope=assigned_to_me&state=closed&updated_after={since}'}
        found, error = {}, None
        with ThreadPoolExecutor(max_workers=5) as pool:
            futures = {name: pool.submit(wb_gitlab.api_pages, path, 2) for name, path in calls.items()}
            futures['reviews'] = pool.submit(review_requests)
            tickets = pool.submit(loaded_tickets)
            for name, future in futures.items():
                try:
                    found[name] = future.result()
                except GitLabError as failure:
                    found[name], error = [], str(failure)
            facts = GitLabFacts(tickets.result(), found, error)
        self.facts_cache.update(at=time.time(), value=facts)
        if force:
            self.issue_states.clear()
        return facts

    def issue_state(self, project, iid, budget):
        """A ticket's state when the lists above don't say (not assigned to you, say): looked up a few at a time."""
        key = (project, iid)
        if key not in self.issue_states and budget[0] > 0:
            budget[0] -= 1
            try:
                issue = wb_gitlab.api(f'projects/{wb_gitlab.project_path_id(project)}/issues/{iid}')
                self.issue_states[key] = (issue.get('state'), issue.get('web_url'), _ms(issue.get('closed_at')))
            except GitLabError:
                self.issue_states[key] = (None, None, None)
        return self.issue_states.get(key, (None, None, None))

    def sections(self, scans, facts, root):
        """Your unfinished work, and what's left to clean up."""
        mine, cleanup, budget, now = [], [], [MAX_LOOKUPS], int(time.time() * 1000)
        for scan in scans:
            for folder in scan['folders']:
                if folder['files']:
                    mine.append(self.row('uncommitted', scan, folder['branch'], _plural(folder['files'], 'uncommitted change'),
                                         folder['changedAt'], facts, folder['path']))
                if folder['worktree']:
                    cleanup.append(self.finished(scan, folder, facts, root, budget))
            mine += [row for row in (self.unpushed_row(scan, branch, facts, now) for branch in scan['branches']) if row]
            leftovers = leftover_branches(scan, facts, now)
            if leftovers:
                cleanup.append({'kind': 'branches', 'project': scan['project'], 'branch': None, 'ticket': None,
                                'what': f"{len(leftovers)} leftover branch{'' if len(leftovers) == 1 else 'es'}",
                                'at': None, 'folder': None, 'repo': scan['repo'], 'branches': leftovers})
        for mr in facts.drafts:
            ticket = next((t for t in facts.tickets if t['projectId'] == mr.get('project_id')
                           and any(m['iid'] == mr.get('iid') for m in t['mergeRequests'])), None)
            mine.append({'kind': 'draft', 'project': _project_of(mr, '!'), 'branch': mr.get('source_branch'),
                         'ticket': _ticket_ref(ticket), 'what': f"!{mr.get('iid')} {mr.get('title') or ''} is still a draft",
                         'at': _ms(mr.get('created_at')), 'webUrl': mr.get('web_url'), 'folder': None})
        return mine, [row for row in cleanup if row]

    @staticmethod
    def row(kind, scan, branch, what, at, facts, folder=None, web_url=None):
        ticket = facts.ticket_for(scan['project'], branch)
        return {'kind': kind, 'project': scan['project'], 'branch': branch, 'ticket': _ticket_ref(ticket), 'what': what,
                'at': at, 'folder': folder or scan['repo'], 'webUrl': web_url or (ticket or {}).get('webUrl')}

    def finished(self, scan, folder, facts, root, budget):
        """A worktree whose work is done: its branch's MR merged, or its ticket closed."""
        project, branch = scan['project'], folder['branch']
        removable = bool(root) and folder['path'].startswith(root + os.sep)
        if branch and (project, branch) in facts.open_mr:
            return None
        merged = facts.merged_mr.get((project, branch)) if branch else None
        iid = _worktree_iid(folder['path'] if removable else '', branch)
        if merged:
            what, at, url = f"Its MR !{merged['iid']} is merged", _ms(merged.get('merged_at')), merged.get('web_url')
        elif not iid or (project, iid) in facts.open_ticket:
            return None
        elif (project, iid) in facts.closed:
            issue = facts.closed[(project, iid)]
            what, at, url = f'Ticket #{iid} is closed', _ms(issue.get('closed_at')), issue.get('web_url')
        else:
            state, url, at = self.issue_state(project, iid, budget)
            if state != 'closed':
                return None
            what = f'Ticket #{iid} is closed'
        return {'kind': 'finished', 'project': project, 'branch': branch, 'ticket': None, 'what': what, 'at': at,
                'folder': folder['path'], 'webUrl': url, 'removable': removable}

    def unpushed_row(self, scan, branch, facts, now):
        """A local branch with commits that are only here. One whose copy on GitLab was deleted (usually merged, often
        squashed) only counts while it's recent."""
        merged = facts.merged_mr.get((scan['project'], branch['name']))
        old = bool(branch['at']) and now - branch['at'] >= STALE_DAYS * DAY_MS
        if not branch['unpushed'] or (branch['gone'] and (merged or old)):
            return None
        why = 'its branch on GitLab is gone' if branch['gone'] else 'not pushed yet' if branch['upstream'] else 'never pushed'
        return self.row('unpushed', scan, branch['name'], f"{_plural(branch['unpushed'], 'commit')}, {why}", branch['at'],
                        facts, branch['folder'])

    def delete_branches(self, body):
        """Deletes the leftover branches asked for, after checking again that each still is one."""
        repo = body.get('repo') or ''
        project = next((p for p, r in self.app.service('repos').by_project().items() if r == repo), None)
        if not project:
            raise ValueError("That isn't a clone Workbench knows.")
        with self.lock:
            safe = set(leftover_branches(scan_clone(project, repo), self.gitlab_facts(False), int(time.time() * 1000)))
            names = [name for name in body.get('branches') or [] if name in safe]
            if names:
                wb_git.git(repo, 'branch', '-D', '--', *names)
            self.cache['value'] = None
        return {'deleted': len(names), 'kept': len(body.get('branches') or []) - len(names)}

    def clear_chats(self, body):
        """Clears the chats asked for, after checking again that each is still old and quiet."""
        with self.lock:
            stale = {chat['id'] for chat in stale_chats(self.app.chats, self.gitlab_facts(False), int(time.time() * 1000))}
            asked = body.get('ids') or []
            cleared = sum(1 for chat_id in asked if chat_id in stale and self.app.chats.remove(chat_id))
            self.cache['value'] = None
        return {'cleared': cleared, 'kept': len(asked) - cleared}


def stale_chats(chats, facts, now):
    """Chats nothing has happened in for a week, not busy and not waiting on you. A ticket's chat stays while its
    ticket is open and yours (all of them, when the tickets couldn't be loaded)."""
    open_keys = {f"{t['projectId']}-{t['iid']}" for t in facts.tickets}
    found = []
    for chat in list(chats.chats.values()):
        summary = chat.summary()
        ticket = summary.get('ticket')
        if (summary['state'] in ('working', 'starting') or summary['waiting']
                or (ticket and (not open_keys or ticket in open_keys))):
            continue
        at = chat.last_at()
        if now - at >= STALE_CHAT_DAYS * DAY_MS:
            found.append({'id': chat.id, 'title': summary.get('title') or 'Chat', 'scope': summary.get('scope'), 'at': at})
    return sorted(found, key=lambda chat: chat['at'])


def leftover_branches(scan, facts, now):
    """Local branches nothing needs any more (MR merged, deleted on GitLab, or no ticket and untouched for a month) that
    are safe to delete: not checked out anywhere, and every commit on GitLab, or exactly what the merged MR held."""
    found = []
    for branch in scan['branches']:
        name, project = branch['name'], scan['project']
        merged = facts.merged_mr.get((project, name))
        old = bool(branch['at']) and now - branch['at'] >= STALE_DAYS * DAY_MS
        if (branch['folder'] or name in MAIN_BRANCHES or name == scan['main'] or (project, name) in facts.open_mr
                or facts.ticket_for(project, name) or not (old or (merged and branch['gone']))):
            continue
        if branch['unpushed'] == 0 or (merged and merged.get('sha') == branch['tip']):
            found.append(name)
    return found


def routes(app):
    loose = LooseEnds(app)
    return {'GET /api/loose': loose.page, 'POST /api/loose/delete-branches': loose.delete_branches,
            'POST /api/loose/clear-chats': loose.clear_chats}
