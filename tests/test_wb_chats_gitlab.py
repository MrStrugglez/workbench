"""A ticket chat's GitLab calls ('mrs' in wb_chats): reading and creating or managing merge requests go through
without asking; commenting, approving, merging, any other write and anything chained to a second command ask."""

import unittest

import wb_chats

UNASKED = ['glab mr view 12', 'glab issue view 5 --comments', 'glab mr create --fill --draft',
           'glab mr update 3 --title "Fix it"', 'glab api projects/1/issues', 'glab api --method=GET projects/1',
           '/opt/homebrew/bin/glab ci status']
ASKED = ['glab mr merge 3', 'glab mr note 3 -m hi', 'glab mr approve 3', 'glab issue note 5 -m hi',
         'glab api -X POST projects/1/issues', 'glab api projects/1 -f title=x', 'glab mr view 1 && glab mr note 1 -m x',
         'glab mr view $(cat x)', 'glab mr list | sh', 'curl https://gitlab.example/api/v4/projects']


def bash(command):
    return {'tool_name': 'Bash', 'input': {'command': command}}


class GitLabCallsTest(unittest.TestCase):
    def test_reads_and_merge_request_work_go_through(self):
        for command in UNASKED:
            self.assertTrue(wb_chats._is_unasked_gitlab_call(bash(command)), command)

    def test_everything_else_asks(self):
        for command in ASKED:
            self.assertFalse(wb_chats._is_unasked_gitlab_call(bash(command)), command)

    def test_mcp_tools_go_through_only_to_read(self):
        self.assertTrue(wb_chats._is_unasked_gitlab_call({'tool_name': 'mcp__gitlab__get_issue'}))
        self.assertFalse(wb_chats._is_unasked_gitlab_call({'tool_name': 'mcp__gitlab__create_note'}))


if __name__ == '__main__':
    unittest.main()
