"""wb_testing: finding, replacing and adding the Testing section of a ticket's description."""

import unittest

import wb_testing
from wb_testing import END, START

STEPS = '## Testing\n- [ ] Open the page → it loads'
NEW_STEPS = '## Testing\n- [ ] Click Save → a toast says Saved'


class WithStepsTest(unittest.TestCase):
    def test_adds_a_marked_section_at_the_end(self):
        result = wb_testing.with_steps('Fix the login page.\n', STEPS)
        self.assertEqual(result, f'Fix the login page.\n\n{START}\n{STEPS}\n{END}\n')

    def test_empty_description_gets_only_the_section(self):
        self.assertEqual(wb_testing.with_steps('', STEPS), f'{START}\n{STEPS}\n{END}\n')
        self.assertEqual(wb_testing.with_steps(None, STEPS), f'{START}\n{STEPS}\n{END}\n')

    def test_saving_again_replaces_the_marked_section(self):
        once = wb_testing.with_steps('Intro\n\n## Notes\nkeep me', STEPS)
        twice = wb_testing.with_steps(once, NEW_STEPS)
        self.assertEqual(twice.count(START), 1)
        self.assertNotIn('Open the page', twice)
        self.assertIn('Click Save', twice)
        self.assertTrue(twice.startswith('Intro\n\n## Notes\nkeep me'))

    def test_marked_section_in_the_middle_keeps_what_follows(self):
        description = f'Intro\n\n{START}\n{STEPS}\n{END}\n\n## Links\n- one\n'
        result = wb_testing.with_steps(description, NEW_STEPS)
        self.assertEqual(result, f'Intro\n\n{START}\n{NEW_STEPS}\n{END}\n\n## Links\n- one\n')

    def test_replaces_a_hand_written_section_up_to_the_next_heading(self):
        description = 'Intro\n\n## Testing steps\n- old step\n### Detail\nstill testing\n\n## Links\n- one'
        result = wb_testing.with_steps(description, NEW_STEPS)
        self.assertEqual(result, f'Intro\n\n{START}\n{NEW_STEPS}\n{END}\n\n## Links\n- one\n')

    def test_hand_written_section_ignores_headings_inside_code_fences(self):
        description = 'Intro\n\n## Testing\n```\n## not a heading\n```\n- old step\n# Next'
        self.assertEqual(wb_testing.current(description), '## Testing\n```\n## not a heading\n```\n- old step')
        self.assertTrue(wb_testing.with_steps(description, NEW_STEPS).endswith(f'{END}\n\n# Next\n'))

    def test_hand_written_section_running_to_the_end(self):
        description = 'Intro\n\n## testing\n- old step\n'
        self.assertEqual(wb_testing.with_steps(description, NEW_STEPS), f'Intro\n\n{START}\n{NEW_STEPS}\n{END}\n')

    def test_windows_line_endings(self):
        description = 'Intro\r\n\r\n## Testing\r\n- old\r\n\r\n## Links\r\n'
        result = wb_testing.with_steps(description, NEW_STEPS)
        self.assertNotIn('\r', result)
        self.assertIn('## Links', result)
        self.assertNotIn('- old', result)

    def test_a_testing_word_in_a_longer_heading_is_not_the_section(self):
        description = '## Testing notes from QA\nkeep'
        self.assertEqual(wb_testing.current(description), '')
        self.assertTrue(wb_testing.with_steps(description, STEPS).startswith('## Testing notes from QA\nkeep\n\n'))


class CurrentAndWithoutTest(unittest.TestCase):
    def test_current_strips_the_markers(self):
        self.assertEqual(wb_testing.current(f'Intro\n\n{START}\n{STEPS}\n{END}\n'), STEPS)
        self.assertEqual(wb_testing.current('No steps here'), '')
        self.assertEqual(wb_testing.current(None), '')

    def test_without_steps_removes_either_kind(self):
        self.assertEqual(wb_testing.without_steps(f'Intro\n\n{START}\n{STEPS}\n{END}\n\n## Links\nx'), 'Intro\n\n## Links\nx')
        self.assertEqual(wb_testing.without_steps('Intro\n\n## Testing\n- a\n\n## Links\nx'), 'Intro\n\n## Links\nx')

    def test_prompt_mentions_the_ticket_and_handles_no_changes(self):
        ticket = {'iid': 42, 'title': 'Fix login', 'project': 'web', 'description': ''}
        text = wb_testing.prompt(ticket, '', [], '')
        self.assertIn('#42 Fix login (web)', text)
        self.assertIn('(none)', text)
        self.assertIn('There are no code changes yet', text)
        self.assertIn('Commits:\n- first', wb_testing.prompt(ticket, 'MR text', ['first'], 'diff'))


if __name__ == '__main__':
    unittest.main()
