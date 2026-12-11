"""Job logs as text: keeping each finished job's log so it's fetched once, handing the page only what it hasn't shown
yet, and a plain excerpt (no colours, section marks or runner timestamps) for telling Claude about a failure."""

import re
import threading
from collections import OrderedDict

KEEP_FINISHED = 12
FIRST_SEND = 1_500_000
ANSI = re.compile(r'\x1b\[[0-9;?]*[A-Za-z]')
SECTION = re.compile(r'section_(?:start|end):\d+:[^\r\n]*?\r(?:\x1b\[0K)?')
MARK = re.compile(r'section_(start|end):\d+:([\w.-]+)')
STAMP = re.compile(r'^\d{4}-\d\d-\d\dT[\d:.]+Z [0-9a-f]{2}[OE]([+ ])')


class Logs:
    def __init__(self, fetch):
        self.fetch = fetch
        self.finished = OrderedDict()
        self.lock = threading.Lock()

    def text(self, path, job_id, done):
        """The job's whole log: kept once its job is done, fetched again each time while it runs."""
        key = (path, job_id)
        with self.lock:
            if key in self.finished:
                self.finished.move_to_end(key)
                return self.finished[key]
        text = self.fetch(path, job_id) or ''
        if done:
            with self.lock:
                self.finished[key] = text
                while len(self.finished) > KEEP_FINISHED:
                    self.finished.popitem(last=False)
        return text

    def forget(self, path, job_id):
        """A job played or retried writes its log again (a retry gets a new id, a played manual job keeps its own)."""
        with self.lock:
            self.finished.pop((path, job_id), None)

    def forget_project(self, path):
        with self.lock:
            self.finished = {key: value for key, value in self.finished.items() if key[0] != path}

    def since(self, path, job_id, start, done):
        """What the page hasn't shown, from character `start`. A long log's first answer is only its end."""
        text = self.text(path, job_id, done)
        if start > len(text):
            start = 0
        cut = start == 0 and len(text) > FIRST_SEND
        if cut:
            start = text.index('\n', len(text) - FIRST_SEND) + 1 if '\n' in text[len(text) - FIRST_SEND:] else len(text) - FIRST_SEND
        return {'text': text[start:], 'next': len(text), 'cut': cut, 'reset': start == 0 or cut}


def plain_lines(text):
    """The log as Claude would read it in a terminal: one string per line, no colours, marks or timestamps; a line the
    runner split ('+') joined back."""
    lines = []
    for raw in text.split('\n'):
        stamp = STAMP.match(raw)
        body = raw[stamp.end():] if stamp else raw
        body = ANSI.sub('', SECTION.sub('', body)).split('\r')
        body = next((part for part in reversed(body) if part.strip()), '')
        if stamp and stamp.group(1) == '+' and lines:
            lines[-1] += body
        else:
            lines.append(body)
    return lines


def sectioned_lines(text):
    """[(the section it's in, its plain text)] for each line, for finding the error (domain/wb_ci_error)."""
    found, stack = [], []
    for raw in text.split('\n'):
        stamp = STAMP.match(raw)
        body = raw[stamp.end():] if stamp else raw
        for kind, name in MARK.findall(body):
            if kind == 'start':
                stack.append(name)
            elif name in stack:
                del stack[stack.index(name):]
        parts = ANSI.sub('', SECTION.sub('', body)).split('\r')
        plain = next((part for part in reversed(parts) if part.strip()), '')
        if stamp and stamp.group(1) == '+' and found:
            found[-1] = (found[-1][0], found[-1][1] + plain)
        else:
            found.append((stack[-1] if stack else '', plain))
    return found


def excerpt(text, line='', before=40, after=5, tail=60):
    """The lines around the first one reading `line` (as the page shows it), or the end of the log without one."""
    lines = plain_lines(text)
    wanted = (line or '').strip()
    at = next((index for index, found in enumerate(lines) if wanted and found.strip() == wanted), None)
    if at is None:
        return '\n'.join(lines[-tail:]).strip('\n')
    return '\n'.join(lines[max(0, at - before):at + after + 1]).strip('\n')
