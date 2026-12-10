"""A ticket to start, for trying it: #361 of tests/ticket_page.py's made-up project, with a GitLab that remembers what it's told (or refuses it) and the
stand-in for Claude. The clone is on another ticket's branch, with uncommitted files in it.

    python3 -I tests/start_page.py shot out.png [state] [1512x945] [dark 1|0]    state: new, taken, running, done, failed, own, only or merged"""

import json
import os
import subprocess
import sys

sys.path[:0] = [os.path.dirname(os.path.dirname(os.path.abspath(__file__)))]

from tests.ticket_page import TicketServer, git, look  # noqa: E402

NAME = '361-remember-the-last-opened-chapter'
COLUMNS = ['Development: In Progress', 'Code: Review', 'Testing: Staging Internal Track']
FRESH = {'mrs': [], 'labels': {}, 'columns': COLUMNS, 'writes': [], 'refuse': {}, 'slow': 0}


class StartServer(TicketServer):
    def __init__(self, config=None, **gitlab):
        super().__init__(config=config)
        self.starts = os.path.join(self.place.name, 'starts-on-gitlab.json')
        with open(self.starts, 'w', encoding='utf-8') as file:
            json.dump({**FRESH, **gitlab}, file)
        self.env['WORKBENCH_OFFLINE_STARTS'] = self.starts
        self.origin = os.path.join(self.place.name, 'gitlab.example.com', 'group', 'app.git')

    def gitlab(self, **changes):
        with open(self.starts, encoding='utf-8') as file:
            state = {**json.load(file), **changes}
        if changes:
            with open(self.starts, 'w', encoding='utf-8') as file:
                json.dump(state, file)
        return state

    def take_name(self, name=NAME):
        git(self.clone, 'push', '-q', self.origin, f'develop:refs/heads/{name}')

    def told(self):
        """What Claude was sent."""
        try:
            with open(self.claude_log, encoding='utf-8') as file:
                return [json.loads(line)['text'] for line in file]
        except FileNotFoundError:
            return []

    def branches(self, folder=None):
        out = subprocess.run(['git', '-C', folder or self.clone, 'for-each-ref', '--format=%(refname:short)', 'refs/heads/361-*'], capture_output=True, text=True, check=True)
        return out.stdout.split()

    def worktree(self):
        path = os.path.join(os.path.dirname(self.clone), '.worktrees', 'app-361')
        return path if os.path.exists(path) else None


PRESS = "const wait = (ms) => new Promise((r) => setTimeout(r, ms)), press = async (id) => {{ document.querySelector(`[data-start=${{id}}]`).click(); await wait({}); }};"
SHOWS = {
    'new': ({}, 'null', 361),
    'taken': ({}, "await press('all');", 361),
    'running': ({'slow': 30}, "await press('all');", 361),
    'done': ({}, "await press('all');", 361),
    'failed': ({'refuse': {'mr': 'glab: 403 Forbidden (HTTP 403)'}}, "await press('only');", 361),
    'failed-all': ({'refuse': {'mr': 'glab: 403 Forbidden (HTTP 403)'}}, "await press('all');", 361),
    'left': ({'refuse': {'mr': 'glab: 403 Forbidden (HTTP 403)'}}, "await press('only'); await press('leave');", 361),
    'own': ({}, "const i = document.querySelector('#chat-input'); i.value = 'Find out where the chapter is kept first.'; document.querySelector('#chat-form').requestSubmit(); await wait(4000);", 361),
    'only': ({}, "await press('only');", 361),
    'merged': ({}, 'null', 348),
}


def main(args):
    state, size, dark = (args[2:] + ['new', '1512x945', '1'][len(args) - 2:])[:3]
    gitlab, act, iid = SHOWS[state]
    with StartServer(**gitlab) as server:
        if state == 'taken':
            server.take_name()
        probe = act if act == 'null' else f"(async () => {{ {PRESS.format(4000)} {act} return document.querySelector('#chat-log').innerText; }})()"
        print(json.dumps(look(server, f'#t/101/{iid}', probe, size, os.path.abspath(args[1]), seconds='4', dark=dark, frames=True), indent=1))


if __name__ == '__main__':
    main(sys.argv[1:])
