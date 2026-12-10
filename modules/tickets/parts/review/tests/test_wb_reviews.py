"""wb_reviews: review rounds, and Claude's "## Review replies" and "## Review suggestions" read back onto threads.
Uses a temporary reviews folder."""

import os
import tempfile
import unittest

from tests.helpers import write

from wb_private_comments import waits_for_you
from wb_reviews import Reviews, build_message

KEY = '7-12'


class ReviewsTestCase(unittest.TestCase):
    def setUp(self):
        self.folder = tempfile.TemporaryDirectory()
        self.addCleanup(self.folder.cleanup)
        self.reviews = Reviews(os.path.join(self.folder.name, 'reviews'))

    def comment(self, body, path='src/app.py', line=3):
        data = self.reviews.change(KEY, 'create', {'path': path, 'side': 'new', 'line': line, 'body': body,
                                                    'snippet': ['x = 1']})
        return data['threads'][-1]['id']

    def thread(self, thread_id):
        return next(t for t in self.reviews.load(KEY)['threads'] if t['id'] == thread_id)


class RoundsTest(ReviewsTestCase):
    def test_submit_sends_drafts_and_opens_them(self):
        first, second = self.comment('Rename this'), self.comment('Add a test', line=9)
        message, images, data = self.reviews.submit(KEY, '', 'feature', 'abc123')
        self.assertTrue(message.startswith('Review round 1 on `feature` (2 comments).'))
        self.assertIn('[c1] src/app.py:3\n```python\nx = 1\n```\nRename this', message)
        self.assertTrue(message.endswith(f'Review replies for: {first}, {second}'))
        self.assertEqual(images, [])
        self.assertEqual({t['status'] for t in data['threads']}, {'open'})
        self.assertEqual(data['rounds'][0]['comments'], [first, second])

    def test_submit_with_nothing_to_send_fails(self):
        with self.assertRaises(ValueError):
            self.reviews.submit(KEY, '  ', 'feature', 'abc')

    def test_approvals_are_sent_once_then_only_changes(self):
        self.reviews.change(KEY, 'approve', {'path': 'a/x.py', 'version': 'v1'})
        self.reviews.change(KEY, 'approve', {'path': 'a/y.py', 'version': 'v1'})
        self.comment('one')
        message, _, _ = self.reviews.submit(KEY, '', 'b', 'c1')
        self.assertIn('Newly reviewed: a/{x.py, y.py}', message)
        self.reviews.change(KEY, 'unapprove', {'path': 'a/y.py'})
        self.comment('two')
        message, _, _ = self.reviews.submit(KEY, '', 'b', 'c2')
        self.assertIn('No longer reviewed: a/y.py', message)
        self.assertNotIn('Newly reviewed', message)

    def test_build_message_for_gitlab_threads(self):
        gitlab = [{'short': 'gabc123', 'path': 'app.js', 'line': 4, 'lineText': 'let a',
                   'notes': [{'author': 'Sam', 'body': 'Why let?'}, {'author': 'Me', 'body': 'Fixing', 'mine': True}]}]
        message, _ = build_message(2, 'b', '', [], [], gitlab, track='gitlab')
        self.assertTrue(message.startswith('GitLab feedback round 2 on `b` (1 comment).'))
        self.assertIn("[gabc123] a colleague's thread on GitLab, on app.js:4\n```js\nlet a\n```\nSam: Why let?\nMe (the user): Fixing", message)


class RepliesTest(ReviewsTestCase):
    def setUp(self):
        super().setUp()
        self.first, self.second, self.third = self.comment('a'), self.comment('b'), self.comment('c')
        self.reviews.submit(KEY, '', 'feature', 'abc')

    def test_claude_never_resolves_a_comment(self):
        text = (f'Done.\n\n## Review replies\n- {self.first}: fixed — renamed it\n'
                f'- `{self.second}` - question - which name?\n* {self.third}: won\'t fix: it is used elsewhere\n'
                '- c99: fixed — not in any round\n')
        self.assertTrue(self.reviews.apply_replies(KEY, text))
        first, second, third = self.thread(self.first), self.thread(self.second), self.thread(self.third)
        self.assertEqual(first['status'], 'open')
        self.assertEqual(first['replies'][-1], {**first['replies'][-1], 'who': 'claude', 'verdict': 'fixed',
                                                'body': 'renamed it', 'round': 1})
        self.assertEqual((second['status'], second['replies'][-1]['body']), ('open', 'which name?'))
        self.assertEqual((third['status'], third['replies'][-1]['verdict']), ('open', "won't fix"))

    def test_the_same_reply_twice_is_kept_once(self):
        text = f'## Review replies\n- {self.first}: fixed — done\n'
        self.assertTrue(self.reviews.apply_replies(KEY, text))
        self.assertFalse(self.reviews.apply_replies(KEY, text))
        self.assertEqual(len(self.thread(self.first)['replies']), 1)

    def test_no_section_changes_nothing(self):
        self.assertFalse(self.reviews.apply_replies(KEY, f'- {self.first}: fixed — done'))
        self.assertEqual(self.thread(self.first)['replies'], [])

    def test_heading_level_and_case_do_not_matter(self):
        self.assertTrue(self.reviews.apply_replies(KEY, f'### review REPLIES\n{self.first} - done - ok'))
        self.assertEqual(self.thread(self.first)['replies'][-1]['verdict'], 'done')

    def test_one_you_resolved_meanwhile_stays_resolved(self):
        self.reviews.change(KEY, 'resolve', {'id': self.first})
        self.assertTrue(self.reviews.apply_replies(KEY, f'## Review replies\n- {self.first}: fixed — done\n'))
        self.assertEqual((self.thread(self.first)['status'], self.thread(self.first)['resolvedBy']), ('resolved', 'you'))
        self.reviews.change(KEY, 'reopen', {'id': self.first})
        self.assertEqual((self.thread(self.first)['status'], 'resolvedBy' in self.thread(self.first)), ('open', False))

    def test_a_reply_sent_on_a_resolved_comment_opens_it(self):
        self.reviews.change(KEY, 'reply', {'id': self.first, 'body': 'Still wrong'})
        self.reviews.change(KEY, 'resolve', {'id': self.first})
        self.reviews.submit(KEY, '', 'feature', 'def')
        self.assertEqual(self.thread(self.first)['status'], 'open')

    def test_reply_goes_to_the_latest_round_with_that_thread(self):
        self.reviews.change(KEY, 'reply', {'id': self.first, 'body': 'Still wrong'})
        self.reviews.submit(KEY, '', 'feature', 'def')
        self.reviews.apply_replies(KEY, f'## Review replies\n- {self.first}: fixed — now right\n')
        self.assertEqual(self.thread(self.first)['replies'][-1]['round'], 2)

    def test_gitlab_thread_answers_are_kept_apart(self):
        thread = {'short': 'g0a1b2c', 'path': None, 'notes': [{'author': 'Sam', 'body': 'Hm'}]}
        self.reviews.submit(KEY, '', 'feature', 'x', gitlab_threads=[thread], track='gitlab')
        self.assertTrue(self.reviews.apply_replies(KEY, '## Review replies\n- g0a1b2c: answered — explained\n'))
        data = self.reviews.load(KEY)
        self.assertEqual(data['gitlab']['g0a1b2c'][0]['body'], 'explained')
        self.assertEqual(data['gitlab']['g0a1b2c'][0]['round'], 2)


class SuggestionsTest(ReviewsTestCase):
    def setUp(self):
        super().setUp()
        self.repo = os.path.join(self.folder.name, 'repo')
        write(self.repo, 'src/app.py', 'one\ntwo\nthree\nfour\n')

    def test_suggestions_become_suggested_comments_with_their_lines(self):
        self.reviews.ask_self_review(KEY)
        text = ('Looks fine.\n\n## Review suggestions\n- `src/app.py:2-3` — merge these lines\n'
                '- ./src/app.py:4: tidy\n- missing.py:1 — not there\n- ../outside.py:1 — leaves the folder\n'
                'not a suggestion line\n')
        self.assertTrue(self.reviews.apply_suggestions(KEY, text, self.repo))
        threads = self.reviews.load(KEY)['threads']
        self.assertEqual([(t['path'], t['line'], t['endLine'], t['snippet'], t['body'], t['status']) for t in threads], [
            ('src/app.py', 2, 3, ['two', 'three'], 'merge these lines', 'suggested'),
            ('src/app.py', 4, 4, ['four'], 'tidy', 'suggested')])
        self.assertNotIn('selfReview', self.reviews.load(KEY))

    def test_suggestions_without_a_self_review_request_are_ignored(self):
        self.assertFalse(self.reviews.apply_suggestions(KEY, '## Review suggestions\n- src/app.py:1 — x\n', self.repo))
        self.assertEqual(self.reviews.load(KEY)['threads'], [])

    def test_kept_and_dismissed_suggestions(self):
        self.reviews.ask_self_review(KEY)
        self.reviews.apply_suggestions(KEY, '## Review suggestions\n- src/app.py:1 — a\n- src/app.py:2 — b\n', self.repo)
        first, second = (t['id'] for t in self.reviews.load(KEY)['threads'])
        self.reviews.change(KEY, 'keep', {'id': first, 'body': 'a, reworded'})
        self.reviews.change(KEY, 'delete', {'id': second})
        [kept] = self.reviews.load(KEY)['threads']
        self.assertEqual((kept['status'], kept['body']), ('draft', 'a, reworded'))

    def test_answering_a_suggestion_sends_it_back_with_your_words(self):
        self.reviews.ask_self_review(KEY)
        self.reviews.apply_suggestions(KEY, '## Review suggestions\n- src/app.py:1 — rename it\n', self.repo)
        [suggested] = [t['id'] for t in self.reviews.load(KEY)['threads']]
        self.reviews.change(KEY, 'reply', {'id': suggested, 'body': 'To what?'})
        self.assertEqual(self.thread(suggested)['status'], 'open')
        message, _, _ = self.reviews.submit(KEY, '', 'feature', 'abc')
        self.assertIn('You suggested: rename it\nMe: To what?', message)


class SavedBeforeTest(ReviewsTestCase):
    """A review saved by the version before, when Claude's "fixed" resolved a comment by itself."""

    SAVED = {'threads': [
        {'id': 'c1', 'path': 'a.py', 'side': 'new', 'line': 3, 'endLine': 4, 'snippet': ['x'], 'body': 'One', 'status': 'resolved', 'round': 1, 'createdAt': 1, 'images': [],
         'replies': [{'who': 'claude', 'verdict': 'fixed', 'body': 'done', 'at': 2, 'round': 1}]},
        {'id': 'c2', 'path': 'a.py', 'side': 'old', 'line': 9, 'endLine': 9, 'snippet': [], 'body': 'Two', 'status': 'open', 'round': 1, 'replies': [], 'createdAt': 1},
        {'id': 'c3', 'path': 'b.py', 'side': 'new', 'line': 1, 'endLine': 1, 'snippet': ['y'], 'body': 'Three', 'status': 'draft', 'by': 'claude', 'round': None,
         'replies': [], 'createdAt': 1, 'images': []}],
        'rounds': [{'number': 1, 'at': 1, 'commit': 'abc', 'comments': ['c1', 'c2']}], 'nextId': 4, 'approved': {'b.py': {'version': 'v', 'at': 1, 'base': None}}}

    def test_it_loads_and_goes_on(self):
        self.reviews.save(KEY, self.SAVED)
        self.assertEqual(self.reviews.load(KEY), self.SAVED)
        self.assertEqual([waits_for_you(t) for t in self.reviews.load(KEY)['threads']], [False, False, False])
        self.reviews.change(KEY, 'reopen', {'id': 'c1'})
        self.assertTrue(waits_for_you(self.thread('c1')))
        self.assertTrue(self.reviews.apply_replies(KEY, '## Review replies\n- c2: fixed — done\n'))
        self.assertTrue(waits_for_you(self.thread('c2')))
        message, _, data = self.reviews.submit(KEY, '', 'feature', 'def')
        self.assertIn('[c3] b.py:1', message)
        self.assertEqual(len(data['rounds']), 2)


if __name__ == '__main__':
    unittest.main()
