"""The server side of a ticket's Changes and Review tabs: the diff (wb_compare), your local review (wb_reviews) and
sending it to the ticket's chat, a self-review by Claude, and GitLab's threads on the ticket's MR. Answering on GitLab
is posted as you, only from Workbench's buttons; Claude may draft a reply's text for you to edit, it never posts."""

import os

import wb_compare
import wb_git
import wb_gitlab
from wb_reviews import HOW_TO_ANSWER, Reviews
from wb_shared import Conflict, NotFound, one_shot, ticket_ids


class Review:
    """Also this module's service: others read reviews through `store` (Reviews)."""

    def __init__(self, app):
        self.app = app
        self.store = Reviews(os.path.join(app.data, 'reviews'))

    def on_reply(self, chat, text):
        """Claude's replies to review comments and its suggested comments, read back from what it wrote."""
        if chat.meta.get('ticket'):
            self.store.apply_replies(chat.meta['ticket'], text)
            self.store.apply_suggestions(chat.meta['ticket'], text, chat.meta['cwd'])

    def questions(self, tickets):
        """For the Dashboard: each open review comment whose last reply is Claude asking you something."""
        found = []
        for ticket in tickets:
            key = f"{ticket['projectId']}-{ticket['iid']}"
            for thread in self.store.load(key)['threads']:
                last = thread['replies'][-1] if thread['replies'] else None
                if thread['status'] == 'open' and last and last['who'] == 'claude' and last.get('verdict') == 'question':
                    found.append({'kind': 'question', 'ticket': key, 'title': ticket['title'], 'at': last.get('at'),
                                  'what': f"Asked about a review comment: {last['body'][:200]}", 'mark': '?'})
        return found

    # Changes

    def changes(self, project_id, iid, query):
        workspace = self.app.service('tickets').require_repo(project_id, iid)
        review = self.store.load(workspace['key'])
        return wb_compare.compare(workspace, review, query.get('view') or 'all', query.get('from'), query.get('to'),
                                  query.get('fingerprint') == '1')

    def change(self, body):
        """A change to your review (a comment, a reply, a file marked reviewed). Marking a file reviewed keeps that
        version of it in git, so what changed since can always be shown."""
        project_id, iid = ticket_ids(body)
        key = f'{project_id}-{iid}'
        if body.get('action') == 'approve':
            workspace = self.app.service('tickets').require_repo(project_id, iid)
            wb_compare.pin_review(workspace['repo'], key, body.get('path') or '', body.get('version'))
            body['base'] = self.target_base(workspace)
        elif body.get('action') == 'unapprove':
            workspace = self.app.service('tickets').require_repo(project_id, iid)
            for path in (body.get('path'), body.get('oldPath')):
                if path:
                    wb_compare.unpin_review(workspace['repo'], key, path)
        return self.store.change(key, body['action'], body)

    @staticmethod
    def target_base(workspace):
        """Where the branch meets its target now, kept with a review so the target's later changes can be told apart."""
        head = wb_compare.head_ref(workspace)
        return wb_git.merge_base(workspace['repo'], wb_compare.target_ref(workspace['repo'], workspace['target']), head) if head else None

    def states(self, only=None):
        """For each ticket with an open MR (or just the `only` one): 'approved' when you've marked every changed file
        reviewed as it is now and no review comment is open, 'awaiting' when that's also all pushed and the MR isn't a
        draft (it's with your colleagues). What's still to do for 'approved' comes along as `left`."""
        states = {}
        for ticket in self.app.service('tickets').loaded():
            mr = next((m for m in ticket['mergeRequests'] if m['state'] == 'opened'), None)
            key = f"{ticket['projectId']}-{ticket['iid']}"
            if not mr or (only and key != only):
                continue
            try:
                found = self.changes(ticket['projectId'], ticket['iid'], {'view': 'all'})
            except (Conflict, NotFound, wb_git.GitError):
                continue
            review = self.store.load(key)
            approved = review.get('approved') or {}
            files = found['files']
            if not files or any(not wb_compare.approval_of(approved, f) or f.get('reviewedVersion', f['nowVersion']) != f['nowVersion'] for f in files):
                continue
            if any(t['status'] in ('open', 'draft') for t in review['threads']):
                continue
            unpushed = sum(1 for f in files if f['unpushed'])
            left = ([f"push {unpushed} file{'s' if unpushed != 1 else ''}"] if unpushed else []) + (['mark the MR ready'] if mr['draft'] else [])
            states[key] = {'state': 'approved', 'left': left} if left else {'state': 'awaiting'}
        return states

    # Sending review work to the ticket's chat

    def submit(self, body):
        project_id, iid = int(body['projectId']), int(body['iid'])
        tickets = self.app.service('tickets')
        ticket = tickets.ticket(project_id, iid)
        workspace = tickets.require_repo(project_id, iid)
        repo, key = workspace['repo'], workspace['key']
        if not wb_compare.head_ref(workspace):
            raise Conflict('There is no branch to review yet.')
        tickets.require_checked_out(workspace)

        track = 'gitlab' if body.get('track') == 'gitlab' else 'mine'
        picked = set(body.get('gitlab') or []) if track == 'gitlab' else set()
        gitlab_threads = [t for t in self.mr_threads(project_id, iid)['threads'] if t['id'] in picked] if picked else []
        if track == 'gitlab' and not gitlab_threads:
            raise Conflict('Hand a GitLab thread to Claude first.')
        if track == 'mine' and not Reviews.has_drafts(self.store.load(key)) and not (body.get('summary') or '').strip():
            raise Conflict('Nothing to send: add a comment first.')

        tree = wb_git.working_tree(workspace['folder'])
        number = len(self.store.load(key)['rounds']) + 1
        commit = wb_git.keep_tree(repo, tree, f'refs/workbench/reviews/{key}/{number}', f'workbench review {key} round {number}')
        message, images, _ = self.store.submit(key, body.get('summary') or '', workspace['branch'], commit, gitlab_threads, track)
        chat = tickets.ticket_chat(ticket, workspace, body.get('chatId'))
        chat.send(message, 'review', images, self.app.images.blocks(images))
        return {'chatId': chat.id}

    def ask_self_review(self, body):
        """Asks the ticket's chat to review a range of the branch itself, without editing; its findings come back as
        suggested comments (wb_reviews.apply_suggestions)."""
        project_id, iid = ticket_ids(body)
        tickets = self.app.service('tickets')
        ticket = tickets.ticket(project_id, iid)
        workspace = tickets.require_repo(project_id, iid)
        tickets.require_checked_out(workspace)
        review = self.store.load(workspace['key'])
        head = wb_compare.head_ref(workspace)
        start, _ = wb_compare.ends(body.get('view') or 'all', body.get('from'), body.get('to'))
        if start == 'pushed' and not workspace['remoteBranch']:
            start = 'target'
        try:
            base, label = wb_compare.point(workspace, review, head, start)
        except wb_compare.Unavailable as reason:
            raise Conflict(str(reason))
        self.store.ask_self_review(workspace['key'])
        message = (f"Self-review of `{workspace['branch']}`: look over the changes from {label} (`{base[:12]}`) to what's on "
                   "disk now, as a careful reviewer would: bugs, edge cases, unclear names, missing tests, anything that "
                   f"doesn't fit the codebase. See them with `git diff {base[:12]}` and `git status` for new files. "
                   "Don't change any files. End with a \"## Review suggestions\" section, one line per finding: "
                   "\"- path/to/file:line — what to change and why\" (path:start-end for a range of lines, paths from the "
                   "repo's root). Leave the section empty if nothing is worth raising.")
        chat = tickets.ticket_chat(ticket, workspace, body.get('chatId'))
        chat.send(message, 'review', [], [])
        return {'chatId': chat.id}

    # GitLab's comment threads on the ticket's MR

    def mr_threads(self, project_id, iid):
        workspace = self.app.service('tickets').require_repo(project_id, iid)
        mr = workspace['mr']
        if not mr:
            return {'threads': []}
        threads = wb_gitlab.mr_discussions(mr['projectId'], mr['iid'])
        repo = workspace['repo']
        for thread in threads:
            thread['webUrl'] = f"{mr['webUrl']}#note_{thread['noteId']}"
            thread['lineText'] = None
            if thread['path'] and thread['line'] and thread['sha'] and wb_git.ref_exists(repo, thread['sha']):
                thread['lineText'] = wb_git.file_line(repo, thread['sha'], thread['path'], thread['line'])
        return {'threads': threads, 'mrIid': mr['iid']}

    def open_mr(self, body):
        project_id, iid = ticket_ids(body)
        workspace = self.app.service('tickets').require_repo(project_id, iid)
        if not workspace['mr']:
            raise Conflict('This ticket has no open MR.')
        return workspace, workspace['mr']

    def gitlab_reply(self, body):
        _, mr = self.open_mr(body)
        text = (body.get('body') or '').strip()
        if not text:
            raise Conflict('Write a reply first.')
        wb_gitlab.reply_to_thread(mr['projectId'], mr['iid'], body.get('thread') or '', text)
        if body.get('resolve'):
            wb_gitlab.resolve_thread(mr['projectId'], mr['iid'], body.get('thread') or '', True)
        return {'ok': True}

    def gitlab_resolve(self, body):
        _, mr = self.open_mr(body)
        wb_gitlab.resolve_thread(mr['projectId'], mr['iid'], body.get('thread') or '', bool(body.get('resolved')))
        return {'ok': True}

    def gitlab_comment(self, body):
        _, mr = self.open_mr(body)
        text = (body.get('body') or '').strip()
        if not text:
            raise Conflict('Write a comment first.')
        wb_gitlab.start_thread(mr['projectId'], mr['iid'], text, body.get('position'))
        return {'ok': True}

    def gitlab_draft_reply(self, body):
        """Text for your reply on a GitLab thread, from one small request with no tools, for you to edit and post."""
        project_id, iid = ticket_ids(body)
        workspace, _ = self.open_mr(body)
        thread = next((t for t in self.mr_threads(project_id, iid)['threads'] if t['id'] == body.get('thread')), None)
        if not thread:
            raise NotFound('That thread is no longer on the MR.')
        notes = '\n\n'.join(f"{n['author']}{' (me)' if n['mine'] else ''}: {n['body']}" for n in thread['notes'])
        answers = self.store.load(workspace['key']).get('gitlab', {}).get(thread['short']) or []
        where = f"on {thread['path']} line {thread['line']}" if thread['path'] else 'on the merge request as a whole'
        prompt = (
            "Draft my reply to a colleague's code review thread on my merge request. Write as me, in the first person: "
            "short, friendly and to the point, in Markdown, in the reviewer's language. Don't promise anything the notes "
            "below don't support.\n\n"
            f"The thread, {where}:\n"
            + (f"```\n{thread['lineText']}\n```\n" if thread.get('lineText') else '')
            + f"{notes}\n\n"
            + (''.join(f"What my assistant did about it: {a.get('verdict', '')} — {a.get('body', '')}\n" for a in answers) + '\n' if answers else '')
            + (f"What I want to say: {body['hint'].strip()}\n\n" if (body.get('hint') or '').strip() else '')
            + (f"My draft so far, to improve: {body['draft'].strip()}\n\n" if (body.get('draft') or '').strip() else '')
            + 'Reply with the text of my reply only: no preamble, no quotes.'
        )
        return {'body': one_shot(prompt, workspace['folder'] or workspace['repo'], 'sonnet', 'the reply')}


_made = []


def the_review(app):
    """The one Review of this server (this file is loaded once per start)."""
    if not _made:
        _made.append(Review(app))
    return _made[0]


def service(app):
    return the_review(app)


def fills(app):
    review = the_review(app)
    return {'chat.told': lambda: {'ticket': HOW_TO_ANSWER}, 'chat.replied': review.on_reply,
            'dashboard.attention': review.questions}


def routes(app):
    review = the_review(app)
    return {
        'GET /api/changes': lambda query: review.changes(*ticket_ids(query), query),
        'GET /api/review': lambda query: review.store.load('%d-%d' % ticket_ids(query)),
        'GET /api/review-states': lambda query: review.states(query.get('ticket')),
        'GET /api/mr-threads': lambda query: review.mr_threads(*ticket_ids(query)),
        'POST /api/review/change': review.change,
        'POST /api/review/submit': review.submit,
        'POST /api/review/self': review.ask_self_review,
        'POST /api/gitlab/reply': review.gitlab_reply,
        'POST /api/gitlab/resolve': review.gitlab_resolve,
        'POST /api/gitlab/comment': review.gitlab_comment,
        'POST /api/gitlab/draft-reply': review.gitlab_draft_reply,
    }
