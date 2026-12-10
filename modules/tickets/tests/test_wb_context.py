"""Related context: a ticket chat's block of linked issues, its merge requests and earlier merges into the target that
touched the same files, read from a real clone with GitLab stubbed."""

import os
import tempfile
import unittest
from unittest import mock

import wb_context
import wb_gitlab
from tests.helpers import commit, make_repo, run_git, write

TICKET = {'projectId': 101, 'iid': 7, 'project': 'group/app', 'title': 'Fix it',
          'mergeRequests': [{'iid': 3, 'projectId': 101, 'title': 'Fix it', 'state': 'opened', 'targetBranch': 'main',
                             'webUrl': 'https://gitlab.example/group/app/-/merge_requests/3'}]}
LINKS = [{'iid': 5, 'title': 'Related bug', 'link_type': 'relates_to', 'state': 'opened',
          'references': {'full': 'group/app#5'}, 'web_url': 'https://gitlab.example/group/app/-/issues/5'},
         {'iid': 9, 'title': 'Elsewhere', 'link_type': 'blocks', 'state': 'closed',
          'references': {'full': 'group/other#9'}, 'web_url': 'https://gitlab.example/group/other/-/issues/9'}]


class RelatedContextTest(unittest.TestCase):
    def setUp(self):
        self.folder = tempfile.TemporaryDirectory()
        self.addCleanup(self.folder.cleanup)
        self.repo = make_repo(os.path.join(self.folder.name, 'clone'))
        write(self.repo, 'shared.txt', 'one\n')
        write(self.repo, 'other.txt', 'one\n')
        commit(self.repo, 'start')
        run_git(self.repo, 'switch', '-q', '-c', 'earlier')
        write(self.repo, 'shared.txt', 'two\n')
        commit(self.repo, 'earlier work')
        run_git(self.repo, 'switch', '-q', 'main')
        run_git(self.repo, 'merge', '-q', '--no-ff', 'earlier', '-m',
                "Merge branch 'earlier' into 'main'\n\nMake shared better\n\nSee merge request group/app!2")
        write(self.repo, 'other.txt', 'two\n')
        commit(self.repo, 'unrelated change')
        run_git(self.repo, 'switch', '-q', '-c', 'feature')
        write(self.repo, 'shared.txt', 'three\n')
        commit(self.repo, 'feature work')
        self.workspace = {'repo': self.repo, 'branch': 'feature', 'target': 'main'}
        patches = [mock.patch.object(wb_gitlab, 'api', return_value=LINKS),
                   mock.patch.object(wb_gitlab, 'host', return_value='gitlab.example')]
        for patch in patches:
            patch.start()
            self.addCleanup(patch.stop)
        wb_context._lookups.clear()

    def test_linked_issues_name_this_projects_tickets_shortly(self):
        lines = wb_context.linked_issues(TICKET)
        self.assertTrue(lines[0].startswith('#5 Related bug (relates to, opened)'))
        self.assertTrue(lines[1].startswith('group/other#9 Elsewhere (blocks, closed)'))

    def test_earlier_merges_list_only_those_touching_the_branchs_files(self):
        lines = wb_context.earlier_merges(TICKET, self.workspace)
        self.assertEqual(len(lines), 2)  # the merge, then the first commit (it made shared.txt)
        self.assertIn('!2 Make shared better', lines[0])
        self.assertTrue(lines[1].startswith('commit ') and 'start' in lines[1])
        self.assertFalse(any('unrelated' in line for line in lines))
        self.assertIn('shared.txt', lines[0])
        self.assertIn('https://gitlab.example/group/app/-/merge_requests/2', lines[0])

    def test_block_has_every_section(self):
        block = wb_context.build(TICKET, self.workspace)
        self.assertTrue(block.startswith('## Related context'))
        for part in ('Linked tickets:', 'Merge requests for this ticket:', '- !3 Fix it (opened)',
                     'Earlier merges that changed the same files:'):
            self.assertIn(part, block)

    def test_nothing_found_is_no_block(self):
        wb_gitlab.api.return_value = []
        self.assertEqual(wb_context.build({**TICKET, 'mergeRequests': []}, {}), '')

    def test_a_failing_lookup_leaves_its_section_out(self):
        wb_gitlab.api.side_effect = wb_gitlab.GitLabError('down')
        block = wb_context.build(TICKET, self.workspace)
        self.assertNotIn('Linked tickets:', block)
        self.assertIn('Earlier merges that changed the same files:', block)

    def test_the_fill_answers_the_block_and_keeps_it(self):
        fill = wb_context.fills(None)['ticket.context']
        first = fill(TICKET, self.workspace)
        self.assertIn('## Related context', first)
        with mock.patch.object(wb_context, 'build') as build:
            self.assertEqual(fill(TICKET, self.workspace), first)
            build.assert_not_called()


if __name__ == '__main__':
    unittest.main()
