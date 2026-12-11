"""The review of tests/review_page.py with comments in every state, and a GitLab whose threads on !177 really change when you
answer or resolve one. Claude and GitLab are both stand-ins (tests/offline): nothing leaves this computer.

    python3 -I tests/comments_page.py shot out.png '#t/101/355/comments' [1512x945] [probe] [dark: 1 or 0]"""

import json
import os
import subprocess
import sys

sys.path[:0] = [os.path.dirname(os.path.dirname(os.path.abspath(__file__)))]

from tests.review_page import KEY, ReviewServer  # noqa: E402
from tests.test_page import build_page_check  # noqa: E402
from tests.ticket_page import BRANCH, LENA, ME, look, merge_request, note  # noqa: E402

TOM = {'id': 3, 'username': 'tom', 'name': 'Tom Baker'}


def on(path, line):
    return {'new_path': path, 'old_path': path, 'new_line': line, 'old_line': None, 'position_type': 'text'}


class CommentServer(ReviewServer):
    """To answer on GitLab: Lena's d1d1d1 (on a line) and Tom's d2d2d2 (on none), or `threads`. Claude answered c1; c2 waits."""

    def __init__(self, threads=None, **more):
        super().__init__(**more)
        self.threads_file = os.path.join(self.place.name, 'threads.json')
        self.env['WORKBENCH_OFFLINE_THREADS'] = self.threads_file
        self.gitlab(writes=[], threads=threads(self.paths) if threads else [
            {'id': 'd1d1d1', 'individual_note': False, 'notes': [note(1, LENA, 'Why ten minutes? The service recovers in two.', on(self.paths[3], 9))]},
            {'id': 'd2d2d2', 'individual_note': False, 'notes': [note(2, TOM, 'Approved. Can the README say how to try this? Support will ask.')]},
            {'id': 'd3d3d3', 'individual_note': False, 'notes': [note(3, LENA, 'Is the cache cleared too?', on(self.paths[4], 9)), note(4, ME, 'Yes, on sign out.')]},
            {'id': 'd4d4d4', 'individual_note': False, 'notes': [{**note(5, TOM, 'A typo in the name.', on(self.paths[4], 10), resolved=True), 'resolved_by': TOM}]}])
        with open(self.answers_file, encoding='utf-8') as file:
            answers = json.load(file)
        commit = lambda name: subprocess.run(['git', '-C', self.clone, 'rev-parse', name], check=True, capture_output=True, text=True).stdout.strip()
        refs = {'base_sha': commit('origin/develop'), 'start_sha': commit('origin/develop'), 'head_sha': commit(f'origin/{BRANCH}')}
        with open(self.answers_file, 'w', encoding='utf-8') as file:
            json.dump([{'match': r'-X GET projects/\d+/merge_requests/177$', 'out': {**merge_request(177, 355, 'opened', BRANCH), 'diff_refs': refs}}, *answers], file)

    def gitlab(self, **change):
        """GitLab's side: { threads, writes, down }, changed or only read."""
        state = {}
        if os.path.exists(self.threads_file):
            with open(self.threads_file, encoding='utf-8') as file:
                state = json.load(file)
        if change:
            state.update(change)
            with open(self.threads_file, 'w', encoding='utf-8') as file:
                json.dump(state, file)
        return state

    def says(self, thread, who, body, number=8):
        """A colleague writes in a thread."""
        threads = self.gitlab()['threads']
        next(each for each in threads if each['id'] == thread)['notes'].append(note(number, who, body))
        self.gitlab(threads=threads)

    def told_claude(self):
        try:
            with open(self.claude_log, encoding='utf-8') as file:
                return [json.loads(line) for line in file]
        except FileNotFoundError:
            return []

    def think(self, seconds):
        with open(f'{self.claude_log}.slow', 'w', encoding='utf-8') as file:
            file.write(str(seconds))

    def threads(self):
        return {thread['id']: thread for thread in self.review_data(KEY).get('threads', [])}


def main(args):
    build_page_check()
    with CommentServer() as server:
        size, probe, dark = (args[3:] + ['1512x945', 'null', '1'][len(args[3:]):])
        report = look(server, args[2], probe, size, os.path.abspath(args[1]), dark=dark, frames=True, seconds='4')
        print(json.dumps({name: report[name] for name in ('errors', 'requests', 'probe')}, indent=1))


if __name__ == '__main__':
    main(sys.argv[1:])
