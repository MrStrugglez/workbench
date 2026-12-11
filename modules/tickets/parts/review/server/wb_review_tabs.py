"""The server side of a ticket's Changes and Review tabs: the diff (wb_compare), your local review (wb_reviews) and
sending it to the ticket's chat, a self-review by Claude, and GitLab's threads on the ticket's MR. Answering on GitLab
is posted as you, only from Workbench's buttons; Claude may draft a reply's text for you to edit, it never posts."""

import os
import time

import wb_compare
import wb_git
import wb_gitlab
import wb_marks
import wb_position
import wb_reply_git
import wb_review_git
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
        reply = wb_reply_git.ends(workspace['repo'], workspace['key'], query.get('reply')) if query.get('level') == 'reply' else None
        return wb_compare.compare(wb_review_git, workspace, review, query.get('level') or 'all', query.get('fingerprint') == '1', reply)

    def change(self, body):
        """A change to your review (a comment, a reply, a file marked reviewed). Marking a file reviewed keeps that
        version of it in git, so what changed since can always be shown."""
        project_id, iid = ticket_ids(body)
        key = f'{project_id}-{iid}'
        if body.get('action') in ('mark', 'unmark'):
            return self.set_marks(self.app.service('tickets').require_repo(project_id, iid), body['action'] == 'mark', body['files'])
        if body.get('action') == 'approve':
            workspace = self.app.service('tickets').require_repo(project_id, iid)
            if workspace['merged']:
                raise Conflict('This ticket is merged, so its files can only be read.')
            wb_review_git.pin_review(workspace['repo'], key, body.get('path') or '', body.get('version'))
            body['base'] = self.target_base(workspace)
        elif body.get('action') == 'unapprove':
            workspace = self.app.service('tickets').require_repo(project_id, iid)
            for path in (body.get('path'), body.get('oldPath')):
                if path:
                    wb_review_git.unpin_review(workspace['repo'], key, path)
        return self.store.change(key, body['action'], body)

    def set_marks(self, workspace, on, files):
        """Marks files reviewed, or brings back what was reviewed before. Every version a mark names is kept in git."""
        if workspace['merged']:
            raise Conflict('This ticket is merged, so its files can only be read.')
        repo, key = workspace['repo'], workspace['key']
        if on:
            base = self.target_base(workspace)
            data = self.store.set_marks(key, lambda marks: wb_marks.mark(marks, files, base, int(time.time() * 1000)))
        else:
            data = self.store.set_marks(key, lambda marks: wb_marks.unmark(marks, files))
        for file in files:
            found = data['approved'].get(file['path'])
            if found:
                wb_review_git.pin_review(repo, key, file['path'], found['version'])
                wb_review_git.pin_review(repo, key, f"{file['path']} before", (found.get('before') or {}).get('version'))
            else:
                wb_review_git.unpin_review(repo, key, file['path'])
        return self.store.load(key)  # with what was written while git was busy

    @staticmethod
    def target_base(workspace):
        """Where the branch left its target, kept with a review so the target's later changes can be told apart."""
        head = wb_git.head_ref(workspace)
        return wb_review_git.left_at(workspace['repo'], workspace['target'], head) if head else None

    def states(self, only=None):
        """For each ticket with an open MR (or just the `only` one): 'approved' when you've marked every changed file
        reviewed as it is now and no review comment is open, 'awaiting' when that's also all pushed and the MR isn't a
        draft (it's with your colleagues). What's still to do for 'approved' comes along as `left`."""
        states = {}
        for ticket in self.app.service('tickets').loaded():
            key = f"{ticket['projectId']}-{ticket['iid']}"
            if not any(m['state'] == 'opened' for m in ticket['mergeRequests']) or (only and key != only):
                continue
            review = self.store.load(key)
            try:
                workspace = self.app.service('tickets').require_repo(ticket['projectId'], ticket['iid'])
                mr = workspace['mr']
                found = wb_compare.compare(wb_review_git, workspace, review) if mr else {'files': []}
            except (Conflict, NotFound, wb_git.GitError):
                continue
            files = found['files']
            if not files or found['counts']['since']:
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
        if not wb_git.head_ref(workspace):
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
        """Asks the ticket's chat to review the branch's changes (or just the uncommitted ones) itself, without editing; its findings come back as
        suggested comments (wb_reviews.apply_suggestions)."""
        project_id, iid = ticket_ids(body)
        tickets = self.app.service('tickets')
        ticket = tickets.ticket(project_id, iid)
        workspace = tickets.require_repo(project_id, iid)
        tickets.require_checked_out(workspace)
        try:
            base, label = wb_compare.start_of(wb_review_git, workspace, body.get('level'))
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
        waiting = self.app.service('tickets').waiting_threads(mr, threads)
        repo = workspace['repo']
        for thread in threads:
            thread['waits'] = thread['id'] in waiting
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
        """A new thread on the MR, as you: on a line of the diff (`at`: path, side, line, its text, and `now`: the file's path and version the page showed), else on the MR."""
        workspace, mr = self.open_mr(body)
        text = (body.get('body') or '').strip()
        if not text:
            raise Conflict('Write a comment first.')
        wb_gitlab.start_thread(mr['projectId'], mr['iid'], text, self.place_on_gitlab(workspace, mr, body['at']) if body.get('at') else None)
        return {'ok': True}

    @staticmethod
    def place_on_gitlab(workspace, mr, at):
        """Where a line of the diff is in the MR's diff, as start_thread wants it."""
        side = 'old' if at.get('side') == 'old' else 'new'
        try:
            head = wb_compare.head_of(wb_review_git, workspace)
            shown = at.get('now') or {}
            if shown.get('version') and wb_review_git.version_now(workspace, head, shown['path']) != shown['version']:
                raise Conflict('The file changed while you were writing. Check the line, then post it again.')
            base = wb_compare.base_of_diff(wb_review_git, workspace, head)
            there = wb_review_git.merge_request_lines(workspace, mr, at['path'], side, head, base)
            if not there:
                raise Conflict(f"!{mr['iid']}'s commits couldn't be fetched from GitLab. Try again, or keep the comment private.")
            lines = wb_position.position(side, int(at['line']), at.get('text'), there['moved'], there['lines'])
        except (wb_compare.Unavailable, wb_position.NotOnGitLab) as reason:
            raise Conflict(str(reason))
        return {**lines, 'path': there['path'], 'oldPath': there['oldPath'], 'head': there['head']}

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
