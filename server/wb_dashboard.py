"""The Dashboard: what needs you, the agents at work, where each ticket stands, today in numbers, and token usage."""

import time
from datetime import date, datetime, time as dtime

import wb_agents
import wb_control
import wb_git
import wb_scopes
import wb_usage
from wb_gitlab import ticket_for


def dashboard(app):
    tickets = app.tickets.loaded()
    now = int(time.time() * 1000)
    midnight = int(datetime.combine(date.today(), dtime.min).timestamp() * 1000)
    by_key = {f"{t['projectId']}-{t['iid']}": t for t in tickets}

    attention = app.waiting()
    for key, ticket in by_key.items():
        mr = next((m for m in ticket['mergeRequests'] if m['state'] == 'opened'), None)
        if mr and mr['pipeline'] == 'failed':
            attention.append({'kind': 'pipeline', 'ticket': key, 'title': ticket['title'], 'mr': mr['iid'], 'webUrl': mr['webUrl']})
        for thread in app.review.store.load(key)['threads']:
            last = thread['replies'][-1] if thread['replies'] else None
            if thread['status'] == 'open' and last and last['who'] == 'claude' and last.get('verdict') == 'question':
                attention.append({'kind': 'question', 'ticket': key, 'title': ticket['title'], 'thread': thread['id'],
                                  'label': last['body'][:200], 'at': last.get('at')})

    today = app.tracker.agents(now - midnight, now)
    minutes = {}
    edits = set()
    for agent in today:
        for start, end, kind, label, steps in agent['segments'] + [s for sub in agent['subagents'] for s in sub['segments']]:
            minutes[kind] = minutes.get(kind, 0) + (min(end, now) - max(start, midnight)) / 60000
            if kind == 'edit':
                edits.add(label.split(' ', 1)[-1])
    waited = sum(chat.waiting_ms_since(midnight) for chat in app.chats.chats.values()) / 60000
    return {
        'attention': sorted(attention, key=lambda a: a.get('at') or 0),
        'stages': ticket_stages(app, tickets),
        'today': {'minutes': {k: round(v, 1) for k, v in minutes.items()}, 'waitedMinutes': round(waited, 1),
                  'sessions': len(today), 'subagents': sum(len(a['subagents']) for a in today),
                  'filesEdited': len(edits)},
        'usage': wb_usage.summarise(app.usage.replies_since(now), now, midnight, work_label(app, tickets)),
    }


def work_label(app, tickets):
    """Names what a session's tokens went on: a Workbench chat by what it's for (its ticket, Workbench itself, or a
    general Chat); any other by the ticket its branch belongs to, else its project (Workbench's own folder counts as
    Workbench, wherever below it the chat looked)."""
    clones = sorted(app.repos.folders_by_project().items(), key=lambda item: -len(item[0]))
    root = wb_control.ROOT

    def ticket_label(key):
        ticket = next((t for t in tickets if f"{t['projectId']}-{t['iid']}" == key), None)
        return f"#{ticket['iid']} {ticket['title']}" if ticket else None

    def label(session):
        chat = app.chats.get(session.get('id') or '')
        if chat:
            scope = chat.meta.get('scope')
            if wb_scopes.is_known(scope) and not chat.meta.get('ticket'):
                return wb_scopes.spec(scope)['label']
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


def ticket_stages(app, tickets):
    """Each ticket's stage, from GitLab and its clone's branches (one git call per clone). A draft MR is still in
    progress; an open one is in review (the page splits that by your own review of it)."""
    repos = app.repos.by_project()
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


def agents(app, window_ms):
    """The agents active in the window, each with its project and ticket (its own list, so it doesn't need Agents)."""
    found = wb_agents.find_work(app.agents(window_ms), app.repos.folders_by_project(), app.tickets.loaded())
    return {'list': found, 'now': int(time.time() * 1000)}


def routes(app):
    return {'GET /api/dashboard': lambda query: dashboard(app),
            'GET /api/dashboard/agents': lambda query: agents(app, int(query.get('window') or 3 * 3600 * 1000))}
