"""wb_ticket_branch: which merge requests are a ticket's own, the one everything uses, and work since a merge."""

import unittest

import wb_ticket_branch as rules

TICKET = {'projectId': 1, 'iid': 355, 'project': 'group/sub/app'}


def mr(iid, branch='355-fix', state='opened', description='', project=1, people=(), merged_at=None, target='develop'):
    return {'iid': iid, 'projectId': project, 'state': state, 'sourceBranch': branch, 'targetBranch': target,
            'description': description, 'people': list(people), 'mergedAt': merged_at}


class OwnTest(unittest.TestCase):
    def test_which_are_the_tickets_own(self):
        cases = [
            (mr(1), True),
            (mr(1, '35-other'), False),
            (mr(1, '3550-other', description='Closes #355'), False),
            (mr(1, 'hotfix', description='Closes #355'), True),
            (mr(1, 'hotfix', description='Intro\n\n- Related to #12, #355 and more'), True),
            (mr(1, 'hotfix', description='Related to #3551'), False),
            (mr(1, 'hotfix', description='How to test: see #355.'), False),
            (mr(1, 'hotfix', description='As #355 closes the gap'), False),
            (mr(1, '355-fix', project=2), False),
            (mr(1, '355-fix', project=2, description='Closes group/sub/app#355'), True),
            (mr(1, 'x', project=2, description='Implements app#355'), True),
            (mr(1, 'x', project=2, description='Closes #355'), False),
            (mr(1, 'x', project=2, description='Closes group/other#355'), False),
        ]
        for found, expected in cases:
            with self.subTest(branch=found['sourceBranch'], description=found['description'], project=found['projectId']):
                self.assertEqual(rules.is_own(TICKET, found), expected)

    def test_the_open_one_everything_uses(self):
        tom, mine, elsewhere, older = mr(9, people=['tom']), mr(5, people=['me']), mr(20, project=2, people=['me']), mr(4, people=['me'])
        self.assertEqual(rules.open_one([tom, elsewhere, older, mine], 1, 'me'), mine)
        self.assertEqual(rules.open_one([mr(5), tom], 1), tom)
        self.assertIsNone(rules.open_one([mr(1, state='merged'), mr(2, state='closed')], 1, 'me'))

    def test_the_one_merged_last(self):
        first = mr(9, state='merged', merged_at='2026-12-01T10:00:00.000Z')
        last = mr(8, state='merged', merged_at='2026-12-02T10:00:00.000Z')
        self.assertEqual(rules.last_merged([first, last, mr(10, state='closed')]), last)
        self.assertIsNone(rules.last_merged([mr(10, state='closed')]))


class NewWorkTest(unittest.TestCase):
    OWN = [mr(9, state='merged', merged_at='2026-12-01T10:00:00.000Z')]
    AT = rules.seconds('2026-12-01T10:00:00.000Z')

    def found(self, *branches):
        return rules.new_work(self.OWN, [dict(zip(('name', 'checkedOut', 'ownCommitAt'), branch)) for branch in branches])

    def test_the_old_branch_is_not_new_work(self):
        self.assertIsNone(self.found(('355-fix', True, self.AT - 60)))
        self.assertIsNone(self.found())

    def test_a_commit_after_the_merge_is(self):
        self.assertEqual(self.found(('355-fix', False, self.AT + 60)), '355-fix')

    def test_a_new_branch_counts_once_it_is_checked_out(self):
        self.assertEqual(self.found(('355-fix', False, 0), ('355-again', True, 0)), '355-again')
        self.assertIsNone(self.found(('355-again', False, 0)))


class BaseTest(unittest.TestCase):
    def test_the_first_that_is_still_there(self):
        here = {'develop', 'epic'}.__contains__
        self.assertEqual(rules.base_of([('epic', 'started'), ('develop', 'default')], here), ('epic', 'started'))
        self.assertEqual(rules.base_of([('gone', 'started'), ('develop', 'default')], here), ('develop', 'default'))
        self.assertEqual(rules.base_of([('gone', 'mr'), ('develop', 'default')], here), ('gone', 'mr'))
        self.assertEqual(rules.base_of([(None, 'started'), ('main', 'default')], here), ('main', 'default'))


if __name__ == '__main__':
    unittest.main()
