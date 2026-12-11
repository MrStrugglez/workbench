"""A ticket's Git screen over tests/ticket_page.py's made-up project: #355's branch in its own worktree, with two uncommitted files, a commit to push and
three new commits on develop. Git is real (the made-up GitLab is a bare repository), Claude and macOS's open are stand-ins.

    python3 -I tests/git_page.py shot out.png [state] [1512x945] [dark 1|0]    state: one of SHOWS"""

import json
import os
import shutil
import subprocess
import sys

sys.path[:0] = [os.path.dirname(os.path.dirname(os.path.abspath(__file__)))]

from tests.ticket_page import BRANCH, TicketServer, git, look, source, write  # noqa: E402

PROJECT = 'group/app'
FIRST, SECOND = 'lib/core/network/network_file_1.dart', 'lib/features/library/data/repositories/a_rather_long_name_for_a_repository_impl.dart'
TOUCHED = 'lib/core/network/network_file_0.dart'  # the branch changed it too


def out(folder, *args):
    return subprocess.run(['git', '-C', folder, *args], check=True, capture_output=True, text=True).stdout.strip()


class GitServer(TicketServer):
    """behind: new commits on develop; conflict: one of them conflicts; dirty: uncommitted files; setup: the project's setup command."""

    def __init__(self, behind=3, conflict=False, dirty=True, pushed=False, setup='', config=None, **how):
        super().__init__(config={**(config or {}), 'worktreeSetup': {PROJECT: {'copy': ['config/*.env'], 'setup': setup}}}, **how)
        self.origin = os.path.join(self.place.name, 'gitlab.example.com', 'group', 'app.git')
        self.opened_log = os.path.join(self.place.name, 'opened.txt')
        self.env['WORKBENCH_OFFLINE_OPEN'] = self.opened_log
        for name, value in (('user.name', 'Test User'), ('user.email', 'test@example.com'), ('commit.gpgsign', 'false'), ('core.hooksPath', os.path.join(self.clone, '.git', 'hooks'))):
            git(self.clone, 'config', name, value)
        os.remove(os.path.join(self.clone, 'lib/core/network/new_interceptor.dart'))
        git(self.clone, 'checkout', '-q', '-f', 'develop')
        self.colleague(behind, conflict)
        self.worktree = os.path.realpath(os.path.join(os.path.dirname(self.clone), '.worktrees', 'app-355'))
        git(self.clone, 'worktree', 'add', '-q', self.worktree, BRANCH)
        if pushed:
            git(self.worktree, 'push', '-q', 'origin', BRANCH)
        if dirty:
            write(self.worktree, FIRST, source('NetworkFile1', changed=True).replace('line 40 of', 'line 40, edited, of'))
            write(self.worktree, SECOND, source('Repository', length=20))

    def colleague(self, count, conflict=False, branch='develop'):
        """Someone else's commits on GitLab; this Mac fetched them when they're develop's."""
        theirs = os.path.join(self.place.name, 'theirs')
        if not os.path.isdir(theirs):
            subprocess.run(['git', 'clone', '-q', self.origin, theirs], check=True, capture_output=True)
        git(theirs, 'fetch', '-q')
        git(theirs, 'checkout', '-q', '-B', 'work', f'origin/{branch}')
        for number in range(count):
            if conflict and not number:
                write(theirs, TOUCHED, source('NetworkFile0').replace('= 35; // line 5 of', '= 35; // line 5, theirs, of'))
            else:
                write(theirs, f'docs/{branch}-{number}.md', f'From a colleague, {number}, after {out(theirs, "rev-parse", "HEAD")}\n')
            git(theirs, 'add', '.')
            subprocess.run(['git', '-C', theirs, '-c', 'user.name=Robert Reeler', '-c', 'user.email=robert@example.com', 'commit', '-qm',
                            ['Library: Sort a series by volume number', 'Login: Remove EC migration', 'Reader: Keep the page when the screen rotates'][number % 3]], check=True)
        git(theirs, 'push', '-q', 'origin', f'work:{branch}')
        if branch == 'develop':
            git(self.clone, 'fetch', '-q', 'origin')

    def told(self):
        try:
            with open(self.claude_log, encoding='utf-8') as file:
                return [json.loads(line)['text'] for line in file]
        except FileNotFoundError:
            return []

    def opened(self):
        try:
            with open(self.opened_log, encoding='utf-8') as file:
                return file.read().splitlines()
        except FileNotFoundError:
            return []

    def hook(self, name, script):
        path = os.path.join(self.clone, '.git', 'hooks', name)
        os.makedirs(os.path.dirname(path), exist_ok=True)
        with open(path, 'w', encoding='utf-8') as file:
            file.write(f'#!/bin/sh\n{script}\n')
        os.chmod(path, 0o755)


def merge_then_go_on(server):
    """A branch with a merge of develop in it."""
    git(server.worktree, 'merge', '-q', '--no-edit', 'origin/develop')
    write(server.worktree, 'lib/after.dart', source('After', length=8))
    git(server.worktree, 'add', 'lib/after.dart')
    git(server.worktree, 'commit', '-qm', 'Do not fall back on cancel or 404')
    server.colleague(2)


def pulls(server):
    server.colleague(2, branch=BRANCH)
    git(server.clone, 'fetch', '-q')


def merged_348(server):
    """#348's branch in its worktree, squashed on develop by its merge request."""
    path = os.path.join(os.path.dirname(server.worktree), 'app-348')
    git(server.clone, 'worktree', 'add', '-q', '-b', '348-hide-unassigned-books', path, 'develop')
    for number, title in enumerate(('Add the filter', 'Hide them in the list too')):
        write(path, f'lib/hide_{number}.dart', source('Hide', length=5))
        git(path, 'add', '.')
        subprocess.run(['git', '-C', path, 'commit', '-qm', title], check=True, env={**os.environ, 'GIT_COMMITTER_DATE': '2026-12-04T10:00:00Z', 'GIT_AUTHOR_DATE': '2026-12-04T10:00:00Z'})
    with open(server.answers_file, encoding='utf-8') as file:
        answers = json.load(file)
    answers.insert(0, {'match': r'merge_requests/170$', 'out': {'iid': 170, 'project_id': 101, 'state': 'merged', 'merged_by': {'username': 'tester', 'name': 'Test User'}, 'merged_at': '2026-12-05T10:00:00Z',
                                                               'squash_commit_sha': out(server.clone, 'rev-parse', 'origin/develop'),
                                                               'diff_refs': {'base_sha': out(path, 'rev-parse', 'HEAD~2'), 'start_sha': out(path, 'rev-parse', 'HEAD~2'),
                                                                             'head_sha': out(path, 'rev-parse', 'HEAD')}}})
    with open(server.answers_file, 'w', encoding='utf-8') as file:
        json.dump(answers, file)


def conflicts(server):
    """A merge of develop stopped at its conflicts, started by hand."""
    subprocess.run(['git', '-C', server.worktree, '-c', 'user.name=Test User', '-c', 'user.email=test@example.com', 'merge', '-q', 'origin/develop'], capture_output=True)


def resolved(server):
    conflicts(server)
    write(server.worktree, TOUCHED, source('NetworkFile0', changed=True).replace('line 5 of', 'line 5, from both, of'))


CELL = "document.querySelector('.tg [data-cell={}]').click();"
TAB = "[...document.querySelectorAll('.tg-tabs button')][1].click(); await wait(1500);"
# state: (the server, what's done to it first, what's pressed, the ticket)
SHOWS = {
    'wip': ({}, None, '', 355),
    'history': ({}, merge_then_go_on, TAB + "document.querySelector('.tg-commit-row:not(.is-base)').click();", 355),
    'clean': ({'dirty': False, 'pushed': True, 'behind': 0}, None, '', 355),
    'to-push': ({'dirty': False}, None, '', 355),
    'update': ({}, None, CELL.format('base'), 355),
    'will-conflict': ({'conflict': True}, None, CELL.format('base'), 355),
    'pull': ({}, pulls, '', 355),
    'lent': ({'dirty': False, 'pushed': True, 'behind': 0}, None, CELL.format('folder') + "await wait(300); document.querySelector('.tg-item').click(); await wait(3000);", 355),
    'worktree': ({'setup': 'true'}, None, CELL.format('folder'), 355),
    'setup-failed': ({'setup': 'echo no such package; false'}, None,
                     CELL.format('folder') + "await wait(300); document.querySelector('.tg-menu .link-button').click(); await wait(5000);", 355),
    'branch': ({}, None, CELL.format('branch'), 355),
    'merged': ({}, merged_348, '', 348),
    'none': ({}, None, '', 361),
    'gone': ({'dirty': False}, lambda server: shutil.rmtree(server.worktree), '', 355),
    'conflicts': ({'conflict': True}, conflicts, '', 355),
    'resolved': ({'conflict': True}, resolved, '', 355),
    'discard': ({}, None, "document.querySelector('.tg-file.on .tg-row-discard').click();", 355),
    'more': ({}, None, CELL.format('more'), 355),
    'stashed': ({}, None, CELL.format('more') + "await wait(300); document.querySelector('.tg-item').click(); await wait(2500);", 355),
}


def main(args):
    state, size, dark = (args[2:] + ['wip', '1512x945', '1'][len(args) - 2:])[:3]
    how, first, act, iid = SHOWS[state]
    with_server = GitServer(**how)
    if first:
        first(with_server)
    with with_server as server:
        probe = f"(async () => {{ const wait = (ms) => new Promise((r) => setTimeout(r, ms)); await wait(2500); {act} await wait(1500); return document.querySelector('.tg')?.innerText; }})()"
        print(json.dumps(look(server, f'#t/101/{iid}/git', probe, size, os.path.abspath(args[1]), seconds='2', dark=dark, frames=True), indent=1))


if __name__ == '__main__':
    main(sys.argv[1:])
