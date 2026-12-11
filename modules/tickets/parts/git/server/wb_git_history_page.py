"""What the Git screen shows on the right and under History: a file's change, the commits, one commit, what the base has new, and how a merged
ticket was merged."""

import wb_git
import wb_gitlab
from wb_git_history import changed_in, file_change, log, start_of
from wb_git_lanes import OWN, interleave, marked
from wb_git_look import shown, the_looks
from wb_git_run import asked, read
from wb_git_state import commit_of, is_in
from wb_git_told import told
from wb_shared import NotFound

FIRST = 100
MORE = 30
INCOMING_SHOWN = 20


class Pages:
    def __init__(self, app):
        self.looks = the_looks(app)

    def repo(self, query):
        return self.looks.workspace(query)['repo']

    def file(self, query):
        with told():
            return file_change(self.repo(query), blob(query.get('old')), blob(query.get('new')))

    def history(self, query):
        """The branch down to where it starts, and `more` times 30 older commits."""
        workspace = self.looks.workspace(query)
        repo, branch, target = workspace['repo'], workspace['branch'], workspace['target']
        base_name = wb_git.target_ref(repo, target)
        pushed, tip = commit_of(repo, f'refs/remotes/origin/{branch}'), commit_of(repo, base_name)
        base = self.merged_as(workspace, query.get('upto'), tip) or tip
        head = commit_of(repo, f'refs/heads/{branch}') or pushed
        if not head:
            return {'rows': [], 'older': False}
        with told():
            rows, older = branch_rows(repo, head, base, MORE * max(0, int(query.get('more') or 0)))
        not_pushed = set() if workspace['merged'] else set(read(repo, 'rev-list', head, '--not', *filter(None, (pushed, base))).split())
        ends = [('branch', branch, head), ('pushed', f'origin/{branch}', pushed), ('base', base_name if base == tip else target, base)]
        me = asked(repo, 'config', 'user.email')
        return {'rows': [brief(row, me) for row in marked(rows, not_pushed, ends)], 'older': older}

    @staticmethod
    def merged_as(workspace, commit, tip):
        """A merged ticket's history begins at the commit it became on the base, when that's here."""
        known = workspace['merged'] and tip and wb_git.BLOB_ID.match(commit or '') and commit_of(workspace['repo'], commit)
        return commit if known and is_in(workspace['repo'], commit, tip) else None

    def commit(self, query):
        workspace = self.looks.workspace(query)
        repo, wanted = workspace['repo'], query.get('id') or ''
        if not wb_git.BLOB_ID.match(wanted) or not commit_of(repo, wanted):
            raise NotFound('That commit is not on this Mac.')
        with told():
            found = log(repo, wanted, limit=1)[0]
            files = [shown(each) for each in changed_in(repo, wanted)]
        return {**brief({**found, 'body': found['body']}, asked(repo, 'config', 'user.email')), 'body': found['body'], 'files': files,
                'pushed': bool(workspace['merged'] or asked(repo, 'for-each-ref', '--count=1', '--contains', wanted, 'refs/remotes/origin'))}

    def incoming(self, query):
        """The base's commits the branch doesn't have, newest first."""
        workspace = self.looks.workspace(query)
        repo = workspace['repo']
        head, base = wb_git.head_ref(workspace), commit_of(repo, wb_git.target_ref(repo, workspace['target']))
        rows = log(repo, '--first-parent', base, f'^{commit_of(repo, head)}', limit=INCOMING_SHOWN) if head and base else []
        return {'rows': [brief(row, asked(repo, 'config', 'user.email')) for row in rows]}

    def merged(self, query):
        """Who merged the ticket's merge request, when, and as which commit: GitLab says, never git."""
        mr = self.looks.workspace(query)['merged']
        if not mr:
            return None
        told_by = wb_gitlab.api(f"projects/{mr['projectId']}/merge_requests/{mr['iid']}")
        by = told_by.get('merged_by') or told_by.get('merge_user') or {}
        return {'by': by.get('name'), 'you': bool(by) and by.get('username') == self.looks.tickets().me(), 'at': told_by.get('merged_at') or mr['mergedAt'],
                'commit': told_by.get('squash_commit_sha') or told_by.get('merge_commit_sha') or told_by.get('sha'), 'squashed': bool(told_by.get('squash_commit_sha'))}


def branch_rows(repo, head, base, older):
    """(rows, whether there are older ones than shown)."""
    start = start_of(repo, head, base) if base else None
    own = log(repo, '--date-order', head, *([f'^{base}'] if base else []), limit=FIRST + older)
    theirs = log(repo, '--first-parent', base, *([f'^{start}'] if start else []), limit=FIRST + older) if base else []
    rows = interleave(own, theirs)
    if len(own) + len(theirs) > FIRST + older or len(own) == FIRST + older or len(theirs) == FIRST + older:
        return rows[:FIRST + older], True
    if not start:
        return rows, False
    before = log(repo, '--first-parent', start, limit=older + 2)
    rows += [{**row, 'lane': 'before', 'starts': index == 0} for index, row in enumerate(before[:older + 1])]
    return rows, len(before) > older + 1


def brief(row, me):
    """A commit without what only its own page shows."""
    return {**{name: row[name] for name in ('id', 'parents', 'at', 'subject', 'author', 'lane', 'pushed', 'names', 'starts') if name in row}, 'you': bool(me) and row['email'] == me}


def blob(name):
    """A version of a file as the page names it; none for one that isn't there."""
    return name if wb_git.BLOB_ID.match(name or '') and name.strip('0') else None


def routes(app):
    pages = Pages(app)
    return {
        'GET /api/git/file': pages.file,
        'GET /api/git/history': pages.history,
        'GET /api/git/commit': pages.commit,
        'GET /api/git/incoming': pages.incoming,
        'GET /api/git/merged': pages.merged,
    }
