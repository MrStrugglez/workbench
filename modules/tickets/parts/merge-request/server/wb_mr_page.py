"""The merge request's screen, as the page reads it (docs/ticket-revamp/specs/merge-request.md): the ticket's main merge request with what
blocks it, its talk and its details; or what's needed to make one. Writing to it is in wb_mr_actions."""

from concurrent.futures import ThreadPoolExecutor

import wb_git
import wb_gitlab
import wb_mr_gitlab as on_gitlab
import wb_mr_talk
from wb_mr_box import box
from wb_mr_drafts import uncredited
from wb_shared import Conflict, ticket_ids

CHOICES = {'people': on_gitlab.people, 'labels': on_gitlab.labels, 'milestone': on_gitlab.milestones}


class MrPage:
    def __init__(self, app):
        self.tickets = app.service('tickets')

    def desk(self):
        return self.tickets.mr_desk

    def page(self, query):
        """{kind: 'mr' | 'none' (a branch without one) | 'nobranch', …}"""
        ids = ticket_ids(query)
        ticket, workspace = self.tickets.ticket(*ids), self.tickets.workspace(*ids)
        mr = workspace['mr'] or workspace['merged']
        return self.shown(ticket, workspace, mr) if mr else self.without(ticket, workspace)

    # With one

    def shown(self, ticket, workspace, mr):
        project_id, iid, project = mr['projectId'], mr['iid'], mr['webUrl'].split('/-/merge_requests/')[0].split('://', 1)[-1].split('/', 1)[-1]
        with ThreadPoolExecutor(max_workers=8) as pool:
            rest = pool.submit(on_gitlab.read, project_id, iid)
            facts = pool.submit(self.desk().look, ticket, mr)
            approvals = pool.submit(on_gitlab.approvals, project, iid)
            more = pool.submit(on_gitlab.more, project, iid)
            talk = pool.submit(wb_mr_talk.talk, project_id, iid, workspace['repo'])
            option = pool.submit(on_gitlab.squash_option, project_id)
            rest, more, facts = rest.result(), more.result(), facts.result()
            known = {label['name']: label for label in (on_gitlab.or_none(on_gitlab.labels, project_id) or [] if rest['labels'] else [])}
            html = on_gitlab.drawn(project_id, iid, project, rest['description'])
        stages = more['stages']
        failed_at = next((stage['name'] for stage in stages if stage['status'] == 'failed'), None)
        mr = {**facts, 'approvals': approvals.result(), 'failedAt': failed_at, 'canMerge': rest['canMerge'], 'state': rest['state'], 'autoMerge': rest['autoMerge']}
        work = self.work(workspace, rest)
        return {
            'kind': 'mr', 'key': workspace['key'], **rest, 'project': project, 'html': html, 'labels': [known.get(name) or {'name': name, 'color': None, 'textColor': None} for name in rest['labels']],
            'me': wb_gitlab.me().get('id'), 'host': wb_gitlab.host(), 'commits': facts['commits'], 'pipeline': facts['pipeline'], 'stages': stages, 'reviews': facts['reviews'], 'approvals': mr['approvals'], 'work': work,
            'worktree': bool(workspace['worktree']), 'branchExists': more['branchExists'], 'box': box(mr, work), 'talk': self.waiting(mr, talk.result()), 'board': self.desk().board(ticket),
            **self.squashing(rest, option.result(), more['message']),
        }

    def waiting(self, mr, talk):
        """The talk, with who each open thread waits for: by the rule of the next step."""
        said = [entry for entry in talk if entry['kind'] != 'event']
        yours = self.tickets.waiting_threads(mr, said)
        return [{**entry, 'waits': entry['id'] in yours} if entry['kind'] != 'event' else entry for entry in talk]

    @staticmethod
    def squashing(mr, option, message):
        """The box as first ticked, whether it can be changed, and the message: GitLab's own, else the title."""
        forced = option in ('never', 'always')
        return {'squash': option == 'always' if forced else mr['squash'], 'squashForced': forced, 'squashMessage': uncredited(message).strip() or mr['title']}

    @staticmethod
    def work(workspace, mr):
        """What's on this Mac and not in it: {files, commits}."""
        files = len(workspace['uncommitted']) if workspace['repo'] and workspace['folder'] else 0
        if mr['state'] != 'merged' or not workspace['repo']:
            return {'files': files, 'commits': len(workspace.get('unpushedCommits') or [])}
        repo, branch = workspace['repo'], workspace['branch']
        if not workspace['localBranch'] or not wb_git.rev(repo, mr['sha']):
            return {'files': files, 'commits': 0}
        return {'files': files, 'commits': len(wb_git.commits_not_in(repo, f'refs/heads/{branch}', mr['sha'], wb_git.target_ref(repo, workspace['target'])))}

    # Without

    def without(self, ticket, workspace):
        repo, branch, closed = workspace['repo'], workspace['branch'], self.desk().closed(ticket)
        said = {'key': workspace['key'], 'closed': closed and {name: closed[name] for name in ('iid', 'webUrl')}}
        head = wb_git.head_ref(workspace) if repo else None
        if not head:
            return {**said, 'kind': 'nobranch'}
        board, is_shared = self.desk().board(ticket), workspace['localBranch'] and workspace['remoteBranch']
        return {
            **said, 'kind': 'none', 'branch': branch, 'target': workspace['target'], 'title': self.desk().title_of(ticket), 'description': f"Related to #{ticket['iid']}",
            'commits': wb_git.count_between(repo, wb_git.target_ref(repo, workspace['target']), head), 'toPush': len(workspace['unpushedCommits']), 'shared': workspace['remoteBranch'],
            'toPull': wb_git.count_between(repo, branch, f'origin/{branch}') if is_shared else 0, 'files': len(workspace['uncommitted']) if workspace['folder'] else 0,
            'column': board and board['columns']['progress'], 'card': board and board['card'],
        }

    def choices(self, query):
        """What a detail can be; asked when you press its Edit."""
        if query.get('what') not in CHOICES or not str(query.get('mrProject', '')).isdigit():
            raise Conflict('There is nothing to choose there.')
        return CHOICES[query['what']](int(query['mrProject']))


_made = []


def the_page(app):
    if not _made:
        _made.append(MrPage(app))
    return _made[0]


def routes(app):
    page = the_page(app)
    return {'GET /api/mr/page': page.page, 'GET /api/mr/choices': page.choices}
