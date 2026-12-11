"""The merge request's routes against a GitLab that answers as the real one did (tests/mr_page.py): what's read, and that no write happens twice, to
another merge request, or over someone else's."""

import os
import threading
import unittest

from tests.mr_page import BRANCH, DESCRIPTION, MrServer
from tests.ticket_page import git


class MrServerTest(unittest.TestCase):
    maxDiff = None

    def merge(self, server, **more):
        page = server.page()
        return server.post('merge', **{'sha': page['sha'], 'squash': True, 'message': 'All of it', 'remove': True, **more})

    def test_the_page(self):
        with MrServer('approvals') as server:
            page = server.page()
            self.assertEqual(page['box']['heading']['text'], 'Merge blocked: 4 things to clear')
            self.assertEqual([line['text'] for line in page['box']['lines']], ['Pipeline failed at build', '1 of 2 approvals', '2 open threads', 'No conflicts with develop'])
            self.assertEqual((page['work'], page['commits'], page['sha']), ({'files': 2, 'commits': 1}, 1, server.rev(f'origin/{BRANCH}')))
            self.assertEqual([(entry['kind'], entry.get('text')) for entry in page['talk']][:2], [('event', 'added 1 commit'), ('event', 'requested review from Lena Novak and Tom Baker')])
            thread = next(entry for entry in page['talk'] if entry['kind'] == 'thread')
            self.assertEqual((thread['line'], [number for number, _ in thread['code']], thread['waits']), (12, [11, 12], True))

    def test_one_number_everywhere(self):
        with MrServer('approvals') as server:
            count = lambda query='': next(row for row in server.ask(f'/api/my-tickets{query}')['tickets'] if row['iid'] == 355)['blockers']
            self.assertEqual((count('?refresh=1'), server.page()['box']['count']), (4, 4))
            server.settle_all()
            # My tickets knows what the screen just read, without asking GitLab itself.
            self.assertEqual((server.page()['box']['count'], count()), (2, 2))

    def test_without_one(self):
        with MrServer('none') as server:
            page = server.page()
            self.assertEqual((page['kind'], page['branch'], page['commits'], page['toPush'], page['toPull'], page['closed']), ('none', BRANCH, 2, 1, 0, None))
            self.assertEqual(server.page(361)['kind'], 'nobranch')
        with MrServer('closed') as server:
            self.assertEqual((server.page()['kind'], server.page()['closed']['iid']), ('none', 177))

    def test_merging(self):
        with MrServer('merge-unpushed') as server:
            before, base = server.here(), server.rev('origin/develop')
            self.assertEqual(self.merge(server), (200, {'outcome': 'merged', 'said': ''}))
            sent, = server.writes()
            self.assertEqual(sent, {'what': 'merge', 'mr': 177, 'sha': server.rev(f'{BRANCH}~1'), 'squash': True, 'squash_commit_message': 'All of it', 'should_remove_source_branch': True})
            self.assertEqual(server.here(), before)
            for _ in range(100):
                if server.rev('origin/develop') != base:
                    break
                threading.Event().wait(0.1)
            self.assertNotEqual(server.rev('origin/develop'), base)
            page = server.page()
            self.assertEqual((page['state'], page['box']['heading']['text'], page['work'], page['squashed'], page['branchExists']), ('merged', 'Merged into develop', {'files': 2, 'commits': 1}, True, False))
            self.assertEqual(server.gitlab()['writes'], [])  # the card stayed

    def test_two_presses_merge_once(self):
        with MrServer('merge', slow={'merge': 2}) as server:
            page, found = server.page(), []
            press = lambda: found.append(server.post('merge', sha=page['sha'], squash=False, remove=False))
            presses = [threading.Thread(target=press) for _ in range(2)]
            for each in presses:
                each.start()
            for each in presses:
                each.join()
            self.assertEqual(sorted(status for status, _ in found), [200, 409])
            self.assertEqual(len(server.writes('merge')), 1)
            # A third one, after it: GitLab refuses, and what's true is told.
            self.assertEqual(server.post('merge', sha=page['sha'])[1]['outcome'], 'merged')

    def test_an_older_commit_merges_nothing(self):
        with MrServer('merge') as server:
            page = server.page()
            server.push_by_someone()
            status, found = server.post('merge', sha=page['sha'], squash=False)
            self.assertEqual((status, found['outcome'], found['said']), (200, 'moved', 'Someone pushed to this branch since you looked. Nothing was merged.'))
            self.assertEqual(server.mr()['state'], 'opened')
            self.assertEqual(server.post('merge', sha=None)[0], 409)

    def test_no_answer_tells_what_is_true(self):
        for silent, outcome in (('after', 'merged'), ('before', 'checking')):
            with self.subTest(silent=silent), MrServer('merge', silent={'merge': silent}) as server:
                self.assertEqual(self.merge(server)[1]['outcome'], outcome)
                self.assertEqual(len(server.writes('merge')), 1)

    def test_refusals(self):
        with MrServer('merge') as server:
            page = server.page()
            server.mr(title='Draft: Not yet')
            found = server.post('merge', sha=page['sha'])[1]
            self.assertEqual((found['outcome'], found['said']), ('refused', 'It’s still a draft.'))
        with MrServer('merge', refuse={'merge': 'glab: 401 Unauthorized (HTTP 401)'}) as server:
            found = self.merge(server)[1]
            self.assertEqual((found['outcome'], found['said']), ('forbidden', 'You can’t merge into develop. Ask a maintainer.'))

    def test_merging_by_itself(self):
        with MrServer('running') as server:
            page = server.page()
            self.assertEqual((page['box']['heading']['text'], page['box']['merge']['auto'], page['box']['merge']['now']), ('Only the pipeline is left', True, False))
            self.assertEqual(self.merge(server, auto=True)[1]['outcome'], 'set')
            self.assertTrue(server.page()['box']['merge']['set'])
            self.assertEqual(server.post('cancel')[0], 200)
            self.assertFalse(server.page()['autoMerge'])
            self.merge(server, auto=True)
            server.push_by_someone()
            self.assertFalse(server.page()['autoMerge'])
            self.assertEqual(server.mr()['state'], 'opened')

    def test_only_the_tickets_own(self):
        with MrServer('merge') as server:
            for path in ('merge', 'cancel', 'ready', 'settle', 'say', 'again'):
                self.assertEqual(server.post(path, mr=170, sha='a' * 40, body='x', thread='d1')[0], 409)
            self.assertEqual(server.writes(), [])

    # Text

    def test_text(self):
        was = {'title': None, 'description': DESCRIPTION}
        with MrServer() as server:
            was['title'] = server.mr()['title']
            now = {**was, 'description': 'Mine\n'}
            self.assertEqual(server.post('text', was=was, now=now)[1]['saved'], True)
            self.assertEqual(server.writes(), [{'what': 'text', 'mr': 177, 'description': 'Mine\n'}])
            server.mr(description='Lena’s')
            found = server.post('text', was=now, now=was)[1]
            self.assertEqual((found['saved'], found['clash']['description'], server.mr()['description']), (False, 'Lena’s', 'Lena’s'))
            self.assertEqual(server.post('text', was=was, now={**was, 'title': ' '})[0], 409)

    def test_text_changed_between_the_read_and_the_write(self):
        with MrServer(versions=True) as server:
            server.mr(lock_version=4)
            was = {'title': server.mr()['title'], 'description': DESCRIPTION}
            server.change(lambda state: state.update(meanwhile={'101/177': {'after': 1, 'fields': {'description': 'Lena’s', 'lock_version': 5}}}))
            server.page()  # the first read; she writes before the next
            found = server.post('text', was=was, now={**was, 'description': 'Mine'})[1]
            self.assertEqual((found['saved'], server.mr()['description']), (False, 'Lena’s'))

    def test_mark_as_ready(self):
        with MrServer('is-draft') as server:
            self.assertEqual([line['text'] for line in server.page()['box']['lines'] if line['needed']], ['It’s still a draft'])
            server.post('ready')
            self.assertEqual((server.mr()['title'][:5], server.page()['box']['heading']['text']), ('Fall ', 'Ready to merge'))

    def test_the_draft_only_comes_back(self):
        with MrServer() as server:
            found = server.post('write', title='Old', description='Old')[1]
            self.assertEqual(found['title'], 'Library: Fall back to the artifact service when Cloudflare fails')
            self.assertEqual(server.writes(), [])

    # People and the card

    def test_the_first_reviewer_moves_the_card(self):
        with MrServer('ready') as server:
            found = server.post('details', what='reviewers', was=[], now=[2], column='Code: Review')[1]
            self.assertEqual(found, {'missing': [], 'card': {'column': 'Code: Review', 'why': None}})
            self.assertEqual(([each['username'] for each in server.mr()['reviewers']], server.gitlab()['labels']['355']), (['lena'], ['Code: Review']))
            # Someone else asked Tom meanwhile: only Lena goes, and the card with her.
            server.change(lambda state: state['mrs']['101/177'].update(reviewers=[state['people'][1], state['people'][2]]))
            server.post('details', what='reviewers', was=[2], now=[], column='Development: In Progress')
            self.assertEqual([each['username'] for each in server.mr()['reviewers']], ['tom'])

    def test_the_card_follows_the_reviewers_gitlab_has(self):
        with MrServer('ready') as server:
            server.post('details', what='reviewers', was=[], now=[2], column='Code: Review')
            # Tom was asked on GitLab meanwhile: without Lena there's still a reviewer, so the card stays.
            server.change(lambda state: state['mrs']['101/177'].update(reviewers=[state['people'][1], state['people'][2]]))
            self.assertIsNone(server.post('details', what='reviewers', was=[2], now=[], column='Development: In Progress')[1]['card'])
            self.assertEqual(([each['username'] for each in server.mr()['reviewers']], server.gitlab()['labels']['355']), (['tom'], ['Code: Review']))
        with MrServer('ready', one=True) as server:
            server.post('details', what='reviewers', was=[], now=[2], column='Code: Review')
            # GitLab keeps only one: taking Lena off for Tom leaves the card where it is.
            self.assertIsNone(server.post('details', what='reviewers', was=[2], now=[3], column='Development: In Progress')[1]['card'])
            self.assertEqual(server.gitlab()['labels']['355'], ['Code: Review'])

    def test_the_card_that_did_not_move(self):
        with MrServer('ready') as server:
            server.gitlab(refuse={'card': 'glab: 403 Forbidden (HTTP 403)'})
            found = server.post('details', what='reviewers', was=[], now=[2], column='Code: Review')[1]
            self.assertIn('403', found['card']['why'])
            server.gitlab(refuse={})
            self.assertEqual(server.post('card', step='review', column='Code: Review')[1], {'column': 'Code: Review', 'why': None})

    def test_a_gitlab_that_allows_one_reviewer(self):
        with MrServer('ready', one=True) as server:
            self.assertEqual(server.post('details', what='reviewers', was=[], now=[2, 3], column='Code: Review')[1]['missing'], [3])

    def test_labels_and_milestone(self):
        with MrServer() as server:
            server.mr(labels=['App', 'Feature'])
            server.post('details', what='labels', was=['App'], now=['Bug'])
            self.assertEqual(server.mr()['labels'], ['Feature', 'Bug'])
            self.assertEqual(server.post('details', what='labels', was=[], now=['Nothing like it'])[0], 409)
            self.assertEqual(server.post('details', what='milestone', was=6, now=None)[0], 409)
            server.post('details', what='milestone', was=5, now=None)
            self.assertIsNone(server.mr()['milestone'])

    def test_asking_again(self):
        with MrServer('changes') as server:
            self.assertEqual(server.post('again', username='lena')[0], 200)
            self.assertIn('gid://gitlab/User/2', server.writes('rereview')[0]['query'])
            server.change(lambda state: state.update(refuse={'rereview': 'glab: You cannot do that (HTTP 403)'}))
            status, found = server.post('again', username='lena')
            self.assertEqual((status, 'You cannot do that' in found['error']), (409, True))

    # Talk

    def test_saying_something(self):
        with MrServer() as server:
            server.post('say', body='Added.', thread='d2')
            server.post('say', body='Thanks all')
            server.post('settle', thread='d2', resolved=True)
            talk = [entry for entry in server.page()['talk'] if entry['kind'] != 'event']
            self.assertEqual([(entry['kind'], entry['resolved'], len(entry['notes'])) for entry in talk], [('thread', False, 1), ('thread', True, 2), ('comment', False, 1)])
            self.assertEqual(server.post('say', body='  ')[0], 409)

    # Making one

    def make(self, server, **more):
        return server.post('make', **{'branch': BRANCH, 'title': 'Fall back', 'description': 'Related to #355\n\n- One\n', **more})[1]

    def test_making_one_later(self):
        with MrServer('none') as server:
            found = self.make(server)
            self.assertEqual(found, {'iid': 171, 'made': True, 'failed': {}, 'column': 'Development: In Progress', 'whole': True})
            made = server.mr(171)
            self.assertEqual((made['title'], made['reviewers'], [each['id'] for each in made['assignees']], made['draft'], made['sha']), ('Fall back', [], [1], False, server.rev(BRANCH)))
            self.assertEqual(server.gitlab()['labels']['355'], ['Development: In Progress'])
            self.assertEqual(server.page()['iid'], 171)
            self.assertEqual(server.post('make', branch=BRANCH, title='Again', description='')[0], 409)

    def test_trying_again_does_not_push_again(self):
        with MrServer('none', refuse={'make': 'glab: 403 Forbidden (HTTP 403)'}) as server:
            found = self.make(server)
            self.assertEqual((found['iid'], found['failed']['mr']['said'], server.rev(f'origin/{BRANCH}')), (None, '403 Forbidden', server.rev(BRANCH)))
            hook = f'{server.origin}/hooks/pre-receive'
            with open(hook, 'w', encoding='utf-8') as file:
                file.write('#!/bin/sh\nexit 1\n')
            os.chmod(hook, 0o755)
            server.change(lambda state: state.update(refuse={}))
            self.assertEqual(self.make(server)['failed'], {})

    def test_a_cut_description_and_one_to_pull(self):
        with MrServer('none', keeps=8) as server:
            self.assertFalse(self.make(server)['whole'])
        with MrServer('none') as server:
            server.push_by_someone()
            self.assertIn('Pull them in', self.make(server)['failed']['push']['said'])
            git(server.clone, 'fetch', '-q', 'origin')
            self.assertEqual(server.page()['toPull'], 1)
            self.assertEqual(server.writes(), [])


if __name__ == '__main__':
    unittest.main()
