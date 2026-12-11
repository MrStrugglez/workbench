"""Merge requests to try: the made-up project of tests/ticket_page.py with a GitLab that merges, refuses or doesn't answer (offline/fake_mrs.py), over
the project's real origin. #355 has !177, #348 the merged !170, #361 isn't started.

    python3 -I tests/mr_page.py shot out.png [state] [1512x945] [dark 1|0]    state: one of STATES below"""

import http.client
import json
import os
import subprocess
import sys
import threading
import time

sys.path[:0] = [os.path.dirname(os.path.dirname(os.path.abspath(__file__)))]

from tests.start_page import StartServer  # noqa: E402
from tests.ticket_page import BRANCH, HOST, LENA, ME, TICKETS, git, look  # noqa: E402

TOM = {'id': 3, 'username': 'tom', 'name': 'Tom Baker'}
SIPHO = {'id': 4, 'username': 'sipho', 'name': 'Sipho Dlamini'}
DESCRIPTION = """Related to #355

- Downloads and covers try Cloudflare first, then the artifact service.
- A cancelled download or a 404 never falls back.
- Developer options has a failure rate to try it with.

How to test: see #355."""
LONG = DESCRIPTION.replace('\n\nHow', '\n- The failure is logged with the book and the source.\n- Covers ask once, not each time the library scrolls.\n- A download ends in a part file, so half a book never opens.\n\n'
                           'Not changed: the API and the cover cache.\n\n' + '\n'.join(f'- Screen {n} was tried by hand.' for n in range(1, 13)) + '\n\nHow')
FAILED, PASSED, RUNS = ([['check', 'success'], ['test', 'success'], ['build', how], ['deploy', last]] for how, last in (('failed', 'skipped'), ('success', 'success'), ('running', 'created')))
NEW_TEXT = 'Title: Library: Fall back to the artifact service when Cloudflare fails\n\n' + DESCRIPTION.replace('- Developer', '- A book that failed on Cloudflare skips it for ten minutes.\n- Developer')
LENAS = ['REQUESTED_CHANGES', False, '2026-12-08T12:00:00Z']


def said(number, who, words, position=None, resolvable=True, system=False, resolved=False, at=None):
    return {'id': number, 'type': 'DiffNote' if position else 'DiscussionNote' if resolvable else None, 'body': words, 'author': who, 'system': system, 'resolvable': resolvable, 'resolved': resolved,
            'resolved_by': ME if resolved else None, 'created_at': at or f'2026-12-08T1{number % 10}:00:00Z', **({'position': position} if position else {})}


def talk(*notes):
    return {'id': f'd{notes[0]["id"]}', 'individual_note': False, 'notes': list(notes)}


def event(number, who, words, at):
    return {'id': f'e{number}', 'individual_note': True, 'notes': [said(number, who, words, resolvable=False, system=True, at=at)]}


def merge_request(iid, ticket, state, branch, sha, **more):
    about = more.pop('about', {})
    return {'id': iid, 'iid': iid, 'project_id': 101, 'title': TICKETS[ticket], 'description': f'Related to #{ticket}', 'state': state, 'draft': False, 'source_branch': branch, 'target_branch': 'develop',
            'web_url': f'{HOST}/group/app/-/merge_requests/{iid}', 'references': {'full': f'group/app!{iid}'}, 'author': ME, 'assignees': [ME], 'reviewers': [], 'labels': ['App'],
            'milestone': {'id': 5, 'title': '2026.5'}, 'created_at': '2026-12-07T10:00:00Z', 'updated_at': '2026-12-08T10:00:00Z', 'merged_at': None, 'sha': sha, 'lock_version': None,
            'merge_when_pipeline_succeeds': False, 'squash': True, 'force_remove_source_branch': True, 'source_project_id': 101, 'target_project_id': 101, 'is': {'pipeline': 'success', 'stages': PASSED, **about}, **more}


class MrServer(StartServer):
    """`state`: one of STATES; more: what GitLab does (refuse, silent, slow, meanwhile, …: offline/fake_mrs.py)."""

    def __init__(self, state='review', config=None, **more):
        super().__init__(config=config)
        self.mrs = os.path.join(self.place.name, 'mrs-on-gitlab.json')
        self.env['WORKBENCH_OFFLINE_MRS'] = self.mrs
        head, base = self.rev(f'origin/{BRANCH}'), self.rev('develop')
        place = {'new_path': self.paths[3], 'old_path': self.paths[3], 'new_line': 12, 'old_line': None, 'position_type': 'text', 'head_sha': head, 'base_sha': base}
        threads = [event(41, ME, 'added 1 commit\n\n<ul><li>abc</li></ul>\n\n[Compare](/x)', '2026-12-07T11:00:00Z'), event(42, ME, 'requested review from @lena and @tom', '2026-12-07T12:00:00Z'),
                   talk(said(1, LENA, 'Does this also fall back when the reader loses their connection? That would ask the service for nothing.', place)),
                   event(43, TOM, 'approved this merge request', '2026-12-08T11:30:00Z'), talk(said(2, TOM, 'Please mention the fallback in the release notes, support will ask.'))]
        mrs = {'101/177': merge_request(177, 355, 'opened', BRANCH, head, description=DESCRIPTION, reviewers=[LENA, TOM],
                                        about={'pipeline': 'failed', 'stages': FAILED, 'reviews': {'tom': ['APPROVED', True, '2026-12-08T11:30:00Z']}}),
               '101/170': merge_request(170, 348, 'merged', '348-hide-unassigned-books', base, merged_at='2026-12-09T10:00:00Z', merge_user=ME, squash_commit_sha=base, reviewers=[TOM])}
        colours = {'App': '#1f75cb', 'Bug': '#c91c00', 'Feature': '#108548', 'Code: Review': '#7a4fc0'}
        self.keep({'origin': self.origin, 'mrs': mrs, 'talk': {'101/177': threads}, 'people': [ME, LENA, TOM, SIPHO], 'labels': [{'name': name, 'color': color, 'text_color': '#FFFFFF'} for name, color in colours.items()],
                   'milestones': [{'id': 5, 'title': '2026.5'}, {'id': 6, 'title': '2026.6'}], 'project': {'squash_option': 'default_off', 'needs': ['pipeline', 'threads']}, 'writes': [], 'refuse': {},
                   'silent': {}, 'slow': {}})
        with open(f'{self.claude_log}.answers', 'w', encoding='utf-8') as file:
            json.dump([['title and the description of a GitLab merge request', NEW_TEXT]], file)
        STATES[state](self)
        self.change(lambda now: now.update(more))

    def rev(self, name):
        return subprocess.run(['git', '-C', self.clone, 'rev-parse', name], check=True, capture_output=True, text=True).stdout.strip()

    # What GitLab has

    def keep(self, state):
        with open(self.mrs, 'w', encoding='utf-8') as file:
            json.dump(state, file)

    def now(self):
        with open(self.mrs, encoding='utf-8') as file:
            return json.load(file)

    def change(self, act):
        state = self.now()
        act(state)
        self.keep(state)

    def mr(self, iid=177, **changes):
        if changes:
            self.change(lambda state: state['mrs'][f'101/{iid}'].update(changes))
        return self.now()['mrs'][f'101/{iid}']

    def about(self, iid=177, **changes):
        self.change(lambda state: state['mrs'][f'101/{iid}']['is'].update(changes))

    def writes(self, what=None):
        return [each for each in self.now()['writes'] if what in (None, each['what'])]

    def settle_all(self):
        def act(state):
            for each in state['talk']['101/177']:
                for note in each['notes']:
                    note['resolved'] = note['resolvable']
        self.change(act)

    def push_all(self):
        git(self.clone, 'add', '.')
        git(self.clone, 'commit', '-qm', 'Try the service first for a failing book')
        git(self.clone, 'push', '-q', 'origin', BRANCH)

    def push_by_someone(self):
        """A commit of a colleague's on the branch, that this clone doesn't know of. Answers it."""
        done = subprocess.run(['git', '-C', self.origin, '-c', 'user.name=Lena', '-c', 'user.email=l@x', 'commit-tree', f'{BRANCH}^{{tree}}', '-p', BRANCH, '-m', 'Mine too'], check=True, capture_output=True, text=True)
        git(self.origin, 'update-ref', f'refs/heads/{BRANCH}', done.stdout.strip())
        return done.stdout.strip()

    def on_cue(self, *acts):
        """Does each when the page says so: `await cue(0)` in a probe, and the page goes on once it's done."""
        def wait(number, act):
            path = f'{self.mrs}.cue-{990 + number}'
            while not os.path.exists(path) and os.path.exists(self.mrs):
                time.sleep(0.05)
            if os.path.exists(path):
                try:
                    act()
                finally:
                    os.remove(path)
        for number, act in enumerate(acts):
            threading.Thread(target=wait, args=(number, act), daemon=True).start()

    def here(self):
        """Everything of yours on this Mac that a merge must leave alone."""
        read = lambda *args: subprocess.run(['git', '-C', self.clone, *args], check=True, capture_output=True, text=True).stdout
        return read('status', '--porcelain', '-uall'), read('diff'), read('for-each-ref', 'refs/heads'), read('symbolic-ref', 'HEAD'), read('stash', 'list'), read('worktree', 'list')

    def post(self, path, **body):
        """(status, answer) of a write, as the page sends it for #355 and !177."""
        connection = http.client.HTTPConnection('127.0.0.1', self.port, timeout=120)
        headers = {'Host': f'127.0.0.1:{self.port}', 'Content-Type': 'application/json', 'X-Workbench': '1'}
        connection.request('POST', f'/api/mr/{path}', json.dumps({'projectId': 101, 'iid': 355, 'mrProject': 101, 'mr': 177, **body}), headers)
        response = connection.getresponse()
        answer = json.loads(response.read())
        connection.close()
        return response.status, answer

    def ask(self, path):
        return json.loads(self.get(path, timeout=60)[1])

    def page(self, iid=355):
        return self.ask(f'/api/mr/page?projectId=101&iid={iid}')


# Each state as docs/ticket-revamp/screens/mr-<state>.jpg shows it

def ready_to_merge(server):
    server.push_all()
    server.settle_all()
    server.about(pipeline='success', stages=PASSED, reviews={'tom': ['APPROVED', True, '2026-12-08T11:30:00Z'], 'lena': ['APPROVED', True, '2026-12-08T11:40:00Z']})


def merge_unpushed(server):
    server.settle_all()
    server.about(pipeline='success', stages=PASSED, reviews={'tom': ['APPROVED', True, '2026-12-08T11:30:00Z'], 'lena': ['APPROVED', True, '2026-12-08T11:40:00Z']})


def no_reviewer(server):
    server.mr(reviewers=[])
    server.about(pipeline='success', stages=PASSED, reviews={})
    server.change(lambda state: state['talk'].update({'101/177': state['talk']['101/177'][:1]}))


def ready(server):
    no_reviewer(server)
    server.push_all()


def changes(server):
    server.push_all()
    server.about(pipeline='success', stages=PASSED, reviews={'tom': ['APPROVED', True, '2026-12-08T11:30:00Z'], 'lena': LENAS})
    server.change(lambda state: state['talk']['101/177'].pop())


def started(server):
    no_reviewer(server)
    server.about(commits=0, pipeline=None)
    server.mr(description='Related to #355')


def none(server):
    server.change(lambda state: state['mrs'].pop('101/177'))


def conflicts(server):
    ready_to_merge(server)
    server.about(conflict=True)


def running(server):
    ready_to_merge(server)
    server.about(pipeline='running', stages=RUNS)


def approvals(server):
    """As a paid GitLab counts them."""
    server.about(approvals=[2, 1])


def waiting(server):
    ready_to_merge(server)
    server.about(reviews={})


def closed(server):
    server.mr(state='closed')


def draft_mr(server):
    ready_to_merge(server)
    server.mr(title=f'Draft: {TICKETS[355]}')


def names(server):
    """Everything as long as it gets."""
    long = {'id': 5, 'username': 'wilhelmina', 'name': 'Wilhelmina Konstantinopoulou-Featherstonehaugh'}
    server.mr(title='Synchronisierungsbenachrichtigungseinstellungen: ' + 'fall back to the artifact service URL when a Cloudflare download or cover fails ' * 2, reviewers=[long, TOM],
              labels=['App', 'Some::A scoped label that is rather long'], target_branch='develop', milestone={'id': 5, 'title': 'The release after the one after the summer of 2026'})
    server.change(lambda state: state['people'].append(long))
    server.change(lambda state: state['talk']['101/177'].append(talk(said(9, long, 'https://gitlab.example.com/' + 'a-very-long-address/' * 12))))


STATES = {'review': lambda server: None, 'approvals': approvals, 'started': started, 'ready': ready, 'unpushed': no_reviewer, 'changes': changes, 'conflicts': conflicts, 'running': running, 'merge': ready_to_merge,
          'merge-unpushed': merge_unpushed, 'merge-ask': merge_unpushed, 'long': lambda server: server.mr(description=LONG), 'draft': lambda server: None, 'edit': lambda server: None,
          'merged': lambda server: None, 'none': none, 'no-branch': lambda server: None, 'waiting': waiting, 'closed': closed, 'is-draft': draft_mr, 'names': names}
TICKET = {'merged': 348, 'no-branch': 361}
WAIT = "const wait = (ms) => new Promise((r) => setTimeout(r, ms)), until = async (find) => { for (let n = 0; n < 200 && !find(); n += 1) await wait(50); }, $ = (s) => document.querySelector(s);"
ACTS = {'merge-ask': "await until(() => $('[data-mr=merge]')); $('[data-mr=merge]').click(); await wait(500);", 'edit': "await until(() => $('[data-mr=edit]')); $('[data-mr=edit]').click(); await wait(500);",
        'draft': "await until(() => $('[data-mr=draft]')); $('[data-mr=draft]').click(); await until(() => $('[data-mr=title]')); await wait(500);"}


def main(args):
    state, size, dark = (args[2:] + ['review', '1512x945', '1'][len(args) - 2:])[:3]
    with MrServer(state) as server:
        probe = f"(async () => {{ {WAIT} {ACTS.get(state, '')} return $('.mq-box')?.innerText; }})()"
        report = look(server, f"#t/101/{TICKET.get(state, 355)}/merge-request", probe, size, os.path.abspath(args[1]), seconds='4', dark=dark, frames=True)
        print(json.dumps({name: report[name] for name in ('errors', 'requests', 'probe')}, indent=1))


if __name__ == '__main__':
    main(sys.argv[1:])
