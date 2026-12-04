"""Every Claude agent you have going, for the dashboard: Workbench's chats, your VS Code and terminal
sessions, and the subagents any of them start. All of them are read from Claude Code's own logs
(~/.claude/projects/<folder>/<session>.jsonl, and <session>/subagents/agent-<id>.jsonl with its .meta.json, or
<session>/subagents/workflows/<run>/agent-<id>.jsonl for a workflow's), as they
grow: each file is read once and then only for what was added, so asking often stays cheap.

An agent's activity is a list of steps (reading, editing, running a command, ...) with when each started; the
timeline is those steps laid end to end, and an agent is idle once its turn ends or nothing has happened for a while."""

import glob
import json
import os
import threading
import time
from datetime import datetime, timezone

from wb_gitlab import ticket_for

PROJECTS = os.path.expanduser('~/.claude/projects')
IDLE_AFTER_MS = 3 * 60 * 1000
KEEP_STEPS_MS = 12 * 60 * 60 * 1000
SOURCES = {'claude-vscode': 'VS Code', 'cli': 'Terminal', 'claude-desktop': 'Desktop', 'sdk-cli': 'Workbench', 'sdk-ts': 'SDK'}
KINDS = {
    'Read': 'read', 'Grep': 'read', 'Glob': 'read', 'LS': 'read', 'NotebookRead': 'read',
    'Edit': 'edit', 'Write': 'edit', 'MultiEdit': 'edit', 'NotebookEdit': 'edit',
    'Bash': 'run', 'BashOutput': 'run', 'KillShell': 'run', 'Monitor': 'run', 'TaskStop': 'run',
    'WebFetch': 'web', 'WebSearch': 'web',
    'Task': 'delegate', 'Agent': 'delegate',
    'TodoWrite': 'plan', 'ExitPlanMode': 'plan', 'EnterPlanMode': 'plan',
    'AskUserQuestion': 'ask', 'Skill': 'skill',
}


def _millis(stamp):
    try:
        return int(datetime.strptime(stamp[:19], '%Y-%m-%dT%H:%M:%S').replace(tzinfo=timezone.utc).timestamp() * 1000)
    except (TypeError, ValueError):
        return None


def _short(path):
    return path.rsplit('/', 1)[-1] if isinstance(path, str) else ''


def subagent_logs(folder):
    """The log of every subagent of the session in `folder`: ones it started itself and ones its workflows started."""
    return (glob.glob(os.path.join(folder, 'subagents', 'agent-*.jsonl'))
            + glob.glob(os.path.join(folder, 'subagents', 'workflows', '*', 'agent-*.jsonl')))


def subagent_log(folder, agent_id):
    return next((path for path in subagent_logs(folder) if os.path.basename(path) == f'agent-{agent_id}.jsonl'), None)


def step_label(name, tool_input):
    """A few words on what a tool call is doing, for a card or the office's speech bubble."""
    tool_input = tool_input or {}
    if name in ('Read', 'Edit', 'Write', 'MultiEdit', 'NotebookEdit'):
        verb = {'Read': 'Reading', 'Write': 'Writing'}.get(name, 'Editing')
        return f"{verb} {_short(tool_input.get('file_path') or tool_input.get('notebook_path'))}"
    if name == 'Bash':
        return f"Running {(tool_input.get('description') or tool_input.get('command') or '').strip()[:80]}"
    if name in ('Grep', 'Glob'):
        return f"Searching {(tool_input.get('pattern') or '')[:60]}"
    if name in ('Task', 'Agent'):
        return f"Started a subagent: {(tool_input.get('description') or '')[:60]}"
    if name == 'WebFetch':
        return f"Reading {(tool_input.get('url') or '')[:60]}"
    if name == 'WebSearch':
        return f"Searching the web: {(tool_input.get('query') or '')[:60]}"
    if name == 'TodoWrite':
        return 'Updating its to-do list'
    if name == 'AskUserQuestion':
        return 'Asking you a question'
    if name == 'ExitPlanMode':
        return 'Presenting a plan'
    if name == 'Skill':
        return f"Using the {tool_input.get('skill') or tool_input.get('command') or ''} skill"
    return f"Using {name.replace('mcp__', '').replace('__', ' ')}"


class Log:
    """One log file read as it grows: its steps, title, folder, branch and cost so far."""

    def __init__(self, path):
        self.path = path
        self.offset = 0
        self.partial = b''
        self.steps = []
        self.open_tools = {}
        self.title = None
        self.first_prompt = None
        self.cwd = None
        self.branch = None
        self.source = None
        self.cost = None
        self.started_at = None
        self.last_at = None
        self.turn_ended = False

    def update(self):
        try:
            size = os.path.getsize(self.path)
        except OSError:
            return
        if size < self.offset:
            self.__init__(self.path)
        if size == self.offset:
            return
        with open(self.path, 'rb') as file:
            file.seek(self.offset)
            data = self.partial + file.read(size - self.offset)
        self.offset = size
        lines = data.split(b'\n')
        self.partial = lines.pop()
        for line in lines:
            if line.strip():
                self._read(line)
        cutoff = (self.last_at or 0) - KEEP_STEPS_MS
        if self.steps and self.steps[0][0] < cutoff:
            self.steps = [s for s in self.steps if s[0] >= cutoff]

    def _read(self, line):
        try:
            entry = json.loads(line)
        except ValueError:
            return
        kind = entry.get('type')
        if kind == 'ai-title':
            self.title = entry.get('aiTitle') or self.title
            return
        if kind == 'cost-state':
            self.cost = entry.get('totalCostUSD', self.cost)
            return
        if kind not in ('user', 'assistant'):
            return
        at = _millis(entry.get('timestamp'))
        if at is None:
            return
        self.started_at = self.started_at or at
        self.last_at = at
        self.cwd = entry.get('cwd') or self.cwd
        self.branch = entry.get('gitBranch') or self.branch
        self.source = self.source or SOURCES.get(entry.get('entrypoint'), entry.get('entrypoint'))
        message = entry.get('message') or {}
        content = message.get('content')

        if kind == 'user':
            if entry.get('isMeta'):
                return
            if isinstance(content, list):
                results = [b for b in content if isinstance(b, dict) and b.get('type') == 'tool_result']
                for block in results:
                    self.open_tools.pop(block.get('tool_use_id'), None)
                if results:
                    if not self.open_tools:
                        self.steps.append((at, 'think', 'Thinking'))
                    return
            text = content if isinstance(content, str) else ' '.join(
                b.get('text', '') for b in content or [] if isinstance(b, dict) and b.get('type') == 'text')
            if text.strip() and not text.lstrip().startswith('<'):
                self.first_prompt = self.first_prompt or text.strip()[:160]
            self.turn_ended = False
            self.steps.append((at, 'think', 'Thinking'))
            return

        for block in content if isinstance(content, list) else []:
            if not isinstance(block, dict):
                continue
            if block.get('type') == 'tool_use':
                name = block.get('name') or 'tool'
                self.open_tools[block.get('id')] = name
                self.steps.append((at, KINDS.get(name, 'tool'), step_label(name, block.get('input'))))
            elif block.get('type') == 'text' and block.get('text', '').strip():
                self.steps.append((at, 'write', 'Writing a reply'))
        if message.get('stop_reason') == 'end_turn' and not self.open_tools:
            self.turn_ended = True
            self.steps.append((at, 'idle', 'Done'))


class Tracker:
    def __init__(self):
        self.logs = {}
        self.lock = threading.Lock()

    def _log(self, path):
        log = self.logs.get(path)
        if log is None:
            log = self.logs[path] = Log(path)
        log.update()
        return log

    def agents(self, window_ms, now=None):
        """Every session with activity in the last window_ms, newest first, each with its subagents."""
        now = now or int(time.time() * 1000)
        since = now - window_ms
        found = []
        with self.lock:
            for path in glob.glob(os.path.join(PROJECTS, '*', '*.jsonl')):
                try:
                    if os.path.getmtime(path) * 1000 < since:
                        continue
                except OSError:
                    continue
                log = self._log(path)
                if not log.last_at or log.last_at < since:
                    continue
                session_id = os.path.basename(path)[:-len('.jsonl')]
                agent = describe(session_id, log, now, since)
                agent['subagents'] = self._subagents(path[:-len('.jsonl')], now, since)
                if any(s['state'] == 'working' for s in agent['subagents']):
                    agent['state'] = 'working'
                found.append(agent)
            live = set(found_path for found_path in self.logs if os.path.exists(found_path))
            for path in list(self.logs):
                if path not in live:
                    del self.logs[path]
        found.sort(key=lambda a: (a['state'] != 'working', -(a['lastAt'] or 0)))
        return found

    def _subagents(self, folder, now, since):
        subagents = []
        for path in subagent_logs(folder):
            try:
                if os.path.getmtime(path) * 1000 < since:
                    continue
            except OSError:
                continue
            log = self._log(path)
            if not log.last_at or log.last_at < since:
                continue
            meta = {}
            try:
                with open(path[:-len('.jsonl')] + '.meta.json', encoding='utf-8') as file:
                    meta = json.load(file)
            except (OSError, ValueError):
                pass
            agent = describe(os.path.basename(path)[len('agent-'):-len('.jsonl')], log, now, since)
            agent.update(title=meta.get('description') or agent['title'], type=meta.get('agentType'),
                         parentTool=meta.get('toolUseId'))
            if meta.get('finished'):
                agent['state'] = 'done'
            subagents.append(agent)
        subagents.sort(key=lambda a: a['startedAt'] or 0)
        return subagents


def describe(agent_id, log, now, since):
    last_kind = log.steps[-1][1] if log.steps else 'idle'
    quiet = now - (log.last_at or 0) > IDLE_AFTER_MS
    state = 'idle' if log.turn_ended or last_kind == 'idle' or quiet else 'working'
    activity = next(({'kind': k, 'label': label, 'at': at} for at, k, label in reversed(log.steps) if k != 'idle'), None)
    segments = []
    steps = [s for s in log.steps if s[0] >= since] or log.steps[-1:]
    for index, (at, kind, label) in enumerate(steps):
        end = steps[index + 1][0] if index + 1 < len(steps) else (now if state == 'working' else at)
        if kind == 'idle' or end <= at:
            continue
        if segments and segments[-1][2] == kind and segments[-1][1] >= at - 1000:
            segments[-1][1] = end
            segments[-1][4] += 1
        else:
            segments.append([max(at, since), end, kind, label, 1])
    return {
        'id': agent_id,
        'title': log.title or log.first_prompt or 'Untitled chat',
        'source': log.source,
        'cwd': log.cwd,
        'branch': log.branch,
        'state': state,
        'activity': activity,
        'startedAt': log.started_at,
        'lastAt': log.last_at,
        'cost': log.cost,
        'segments': segments,
    }


def find_work(agents, project_of, tickets):
    """Gives each agent its project (from the folder it runs in: {folder: project}) and, unless it's a Workbench chat
    or started in a kind of chat's own folder, the ticket its branch belongs to."""
    for agent in agents:
        agent['project'] = project_of.get(os.path.realpath(agent['cwd'] or '')) or project_of.get(agent['cwd'])
        if not agent.get('chat') and not agent.get('scope'):
            agent['ticket'] = ticket_for(tickets, agent['project'], agent['branch'])
    return agents
