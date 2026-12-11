"""A made-up project for trying the ticket page: a real clone in a throwaway folder and a fake GitLab, so nothing of yours
is touched. Ticket #355 has a branch with changes in many files (some uncommitted, one commit to push) and !177 with threads
of colleagues; #361 isn't started; #348 is merged; #14 is another of yours, in review.

    python3 -I tests/ticket_page.py serve            keeps the server up and prints its address
    python3 -I tests/ticket_page.py shot out.png '#t/101/355/git' [1512x945] [probe]    a picture of the page

Tests use TicketServer and look()."""

import json
import os
import re
import subprocess
import sys
import tempfile
import time

sys.path[:0] = [os.path.dirname(os.path.dirname(os.path.abspath(__file__)))]

from tests.boot import ROOT, BootedServer  # noqa: E402

PROGRAM = os.path.join(ROOT, 'tools', 'build', 'page-check')
HOST = 'https://gitlab.example.com'
PROJECT = 'group/app'
BRANCH = '355-fall-back-to-the-artifact-service'
ME = {'id': 1, 'username': 'tester', 'name': 'Test User'}
LENA = {'id': 2, 'username': 'lena', 'name': 'Lena Novak'}
FOLDERS = ['lib/core/network', 'lib/features/library/data/datasources', 'lib/features/library/data/repositories',
           'lib/features/library/domain/usecases', 'lib/features/library/presentation/widgets', 'test/features/library/data']
TICKETS = {355: 'Fall back to the artifact service URL when a Cloudflare download or cover fails',
           361: 'Remember the last opened chapter', 348: 'Hide unassigned books in the library', 14: 'Return artifact URLs with the book list'}


def git(folder, *args):
    subprocess.run(['git', '-C', folder, '-c', 'user.name=Test User', '-c', 'user.email=test@example.com', *args],
                   check=True, capture_output=True)


def write(folder, path, text):
    full = os.path.join(folder, path)
    os.makedirs(os.path.dirname(full), exist_ok=True)
    with open(full, 'w', encoding='utf-8') as file:
        file.write(text)


def source(name, changed=False, length=90):
    """A made-up Dart file; `changed` edits lines near its top, middle and end."""
    lines = [f"import 'dart:async';", '', f'/// {name}, made up for the test.', f'class {name} {{']
    for n in range(length):
        value = n * 7 + (1 if changed and n % 30 in (4, 5, 6) else 0)
        lines.append(f"  final int value{n} = {value}; // line {n} of {name}")
        if changed and n % 30 == 6:
            lines.append(f"  static const added{n} = Duration(minutes: {n});")
    return '\n'.join(lines + ['}', ''])


def make_clone(folder, files=3, source=source):
    """The clone, on develop, with the ticket's branch in it: checked out, pushed but for its last commit, two files uncommitted.
    source(name, changed) writes a file."""
    # Workbench knows a clone's project by its origin's address, so the made-up origin's folder reads like one.
    origin, clone = os.path.join(folder, 'gitlab.example.com', 'group', 'app.git'), os.path.join(folder, 'code', 'app')
    subprocess.run(['git', 'init', '-q', '--bare', '-b', 'develop', origin], check=True)
    subprocess.run(['git', 'init', '-q', '-b', 'develop', clone], check=True)
    paths = [(f'{place}/{place.split("/")[-1]}_file_{n}.dart', f'{place.split("/")[-1].title()}File{n}') for place in FOLDERS for n in range(files)]
    for path, name in paths:
        write(clone, path, source(name))
    write(clone, 'README.md', '# App\n')
    git(clone, 'add', '.')
    git(clone, 'commit', '-qm', 'Start')
    git(clone, 'remote', 'add', 'origin', origin)
    git(clone, 'push', '-q', 'origin', 'develop')
    git(clone, 'checkout', '-qb', BRANCH)
    for path, name in paths[:-2]:
        write(clone, path, source(name, changed=True))
    git(clone, 'commit', '-qam', 'Fall back to the artifact service')
    git(clone, 'push', '-q', 'origin', BRANCH)
    git(clone, 'fetch', '-q', 'origin')
    write(clone, paths[-2][0], source(paths[-2][1], changed=True))
    git(clone, 'commit', '-qam', 'Remember a failing book for ten minutes')
    write(clone, paths[-1][0], source(paths[-1][1], changed=True))
    write(clone, 'lib/core/network/new_interceptor.dart', source('NewInterceptor', length=20))
    return clone, [path for path, _ in paths]


def merge_request(iid, ticket, state, branch, **more):
    return {'id': iid, 'iid': iid, 'project_id': 101, 'title': TICKETS[ticket], 'state': state, 'draft': False, 'source_branch': branch,
            'target_branch': 'develop', 'web_url': f'{HOST}/{PROJECT}/-/merge_requests/{iid}', 'references': {'full': f'{PROJECT}!{iid}'},
            'author': ME, 'assignees': [ME], 'reviewers': [LENA] if state == 'opened' else [], 'detailed_merge_status': 'discussions_not_resolved',
            'description': f'Closes #{ticket}', 'created_at': '2026-12-01T10:00:00Z', 'updated_at': '2026-12-08T10:00:00Z',
            'merged_at': '2026-12-05T10:00:00Z' if state == 'merged' else None, 'sha': None, 'source_project_id': 101, 'target_project_id': 101, **more}


def note(number, who, body, position=None, resolved=False):
    return {'id': number, 'type': 'DiffNote' if position else 'DiscussionNote', 'body': body, 'author': {**who, 'avatar_url': ''}, 'system': False,
            'created_at': f'2026-12-08T1{number % 10}:00:00Z', 'resolvable': True, 'resolved': resolved, 'resolved_by': None,
            **({'position': position} if position else {})}


def graphql_mr(mr, reviewers=(), threads=(), **more):
    """A merge request as GraphQL answers it for My tickets. reviewers: (person, review state, approved); threads: (person, when)."""
    person = lambda who: {'username': who['username'], 'name': who['name'], 'bot': False}
    return {'iid': str(mr['iid']), 'projectId': mr['project_id'], 'title': mr['title'], 'state': mr['state'], 'draft': mr['draft'], 'description': mr['description'],
            'sourceBranch': mr['source_branch'], 'targetBranch': mr['target_branch'], 'webUrl': mr['web_url'], 'mergedAt': mr['merged_at'],
            'detailedMergeStatus': mr['detailed_merge_status'].upper(), 'conflicts': False, 'shouldBeRebased': False, 'autoMergeEnabled': False, 'headPipeline': {'status': 'SUCCESS'}, 'commitCount': 3,
            'author': person(mr['author']), 'assignees': {'nodes': [person(each) for each in mr['assignees']]},
            'reviewers': {'nodes': [{**person(who), 'mergeRequestInteraction': {'reviewState': state, 'approved': approved, 'updatedAt': '2026-12-08T12:00:00Z'}} for who, state, approved in reviewers]},
            'approvedBy': {'nodes': [person(who) for who, _, approved in reviewers if approved]},
            'discussions': {'pageInfo': {'hasNextPage': False}, 'nodes': [{'resolvable': True, 'resolved': False, 'notes': {'nodes': [
                {'system': False, 'createdAt': at, 'author': person(who), 'systemNoteMetadata': None}]}} for who, at in threads]}, **more}


def each_alone(nodes, mrs):
    """The answers when one merge request is asked for: by GraphQL as My tickets has it, and by REST, without commits to fetch."""
    found = [{'match': rf'(?s)graphql.*fullPath: "{re.escape(one["webUrl"].split("/-/")[0][len(HOST) + 1:])}".*mergeRequests\(iids: \["{one["iid"]}"\]',
              'out': {'data': {'project': {'mergeRequests': {'nodes': [one]}}}}} for one in nodes]
    return found + [{'match': rf'-X GET projects/{one["project_id"]}/merge_requests/{one["iid"]}$', 'out': {**one, 'diff_refs': None}} for one in mrs]


def yours(nodes):
    """The answer to My tickets' one request for your open merge requests."""
    return {'match': r'(?s)graphql.*currentUser', 'out': {'data': {'currentUser': {'authoredMergeRequests': {'nodes': nodes}}}}}


def answers(paths):
    """The fake GitLab's answers, the special ones first, then the boot tests' own."""
    def issue(iid, label):
        return {'id': 9000 + iid, 'project_id': 101, 'iid': iid, 'title': TICKETS[iid], 'description': f'What #{iid} asks for.', 'state': 'opened',
                'web_url': f'{HOST}/{PROJECT}/-/issues/{iid}', 'references': {'full': f'{PROJECT}#{iid}'}, 'author': ME, 'assignees': [ME], 'milestone': None,
                'updated_at': '2026-12-08T10:00:00Z', 'created_at': '2026-11-20T10:00:00Z',
                'labels': [{'name': label, 'color': '#428bca', 'text_color': '#FFFFFF'}] if label else []}
    issues = [issue(355, 'Code: Review'), issue(361, None), issue(348, 'Code: Review'), issue(14, 'Development: In Progress')]
    at = lambda path, line: {'new_path': path, 'old_path': path, 'new_line': line, 'old_line': None, 'position_type': 'text'}
    health = {'iid': '177', 'title': TICKETS[355], 'state': 'opened', 'draft': False, 'sourceBranch': BRANCH, 'targetBranch': 'develop',
              'webUrl': f'{HOST}/{PROJECT}/-/merge_requests/177', 'detailedMergeStatus': 'DISCUSSIONS_NOT_RESOLVED',
              'reviewers': {'nodes': [{'name': 'Lena Novak', 'mergeRequestInteraction': {'reviewState': 'UNREVIEWED', 'approved': False}},
                                      {'name': 'Tom Baker', 'mergeRequestInteraction': {'reviewState': 'APPROVED', 'approved': True}}]},
              'approvedBy': {'nodes': [{'name': 'Tom Baker'}]}, 'resolvableDiscussionsCount': 2, 'resolvedDiscussionsCount': 0,
              'headPipeline': {'status': 'FAILED'}, 'mergeabilityChecks': [{'identifier': 'DISCUSSIONS_NOT_RESOLVED', 'status': 'FAILED'}]}
    run = {'id': 900, 'iid': 9, 'status': 'failed', 'ref': BRANCH, 'sha': 'abcdef1234', 'created_at': '2026-12-08T10:00:00Z', 'source': 'push'}
    node = {'id': 'gid://gitlab/Ci::Pipeline/900', 'iid': '9', 'status': 'FAILED', 'ref': BRANCH, 'sha': run['sha'], 'createdAt': run['created_at'], 'source': 'push',
            'commit': {'title': 'Retry downloads'}, 'stages': {'nodes': [{'name': name, 'status': status.upper()} for name, status in (('check', 'success'), ('test', 'success'), ('build', 'failed'), ('deploy', 'skipped'))]}}
    jobs = [{'id': 1 + n, 'name': name, 'stage': stage, 'status': status, 'duration': 60} for n, (name, stage, status) in enumerate(
        [('analyze', 'check', 'success'), ('unit', 'test', 'success'), ('macos-staging', 'build', 'failed'), ('store', 'deploy', 'skipped')])]
    threads = [{'id': 'd1', 'individual_note': False, 'notes': [note(1, LENA, 'Why ten minutes? The service recovers in two.', at(paths[3], 12))]},
               {'id': 'd2', 'individual_note': False, 'notes': [note(2, LENA, 'Can the README say how to try this?')]}]
    mrs = {355: [merge_request(177, 355, 'opened', BRANCH)], 348: [merge_request(170, 348, 'merged', '348-hide-unassigned-books')],
           14: [merge_request(52, 14, 'opened', '14-return-artifact-urls', detailed_merge_status='mergeable')]}
    facts = [graphql_mr(mrs[355][0], reviewers=[(LENA, 'UNREVIEWED', False)], threads=[(LENA, '2026-12-08T11:00:00Z'), (LENA, '2026-12-08T12:00:00Z')], headPipeline={'status': 'FAILED'}),
             graphql_mr(mrs[14][0], reviewers=[(LENA, 'UNREVIEWED', False)])]
    special = [{'match': r'-X GET issues\?scope=assigned_to_me', 'out': issues}, yours(facts)]
    special += each_alone([*facts, graphql_mr(mrs[348][0])], [one for found in mrs.values() for one in found])
    special += [{'match': rf'issues/{iid}/related_merge_requests', 'out': found} for iid, found in mrs.items()]
    special += [{'match': rf'-X GET projects/101/issues/{one["iid"]}$', 'out': one} for one in issues]
    special.append({'match': r'-X GET projects/\d+/issues/\d+/(notes|resource_\w+_events)\?', 'out': []})
    special += [{'match': r'(?s)graphql.*divergedFromTargetBranch', 'out': {'data': {'project': {'mergeRequest': health}}}},
                {'match': r'pipelines/900/jobs', 'out': jobs}, {'match': r'pipelines/900/bridges', 'out': []}, {'match': r'pipelines/900$', 'out': run},
                {'match': rf'pipelines\?ref={BRANCH}', 'out': [run]}, {'match': r'pipelines\?ref=', 'out': []},
                # The ticket's pipelines (wb_ci_gitlab.rows), and whether a job deploys (wb_ci_gitlab.deploying).
                {'match': rf'(?s)graphql.*pipelines\(ref: \\?"{BRANCH}', 'out': {'data': {'project': {'pipelines': {'nodes': [node]}}}}},
                {'match': r'(?s)graphql.*pipelines\(ref: ', 'out': {'data': {'project': {'pipelines': {'nodes': []}}}}},
                {'match': r'projects/[^/ ]+/deployments\?', 'out': []}]
    special += [{'match': r'merge_requests/177/discussions', 'out': threads}, {'match': r'merge_requests/\d+/discussions', 'out': []},
                {'match': r'-X GET projects/[^/ ]+$', 'out': {'id': 101, 'default_branch': 'develop', 'namespace': {'kind': 'user'}}},
                {'match': r'-X POST markdown', 'out': {'html': '<h2>Background</h2><p>Downloads fail when Cloudflare does.</p>' + '<p>More of the ticket.</p>' * 12}}]
    # One merge request is an object, not the list the boot tests' answer gives; without commits here, so a merged one's can't be fetched.
    special.append({'match': r'-X GET projects/\d+/merge_requests/\d+$', 'out': {'diff_refs': None}})
    with open(os.path.join(ROOT, 'tests', 'offline', 'answers.json'), encoding='utf-8') as file:
        return special + json.load(file)


class TicketServer(BootedServer):
    """The real server over the made-up project. `files`: how many files each folder has; `extra`: answers that come first; `source`:
    source(name, changed) writes the files."""

    def __init__(self, files=3, extra=(), config=None, source=source):
        self.place = tempfile.TemporaryDirectory()
        self.clone, self.paths = make_clone(os.path.realpath(self.place.name), files, source)
        answered = self.answers_file = os.path.join(self.place.name, 'answers.json')
        with open(answered, 'w', encoding='utf-8') as file:
            json.dump([*extra, *answers(self.paths)], file)
        # A chat or a draft started here must never reach the real Claude.
        self.claude_log = os.path.join(self.place.name, 'claude.jsonl')
        path = os.pathsep.join([os.path.join(ROOT, 'tests', 'offline', 'bin'), os.environ['PATH']])
        super().__init__({'roots': [os.path.dirname(self.clone)], **(config or {})},
                         {'WORKBENCH_OFFLINE_ANSWERS': answered, 'PATH': path, 'WORKBENCH_OFFLINE_CLAUDE': self.claude_log})

    def __exit__(self, *_):
        super().__exit__()
        self.place.cleanup()


# The new page is behind a switch kept in the browser, on unless you chose the old one; each look is a new browser.
SWITCH = '/?new-ticket-page=1'
OLD = '/?new-ticket-page=0'


def look(server, address, probe='null', size='1512x945', shot=None, seconds='6', dark='1', new_page=True, frames=False, timeout=120):
    """Opens the page at an address (#t/…), runs a probe in it, and answers page-check's report; `shot` keeps a picture;
    `frames`: as if on screen, with animation frames and polling."""
    env = dict(os.environ, PAGE_SIZE=size, PAGE_DARK=dark, **({'PAGE_SHOT': shot} if shot else {}), **({'PAGE_FRAMES': '1'} if frames else {}))
    url = server.url.rstrip('/') + (SWITCH if new_page else OLD) + address
    done = subprocess.run([PROGRAM, url, seconds, probe], capture_output=True, text=True, timeout=timeout, env=env)
    return json.loads(done.stdout)


def main(args):
    with TicketServer() as server:
        if args[0] == 'serve':
            print(server.url + SWITCH[1:] + '#t/101/355', flush=True)
            while True:
                time.sleep(60)
        size = args[3] if len(args) > 3 else '1512x945'
        print(json.dumps(look(server, args[2], args[4] if len(args) > 4 else 'null', size, os.path.abspath(args[1])), indent=1))


if __name__ == '__main__':
    main(sys.argv[1:] or ['serve'])
