"""A usual day's tickets for trying My tickets: three projects over tests/ticket_page.py's made-up one, a few of them stuck on you,
merged ones to hand over, and two that nobody has.

    python3 -I tests/my_tickets_page.py shot out.png ['#t/101/355'] [1512x945] [probe] [dark 1|0]    a picture, the dropdown open"""

import json
import os
import sys

sys.path[:0] = [os.path.dirname(os.path.dirname(os.path.abspath(__file__)))]

from tests.ticket_page import BRANCH, HOST, LENA, ME, TICKETS, TicketServer, each_alone, graphql_mr, look, merge_request, yours  # noqa: E402

TOM = {'id': 3, 'username': 'tom', 'name': 'Tom Baker'}
PATHS = {101: 'group/app', 102: 'group/app-api', 103: 'group/books-android'}
REVIEW, STAGING = 'Code: Review', 'Testing: Staging Internal Track'
COLUMNS = {101: ['Development: In Progress', REVIEW, STAGING, 'Ready for Release Build'], 102: ['Development: In Progress'], 103: []}
MINE = [(101, 355, TICKETS[355], REVIEW), (102, 14, 'ECUser: Remove the EC migration endpoints', 'Development: In Progress'),
        (101, 352, 'Project: Add a Windows build runner for staging builds', 'Development: In Progress'),
        (101, 353, 'Library: Hide unassigned books instead of deleting them', REVIEW), (101, 351, 'Reader: Keep the page you were on when the text size changes', REVIEW),
        (103, 1166, 'Fw: Android miBooks - Removal by 26 April 2026', None),
        (101, 354, 'Login: Remove EC migration', REVIEW), (101, 348, 'Login: Add forgot password', REVIEW), (101, 347, 'Reader: Add EPUB searching', None),
        (102, 15, 'Scalar API reference requests fail: OpenAPI servers URL has wrong scheme', None), (101, 346, 'Help: Rebuild the help screen', STAGING)]
MERGED = {354: '2026-12-08T09:00:00Z', 348: '2026-12-01T09:00:00Z', 347: '2026-12-05T09:00:00Z', 15: '2026-12-04T09:00:00Z', 346: '2026-11-28T09:00:00Z'}
FREE = [(349, 'Reader: Remove the old page turn animation'), (330, 'Settings: Remove the unused theme file')]


def issue(project, iid, title, label, mine=True):
    return {'id': project * 10000 + iid, 'project_id': project, 'iid': iid, 'title': title, 'description': 'What it asks for.', 'state': 'opened',
            'web_url': f'{HOST}/{PATHS[project]}/-/issues/{iid}', 'references': {'full': f'{PATHS[project]}#{iid}'}, 'author': ME, 'assignees': [ME] if mine else [],
            'milestone': None, 'updated_at': '2026-12-08T10:00:00Z', 'created_at': '2026-11-20T10:00:00Z',
            'labels': [{'name': label, 'color': '#428bca', 'text_color': '#FFFFFF'}] if label else []}


def mr(project, iid, ticket, state, **more):
    path = PATHS[project]
    return merge_request(iid, 355, state, BRANCH if ticket == 355 else f'{ticket}-branch', **{
        'project_id': project, 'web_url': f'{HOST}/{path}/-/merge_requests/{iid}', 'references': {'full': f'{path}!{iid}'},
        'description': f'Closes #{ticket}', 'detailed_merge_status': 'mergeable', 'reviewers': [], 'source_project_id': project, 'target_project_id': project, **more})


def day(mine=MINE):
    """The fake GitLab's answers for these tickets."""
    opened = {355: (mr(101, 177, 355, 'opened'), {'reviewers': [(LENA, 'UNREVIEWED', False)], 'threads': [(LENA, '2026-12-08T11:00:00Z'), (TOM, '2026-12-08T12:00:00Z')]}),
              14: (mr(102, 52, 14, 'opened'), {'reviewers': [(TOM, 'REQUESTED_CHANGES', False)]}),
              352: (mr(101, 178, 352, 'opened'), {'conflicts': True}),
              353: (mr(101, 179, 353, 'opened'), {'reviewers': [(LENA, 'UNREVIEWED', False), (TOM, 'UNREVIEWED', False)]}),
              351: (mr(101, 180, 351, 'opened'), {'reviewers': [(LENA, 'APPROVED', True)]})}
    facts, merged = [graphql_mr(one, **more) for one, more in opened.values()], [mr(project, 1000 + iid, iid, 'merged', merged_at=MERGED[iid]) for project, iid, *_ in mine if iid in MERGED]
    found = [{'match': r'-X GET issues\?scope=assigned_to_me', 'out': [issue(*each) for each in mine]}, yours(facts)]
    found += each_alone([*facts, *map(graphql_mr, merged)], [*(one for one, _ in opened.values()), *merged])
    for project, iid, title, label in mine:
        own = [opened[iid][0]] if iid in opened else [mr(project, 1000 + iid, iid, 'merged', merged_at=MERGED[iid])] if iid in MERGED else []
        found += [{'match': rf'projects/{project}/issues/{iid}/related_merge_requests', 'out': own}, {'match': rf'-X GET projects/{project}/issues/{iid}$', 'out': issue(project, iid, title, label)}]
        if iid != 347:  # GitLab refuses to move this one.
            found.append({'match': rf'-X PUT projects/{project}/issues/{iid}\b', 'out': issue(project, iid, title, label)})
    for project, names in COLUMNS.items():
        lists = [{'position': n, 'label': {'name': name, 'color': '#428bca'}} for n, name in enumerate(names)]
        found.append({'match': rf'-X GET projects/{project}/boards', 'out': [{'name': 'Board', 'lists': lists}] if lists else []})
    taken = {**issue(101, 349, FREE[0][1], None), 'assignees': [TOM]}
    return found + [{'match': r'-X GET projects/101/issues\?state=opened&assignee_id=None', 'out': [issue(101, iid, title, None, False) for iid, title in FREE]},
                    {'match': r'-X GET projects/101/issues/349$', 'out': taken}]


OPEN = """(async () => { const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  for (let n = 0; n < 80 && !(window.WB?.tickets?.mine?.state.value.data?.at && document.querySelector('.mt-tab-next .mt-next')); n += 1) await wait(100);
  %s; await wait(700); return [document.querySelector('.tf-wide')?.offsetWidth, document.querySelector('.tf-list')?.offsetHeight, document.querySelector('.tf-drop')?.offsetHeight]; })()"""


def main(args):
    with TicketServer(extra=day()) as server:
        out, address, size, probe, dark = [*args[1:], *['', '#t/101/355', '1512x945', 'WB.tickets.drop.show()', '1'][len(args) - 1:]]
        report = look(server, address, OPEN % probe, size, os.path.abspath(out), dark=dark, frames=True)
        print(json.dumps({'probe': report['probe'], 'errors': report['errors'], 'bad': [r for r in report['requests'] if r['status'] not in (200, 304)]}, indent=1))


if __name__ == '__main__':
    main(sys.argv[1:])
