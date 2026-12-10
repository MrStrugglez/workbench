"""wb_ticket_drafts: what's taken from Claude's answer, and that a draft never says who wrote it."""

import unittest

import wb_testing
import wb_ticket_drafts as drafts
from wb_description import cut

TICKET = {'iid': 355, 'title': 'Fall back', 'project': 'group/app', 'labels': ['App']}
SECTIONS = cut('## Background\nold\n\n## Solution\n![a](/uploads/0123456789abcdef/a.png){width=3}\n')


class AnswersTest(unittest.TestCase):
    def test_several_sections(self):
        found = drafts.sections_from('=== 1 ===\nNew words.\n\n=== 2 ===\n## Solution\nDo it.\n![a](/uploads/0123456789abcdef/a.png)', SECTIONS)
        self.assertEqual(list(found.values()), ['New words.', 'Do it.\n![a](/uploads/0123456789abcdef/a.png)'])

    def test_one_section_without_its_line(self):
        self.assertEqual(drafts.sections_from('```markdown\nNew words.\n```', SECTIONS[:1]), {SECTIONS[0]['key']: 'New words.'})

    def test_a_section_left_out_gets_no_draft(self):
        self.assertEqual(drafts.sections_from('=== 1 ===\nNew words.\n=== 2 ===\n', SECTIONS), {SECTIONS[0]['key']: 'New words.'})
        self.assertEqual(drafts.sections_from("I can't do that.", SECTIONS), {})

    def test_a_picture_is_never_dropped(self):
        found = drafts.sections_from('=== 1 ===\nx\n=== 2 ===\nDo it.', SECTIONS)
        self.assertEqual(found[SECTIONS[1]['key']], 'Do it.\n\n![a](/uploads/0123456789abcdef/a.png){width=3}')

    def test_code_stays_code(self):
        self.assertEqual(drafts.words('Run:\n```sh\nmake\n```'), 'Run:\n```sh\nmake\n```')

    def test_nobody_is_named_as_its_writer(self):
        reply = 'Fixed.\n\n🤖 Generated with [Claude Code](https://x)\nCo-Authored-By: Claude <a@b.c>\nWritten by Claude.'
        self.assertEqual(drafts.words(reply), 'Fixed.')
        self.assertEqual(drafts.words('Made by the AI summary screen.'), 'Made by the AI summary screen.')

    def test_an_email(self):
        self.assertEqual(drafts.email_sections('## Background\nb\n\n## Solution\n- s\n'), [('Background', 'b'), ('Solution', '- s')])
        self.assertEqual(drafts.email_sections('Sorry, no.'), [])

    def test_steps_without_their_heading(self):
        steps = wb_testing.section('Here:\n## Testing\n**Needs:** a book\n\n### Android\n- [ ] Open → opens')
        self.assertEqual(drafts.steps_body(steps), '**Needs:** a book\n\n### Android\n- [ ] Open → opens')


class AskingTest(unittest.TestCase):
    def test_every_request_keeps_the_writer_out(self):
        prompts = [drafts.sections_prompt(TICKET, 'd', SECTIONS), drafts.email_prompt(TICKET, 'mail'), drafts.change_prompt(TICKET, 'd', 'Background', 'draft', 'shorter'),
                   drafts.comment_prompt(TICKET, 'd', [{'who': 'Lena', 'mine': False, 'text': 'When?'}], ['Fall back'])]
        for prompt in prompts:
            self.assertIn('any assistant or AI', prompt)
            self.assertIn('#355 Fall back (group/app)', prompt)
        self.assertIn('What I ask: shorter', prompts[2])
        self.assertIn('Lena: When?', prompts[3])

    def test_a_long_description_is_cut_for_context_but_the_section_is_whole(self):
        long = {**SECTIONS[0], 'body': 'x' * 20000}
        prompt = drafts.sections_prompt(TICKET, 'y' * 20000, [long])
        self.assertIn('x' * 20000, prompt)
        self.assertNotIn('y' * 9000, prompt)


if __name__ == '__main__':
    unittest.main()
