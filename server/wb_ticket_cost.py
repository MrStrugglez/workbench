"""What Claude has cost and worked on each ticket: from Claude Code's logs of each Workbench chat about the ticket and of
its subagents, read the way wb_usage reads them: matched with patterns, each file once and then only for what was
added. Active time is the time between log lines within a turn: the wait for your next prompt doesn't count, nor any
gap over IDLE_GAP_MS. Overlapping subagents count once."""

import glob
import os
import re
import threading

import wb_agents
import wb_usage

IDLE_GAP_MS = 10 * 60 * 1000
PROMPT = re.compile(rb'"type":"user"')
TOOL_RESULT = re.compile(rb'"type":"tool_result"')


class LogTally:
    """One log file's replies (by message id, as a reply is logged once per content block) and its active spans."""

    def __init__(self):
        self.offset = 0
        self.partial = b''
        self.replies = {}
        self.spans = []
        self.last_at = None

    def update(self, path):
        try:
            size = os.path.getsize(path)
        except OSError:
            return
        if size < self.offset:
            self.__init__()
        if size == self.offset:
            return
        with open(path, 'rb') as file:
            file.seek(self.offset)
            data = self.partial + file.read(size - self.offset)
        self.offset = size
        lines = data.split(b'\n')
        self.partial = lines.pop()
        for line in lines:
            self._read(line)

    def _read(self, line):
        assistant = b'"type":"assistant"' in line
        if not assistant and not PROMPT.search(line):
            return
        stamp = wb_usage.TIMESTAMP.search(line)
        at = wb_usage._millis(stamp.group(1)) if stamp else None
        if at is None:
            return
        prompt = not assistant and not TOOL_RESULT.search(line)
        if self.last_at is not None and not prompt and 0 <= at - self.last_at <= IDLE_GAP_MS:
            if self.spans and self.spans[-1][1] == self.last_at:
                self.spans[-1][1] = at
            else:
                self.spans.append([self.last_at, at])
        self.last_at = at
        if assistant and b'"usage":{' in line:
            tokens, message, model = wb_usage.TOKENS.search(line), wb_usage.MESSAGE_ID.search(line), wb_usage.MODEL.search(line)
            if tokens and message:
                hour = wb_usage.HOUR_CACHE.search(line)
                fresh, write, read, output = (int(n) for n in tokens.groups())
                self.replies[message.group(1)] = (model.group(1).decode() if model else 'unknown', fresh, write,
                                                  int(hour.group(1)) if hour else 0, read, output)


class TicketCosts:
    def __init__(self):
        self.lock = threading.Lock()
        self.logs = {}

    def of_sessions(self, session_ids):
        """Cost at API prices, tokens, replies and active Claude time of the sessions and their subagents."""
        total = {'cost': 0.0, 'output': 0, 'input': 0, 'cacheRead': 0, 'replies': 0, 'activeMs': 0,
                 'chats': len(session_ids), 'subagents': 0}
        spans = []
        with self.lock:
            for path in _log_paths(session_ids):
                tally = self.logs.setdefault(path, LogTally())
                tally.update(path)
                total['subagents'] += os.sep + 'subagents' + os.sep in path
                spans += tally.spans
                for model, fresh, write, hour, read, output in tally.replies.values():
                    total['cost'] += wb_usage.cost_of(model, fresh, write, hour, read, output)
                    total['output'] += output
                    total['input'] += fresh + write
                    total['cacheRead'] += read
                    total['replies'] += 1
        end = 0
        for start, stop in sorted(spans):
            total['activeMs'] += max(0, stop - max(start, end))
            end = max(end, stop)
        total['cost'] = round(total['cost'], 2)
        return total


def _log_paths(session_ids):
    paths = []
    for session_id in session_ids:
        for path in glob.glob(os.path.join(wb_usage.PROJECTS, '*', f'{session_id}.jsonl')):
            paths += [path] + wb_agents.subagent_logs(path[:-len('.jsonl')])
    return paths


def _ticket_chats(app):
    by_ticket = {}
    for chat in list(app.chats.chats.values()):
        if chat.meta.get('ticket'):
            by_ticket.setdefault(chat.meta['ticket'], []).append(chat.id)
    return by_ticket


def routes(app):
    costs = TicketCosts()

    def ticket_cost(query):
        project_id, iid = query.get('projectId', ''), query.get('iid', '')
        if not (project_id.isdigit() and iid.isdigit()):
            raise ValueError('Bad ticket.')
        key = f'{int(project_id)}-{int(iid)}'
        return {'ticket': key, **costs.of_sessions(_ticket_chats(app).get(key, []))}

    def ticket_costs(query):
        return {key: costs.of_sessions(ids) for key, ids in _ticket_chats(app).items()}

    return {'GET /api/flow/ticket-cost': ticket_cost, 'GET /api/flow/ticket-costs': ticket_costs}
