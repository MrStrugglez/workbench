"""The Agents view: every agent active in a window (Workbench's chats, VS Code, the terminal) with its subagents,
matched to its project (from the repos module) and its ticket, and one agent's trace and the files it used, read from
Claude Code's logs (core's agent list, wb_trace). The agents you hide are left out everywhere (the agents.hidden slot)."""

import time

import wb_agents
import wb_gitlab
from wb_shared import NotFound, Raw


def loaded_tickets():
    try:
        return wb_gitlab.tickets()
    except wb_gitlab.GitLabError:
        return []


def agents(app, window_ms):
    return wb_agents.find_work(app.agents(window_ms), app.service('repos').folders_by_project(), loaded_tickets())


def hidden(app):
    return app.config().get('hiddenAgents', [])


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
    return {'settings.save': save_hidden, 'agents.hidden': lambda: hidden(app)}


def routes(app):
    return {
        'GET /api/agents': lambda query: {'agents': agents(app, int(query.get('window') or 3 * 3600 * 1000)),
                                          'now': int(time.time() * 1000), 'hidden': hidden(app)},
        'GET /api/agents/file': lambda query: agent_file(app, query),
        'GET /api/agents/trace': lambda query: trace(app, query),
    }
