"""tests/my_tickets_page.py's tickets with real descriptions, on a GitLab whose tickets really change when you save (tests/offline/
fake_issues.py), and a Claude that writes what each draft needs. Both are stand-ins: nothing leaves this computer.

    python3 -I tests/ticket_text_page.py shot out.png ['#t/101/355/ticket'] [1512x945] [probe] [dark 1|0]    a picture"""

import json
import os
import sys

sys.path[:0] = [os.path.dirname(os.path.dirname(os.path.abspath(__file__)))]

from tests.my_tickets_page import MINE, TOM, day, issue  # noqa: E402
from tests.ticket_page import LENA, ME, TicketServer, look  # noqa: E402

BACKGROUND = """Book downloads and cover images are moving behind a Cloudflare caching worker. The API now returns worker URLs that carry the original artifact service URL in a `url` query parameter:
```
coverImageUrl:      https://<worker>/?url=https%3A%2F%2Fartifactservice%2Fcoverimage%2F<guid>.webp&hash=...
## not a heading
```
If the worker fails, the app should try the original artifact service URL. If both fail, it's a failure as it is today.

This is an app-only change. The API and the local database stay as they are."""
SOLUTION = """### 1. Getting the original URL
Add a small helper that reads the `url` parameter, or returns null when the URL is not a worker URL.
### 2. Downloads and covers
- Try Cloudflare first, then the artifact service.
- Never fall back when the reader cancels, or on a 404.
- Remember a book that failed for ten minutes.
### 3. Developer options
Add a failure rate, so the fallback can be tried without breaking anything real."""
DESCRIPTION = f'## Background\n\n{BACKGROUND}\n\n<!-- kept as it is -->\n\n## Solution\n{SOLUTION}  \n'
EMAIL = """Hi both,

Please see the below escalation from Werner. Can you please urgently pass this on?

Kind regards,

Wendy

From: Werner Botha
Sent: Wednesday, 15 April 2026 08:27
To: Susan Meyer; Wendy Adams
Subject: Android miBooks - Removal by 26 April 2026

Your app targets an Android version that is too old. To keep it available to new users, publish an update that targets Android 15 (API level 35) or higher by 26 April 2026."""
LABELS = [{'id': n, 'name': name, 'color': color, 'text_color': '#FFFFFF'} for n, (name, color) in enumerate(
    [('API', '#6666c4'), ('App', '#1f75cb'), ('Feature', '#108548'), ('Priority::High', '#ab6100'), ('Priority::Low', '#ab6100'), ('Support', '#8f4700'), ('Code: Review', '#428bca')], 1)]
MILESTONES = [{'id': 61, 'title': '2026.5'}, {'id': 62, 'title': '2026.6'}]
STEPS = '## Testing\n\n- [ ] In Developer options, set "Cloudflare download failure rate" to 100%.\n- [ ] Open the library. Covers still load.'
DRAFTED = 'Book downloads and covers are moving behind a Cloudflare caching worker. When the worker fails, a download stops, although the artifact service still has the file.'
ANSWERS = [[r'^Write the testing steps', STEPS], [r'^Change this draft', 'Downloads stop when the worker fails.'], [r'^Write my next comment', 'The fallback works for covers. Downloads are next.'],
           [r'^This GitLab ticket is a pasted email', '## Background\nGoogle Play stops showing miBooks to new users on **26 April 2026**.\n\n## Solution\n- Target Android 15 (API level 35).\n- Publish before 26 April 2026.'],
           [r'^Rewrite these sections', f'=== 1 ===\n{DRAFTED}\n\n=== 2 ===\n- Try Cloudflare, then the artifact service.'], [r'^Rewrite this section', f'=== 1 ===\n{DRAFTED}']]


def label(*names):
    return [each for each in LABELS if each['name'] in names]


def tickets():
    issues = {f'{project}/{iid}': issue(project, iid, title, name) for project, iid, title, name in MINE}
    issues['101/355'].update(description=DESCRIPTION, author=LENA, milestone=MILESTONES[0], labels=issues['101/355']['labels'] + label('App', 'Feature', 'Priority::High'))
    issues['103/1166'].update(description=EMAIL, author={'id': 9, 'username': 'support-bot', 'name': 'GitLab Service Desk'}, labels=label('Support'))
    issues['101/354'].update(description='## Background\nLogin: Remove EC migration.\n', author=TOM, labels=issues['101/354']['labels'] + label('App'))
    issues['102/15'].update(description='## Background\nThe servers URL has the wrong scheme.\n', author=TOM, labels=label('API'))
    return issues


def note(number, who, body, at, system=False):
    return {'id': number, 'body': body, 'author': who, 'system': system, 'created_at': at}


NOTES = {'101/355': [note(1, LENA, 'assigned to @tester', '2026-12-04T09:00:00Z', True), note(2, LENA, 'Is this only for **covers**, or downloads too?', '2026-12-08T09:00:00Z')],
         '101/354': [note(3, TOM, 'assigned to @tester', '2026-12-01T09:00:00Z', True)], '102/15': [note(4, TOM, 'assigned to @tester', '2026-12-01T09:00:00Z', True)],
         '103/1166': [note(5, TOM, 'assigned to @tester', '2026-12-08T09:00:00Z', True)]}
EVENTS = {'101/355': {'label': [{'id': n, 'user': LENA, 'created_at': '2026-12-04T10:00:00Z', 'action': 'add', 'label': {'name': name}} for n, name in enumerate(['App', 'Feature'], 1)]}}


class TextServer(TicketServer):
    def __init__(self, **more):
        super().__init__(extra=day(), **more)
        self.issues_file = os.path.join(self.place.name, 'issues.json')
        self.env['WORKBENCH_OFFLINE_ISSUES'] = self.issues_file
        people = [{**who, 'state': 'active'} for who in (ME, LENA, TOM)]
        self.gitlab(issues=tickets(), notes=NOTES, events=EVENTS, labels=LABELS, people=people, milestones=MILESTONES, writes=[])
        self.claude(ANSWERS)

    def gitlab(self, **change):
        """GitLab's side, changed or only read."""
        state = {}
        if os.path.exists(self.issues_file):
            with open(self.issues_file, encoding='utf-8') as file:
                state = json.load(file)
        if change:
            state.update(change)
            with open(self.issues_file, 'w', encoding='utf-8') as file:
                json.dump(state, file)
        return state

    def ticket(self, key='101/355', **change):
        """A ticket on GitLab; `change`: what a colleague changes there."""
        issues = self.gitlab()['issues']
        if change:
            issues[key].update(change)
            self.gitlab(issues=issues)
        return issues[key]

    def writes(self):
        return self.gitlab()['writes']

    def claude(self, answers):
        with open(f'{self.claude_log}.answers', 'w', encoding='utf-8') as file:
            json.dump(answers, file)

    def think(self, seconds):
        with open(f'{self.claude_log}.slow', 'w', encoding='utf-8') as file:
            file.write(str(seconds))

    def asked(self):
        try:
            with open(self.claude_log, encoding='utf-8') as file:
                return [json.loads(line)['text'] for line in file]
        except FileNotFoundError:
            return []


OPEN = """(async () => { const wait = (ms = 250) => new Promise((r) => setTimeout(r, ms)), $ = (q) => document.querySelector(q), T = () => WB.tickets, sheet = () => T().sheet(T().ticketOf(T().selectedKey.value));
  for (let n = 0; n < 100 && !$('.tt [data-part]'); n += 1) await wait(100);
  await wait(900); %s; await wait(700); return [$('.tt')?.offsetWidth, $('.tt-side-bar')?.offsetWidth]; })()"""


def main(args):
    with TextServer() as server:
        out, address, size, probe, dark = [*args[1:], *['', '#t/101/355/ticket', '1512x945', 'null', '1'][len(args) - 1:]]
        report = look(server, address, OPEN % probe, size, os.path.abspath(out), dark=dark, frames=True)
        print(json.dumps({'probe': report['probe'], 'errors': report['errors'], 'bad': [r for r in report['requests'] if r['status'] not in (200, 304)]}, indent=1))


if __name__ == '__main__':
    main(sys.argv[1:])
