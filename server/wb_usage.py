"""Token usage over the last week, from Claude Code's own logs (~/.claude/projects/**/*.jsonl): every reply logs its
model and token counts. Lines are matched with patterns rather than parsed whole, and each file is read once and
then only for what was added, so a week of logs takes well under a second the first time and next to nothing after.

Cost is what the tokens would cost at API prices: a plan doesn't bill per token, but it is the fairest single number
for comparing usage across models and cache use."""

import glob
import os
import re
import threading
import time
from datetime import datetime

import wb_agents

PROJECTS = os.path.expanduser('~/.claude/projects')
KEEP_MS = 7 * 24 * 3600 * 1000
FIVE_HOURS_MS = 5 * 3600 * 1000
# Dollars per million tokens: input, output, cache read. Cache writes cost 1.25x input (5 minutes) or 2x (1 hour).
PRICES = (('claude-fable', 8, 40, 0.2), ('claude-mythos', 8, 40, 0.2), ('claude-opus', 4, 20, 0.2),
          ('claude-sonnet', 2, 10, 0.1), ('claude-haiku', 0.1, 0.5, 0.01))

MESSAGE_ID = re.compile(rb'"id":"(msg_[^"]+)"')
MODEL = re.compile(rb'"model":"([^"]+)"')
TIMESTAMP = re.compile(rb'"timestamp":"([^"]+)"')
TOKENS = re.compile(rb'"usage":\{"input_tokens":(\d+),"cache_creation_input_tokens":(\d+),"cache_read_input_tokens":(\d+),'
                    rb'"output_tokens":(\d+)')
HOUR_CACHE = re.compile(rb'"ephemeral_1h_input_tokens":(\d+)')
CWD = re.compile(rb'"cwd":"([^"]+)"')
BRANCH = re.compile(rb'"gitBranch":"([^"]*)"')
ENTRYPOINT = re.compile(rb'"entrypoint":"([^"]+)"')


def price_of(model):
    return next(((i, o, r) for prefix, i, o, r in PRICES if model.startswith(prefix)), PRICES[2][1:])


def cost_of(model, fresh, cache_write, hour_write, cache_read, output):
    i, o, r = price_of(model)
    return (fresh * i + (cache_write - hour_write) * i * 1.25 + hour_write * i * 2 + cache_read * r + output * o) / 1e6


def _millis(stamp):
    try:
        return int(datetime.fromisoformat(stamp.decode().replace('Z', '+00:00')).timestamp() * 1000)
    except ValueError:
        return None


class Usage:
    def __init__(self):
        self.files = {}
        self.sessions = {}
        self.replies = {}
        self.lock = threading.Lock()

    def _session_of(self, path):
        parts = path.split(os.sep)
        return parts[-3] if parts[-2] == 'subagents' else os.path.basename(path)[:-len('.jsonl')]

    def _read(self, path, since_s):
        try:
            size = os.path.getsize(path)
            if os.path.getmtime(path) < since_s:
                return
        except OSError:
            return
        offset, partial = self.files.get(path, (0, b''))
        if size < offset:
            offset, partial = 0, b''
        if size == offset:
            return
        with open(path, 'rb') as file:
            file.seek(offset)
            data = partial + file.read(size - offset)
        lines = data.split(b'\n')
        self.files[path] = (size, lines.pop())
        session_id = self._session_of(path)
        session = self.sessions.setdefault(session_id, {'id': session_id})
        for line in lines:
            if b'"usage":{' in line and b'"type":"assistant"' in line:
                self._reply(line, session)

    def _reply(self, line, session):
        tokens, message, stamp = TOKENS.search(line), MESSAGE_ID.search(line), TIMESTAMP.search(line)
        at = _millis(stamp.group(1)) if stamp else None
        if not tokens or not message or at is None:
            return
        for key, pattern in (('cwd', CWD), ('branch', BRANCH), ('entrypoint', ENTRYPOINT)):
            found = pattern.search(line)
            if found:
                session[key] = found.group(1).decode('utf-8', 'replace')
        model = MODEL.search(line)
        hour = HOUR_CACHE.search(line)
        fresh, write, read, output = (int(n) for n in tokens.groups())
        self.replies[message.group(1)] = (at, model.group(1).decode() if model else 'unknown', session, fresh, write,
                                          int(hour.group(1)) if hour else 0, read, output)

    def replies_since(self, now):
        """Every reply of the last week (at, model, session info, fresh, cache write, 1h write, cache read, output)."""
        with self.lock:
            since = now - KEEP_MS
            for path in glob.glob(os.path.join(PROJECTS, '*', '*.jsonl')) + glob.glob(
                    os.path.join(PROJECTS, '*', '*', 'subagents', '*.jsonl')):
                self._read(path, since / 1000)
            for key in [k for k, reply in self.replies.items() if reply[0] < since]:
                del self.replies[key]
            return list(self.replies.values())


def summarise(replies, now, midnight, label_of):
    """Totals for the last 5 hours, today and the last 7 days, each broken down by model, by app and by what the
    work was for (label_of(session) names a ticket or project), plus today hour by hour and the week day by day."""
    windows = {'fiveHours': now - FIVE_HOURS_MS, 'today': midnight, 'week': now - KEEP_MS}
    result = {name: {'cost': 0.0, 'output': 0, 'input': 0, 'cacheRead': 0, 'replies': 0,
                     'byModel': {}, 'bySource': {}, 'byWork': {}} for name in windows}
    hours = [0.0] * 24
    days = [0.0] * 7
    for at, model, session, fresh, write, hour_write, read, output in replies:
        cost = cost_of(model, fresh, write, hour_write, read, output)
        groups = {'byModel': model.replace('claude-', ''), 'bySource': wb_agents.SOURCES.get(session.get('entrypoint'), 'Other'),
                  'byWork': label_of(session)}
        for name, since in windows.items():
            if at < since:
                continue
            total = result[name]
            total['cost'] += cost
            total['output'] += output
            total['input'] += fresh + write
            total['cacheRead'] += read
            total['replies'] += 1
            for group, key in groups.items():
                total[group][key] = total[group].get(key, 0) + cost
        if at >= midnight:
            hours[datetime.fromtimestamp(at / 1000).hour] += cost
        day = (midnight - at) // (24 * 3600 * 1000) + 1 if at < midnight else 0
        if day < 7:
            days[6 - day] += cost
    for total in result.values():
        total['cost'] = round(total['cost'], 2)
        for group in ('byModel', 'bySource', 'byWork'):
            total[group] = sorted(([k, round(v, 2)] for k, v in total[group].items() if v >= 0.005), key=lambda kv: -kv[1])
    result['hours'] = [round(c, 2) for c in hours]
    result['days'] = [round(c, 2) for c in days]
    result['at'] = int(time.time() * 1000)
    return result
