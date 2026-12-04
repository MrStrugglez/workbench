"""How long each open ticket on a project's board has sat in its column, for the quiet age on each Board card.

A ticket came into its column when its column label last went on (for Open, when the last column label came off), or
else when it was made. Those times come from each ticket's resource label events on GitLab, kept until the ticket
changes (its updated_at moves). The ones not known yet are read side by side; the answer waits for them up to
WAIT_SECONDS and leaves out any still unread, for the Board's next refresh to pick up."""

import threading
import time
from concurrent.futures import ThreadPoolExecutor, wait
from datetime import datetime

import wb_gitlab
from wb_gitlab import project_path_id

ISSUE_PAGES = 3
FETCHERS = 8
WAIT_SECONDS = 20


def _millis(stamp):
    try:
        return int(datetime.fromisoformat(str(stamp).replace('Z', '+00:00')).timestamp() * 1000)
    except ValueError:
        return None


def _since(issue, column, names, events):
    if column == 'open':
        times = [at for at, name, action in events if name in names and action == 'remove']
    else:
        times = [at for at, name, action in events if name == column and action == 'add']
    return max(times) if times else _millis(issue.get('created_at'))


class BoardAges:
    def __init__(self):
        self.lock = threading.Lock()
        self.pool = ThreadPoolExecutor(max_workers=FETCHERS)
        self.events = {}
        self.reading = {}

    def for_project(self, project):
        """Each open ticket's column and since when (ms) it has been there, for the tickets known in time."""
        board = wb_gitlab.board(project_path_id(project)) or {'columns': []}
        names = [c['name'] for c in board['columns']]
        issues = wb_gitlab.api_pages(f'projects/{project_path_id(project)}/issues?state=opened&order_by=updated_at',
                                     ISSUE_PAGES)
        wait([read for read in map(self._reading, issues) if read], timeout=WAIT_SECONDS)
        tickets = []
        for issue in issues:
            events = self._known(issue)
            if events is not None:
                column = next((name for name in reversed(names) if name in (issue.get('labels') or [])), 'open')
                tickets.append({'iid': issue['iid'], 'column': column, 'since': _since(issue, column, names, events)})
        return {'now': int(time.time() * 1000), 'tickets': tickets}

    def _known(self, issue):
        with self.lock:
            found = self.events.get((issue['project_id'], issue['iid']))
        return found[1] if found and found[0] == issue.get('updated_at') else None

    def _reading(self, issue):
        """The read of the issue's label events under way, started if need be, or None when they're known."""
        if self._known(issue) is not None:
            return None
        key = (issue['project_id'], issue['iid'])
        with self.lock:
            if key not in self.reading:
                self.reading[key] = self.pool.submit(self._read_events, key, issue.get('updated_at'))
            return self.reading[key]

    def _read_events(self, key, updated_at):
        try:
            raw = wb_gitlab.api_pages(f'projects/{key[0]}/issues/{key[1]}/resource_label_events', 5)
            events = [(_millis(e.get('created_at')) or 0, (e.get('label') or {}).get('name'), e.get('action'))
                      for e in raw or []]
            with self.lock:
                self.events[key] = (updated_at, events)
        except wb_gitlab.GitLabError:
            pass
        finally:
            with self.lock:
                self.reading.pop(key, None)


def routes(app):
    ages = BoardAges()
    return {'GET /api/flow/board': lambda query: ages.for_project(query.get('project') or '')}
