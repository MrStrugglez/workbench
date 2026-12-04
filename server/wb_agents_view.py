"""The Agents view: every agent active in a window (Workbench's chats, VS Code, the terminal) with its subagents,
matched to its ticket, and one agent's trace and the files it used, read from Claude Code's logs (wb_agents, wb_trace)."""

import os
import time

import wb_agents
import wb_scopes
from wb_shared import NotFound, Raw
from wb_tickets import ticket_for

TEMP_FOLDERS = ('/tmp/', '/private/tmp/', '/var/folders/', '/private/var/folders/')


def agents(app, window_ms):
    """Workbench's own chats also say what's waiting for you. Agents run in a temporary folder (test setups) never
    show, nor ones you hid."""
    hidden = set(app.config().get('hiddenAgents', []))
    found = [a for a in app.tracker.agents(window_ms)
             if a['id'] not in hidden and not (a['cwd'] or '').startswith(TEMP_FOLDERS)]
    project_of = app.repos.folders_by_project()
    tickets = app.tickets.loaded()
    claimed = wb_scopes.claimed_folders()
    for agent in found:
        agent['project'] = project_of.get(os.path.realpath(agent['cwd'] or '')) or project_of.get(agent['cwd'])
        chat = app.chats.get(agent['id'])
        if not chat:
            scope = claimed.get((agent['cwd'] or '').rstrip('/'))
            if scope:
                agent['scope'] = scope  # started in a kind of chat's own folder (VS Code, the terminal): one of those
                continue
            agent['ticket'] = ticket_for(tickets, agent['project'], agent['branch'])
            continue
        agent.update(source='Workbench', chat=chat.id, ticket=chat.meta.get('ticket'), scope=chat.meta.get('scope'))
        waiting = chat.waiting_requests()
        if waiting:
            agent.update(state='waiting', waiting=[{**w, 'label': wb_agents.step_label(w['tool'], w['input'])} for w in waiting])
        elif chat.state in ('working', 'starting'):
            agent['state'] = 'working'
    return found


def agent_file(app, query):
    found = app.traces.file(query.get('id'), query.get('sub'), query.get('path') or '')
    if found is None:
        raise NotFound("That file isn't in this agent's log.")
    return Raw(*found)


def trace(app, query):
    found = app.traces.session(query.get('id'), query.get('sub'))
    if found is None:
        raise NotFound('That agent has no log.')
    return found


def save_hidden(changes, config):
    if 'hiddenAgents' in changes:
        config['hiddenAgents'] = sorted(set(changes['hiddenAgents']))


def fills(app):
    return {'settings.save': save_hidden}


def routes(app):
    return {
        'GET /api/agents': lambda query: {'agents': agents(app, int(query.get('window') or 3 * 3600 * 1000)),
                                          'now': int(time.time() * 1000), 'hidden': app.config().get('hiddenAgents', [])},
        'GET /api/agents/file': lambda query: agent_file(app, query),
        'GET /api/agents/trace': lambda query: trace(app, query),
    }
