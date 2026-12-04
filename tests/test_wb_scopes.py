"""wb_scopes: what a chat is told, part by part, and rewrites of those parts."""

import unittest

import wb_scopes
from wb_scopes import EVERY, EVERY_TOLD

# Two kinds of chat as the chat.scopes and chat.told slots bring them, besides core's Workbench chat.
SCOPES = {'ticket': {'label': 'Ticket', 'purpose': 'One ticket.', 'access': 'edits', 'accessNote': '', 'runsIn': '',
                     'told': 'Stay on the branch.', 'facts': 'the ticket'},
          'general': {'label': 'Chat', 'purpose': 'Anything.', 'access': 'asks first', 'accessNote': '', 'runsIn': '',
                      'told': 'Ask first.', 'facts': 'the clones', 'folder': lambda: '/r'}}


def setUpModule():
    wb_scopes.register(SCOPES, {'ticket': ['Answer reviews.']})


def tearDownModule():
    wb_scopes.register({}, {})


class PartsTest(unittest.TestCase):
    def test_a_ticket_chat_with_facts(self):
        meta = {'scope': 'ticket', 'facts': 'Ticket #12', 'cwd': '/w'}
        parts = wb_scopes.parts(meta, {})
        self.assertEqual([p['part'] for p in parts], [EVERY, 'ticket', 'facts'])
        self.assertEqual(wb_scopes.instructions(meta, {}),
                         f"{EVERY_TOLD}\n\n{wb_scopes.SCOPES['ticket']['told']}\n\nTicket #12")

    def test_edits_replace_their_part(self):
        meta = {'scope': 'general', 'facts': '', 'cwd': '/w'}
        parts = wb_scopes.parts(meta, {EVERY: 'Be brief.'})
        self.assertEqual((parts[0]['text'], parts[0]['edited']), ('Be brief.', True))
        self.assertFalse(parts[1]['edited'])
        # Empty facts are left out of what the chat is told.
        self.assertEqual(wb_scopes.instructions(meta, {EVERY: 'Be brief.'}), f"Be brief.\n\n{wb_scopes.SCOPES['general']['told']}")

    def test_old_ticket_chats_had_their_context_as_facts(self):
        parts = wb_scopes.parts({'context': 'Ticket #3', 'cwd': '/w'}, {})
        self.assertEqual([(p['part'], p['text']) for p in parts][1:], [('ticket', wb_scopes.SCOPES['ticket']['told']),
                                                                        ('facts', 'Ticket #3')])

    def test_old_chats_of_other_scopes_show_what_they_were_given(self):
        parts = wb_scopes.parts({'scope': 'workbench', 'context': 'All of it', 'cwd': '/w'}, {})
        self.assertEqual([(p['part'], p['text']) for p in parts][1:], [('started', 'All of it')])

    def test_describe(self):
        found = wb_scopes.describe({'scope': 'general', 'cwd': '/w', 'facts': 'x'}, {})
        self.assertEqual((found['scope'], found['folder'], found['mode'], found['label']), ('general', '/w', 'default', 'Chat'))


class RegistryTest(unittest.TestCase):
    def test_told_adds_to_a_scope(self):
        self.assertEqual(wb_scopes.SCOPES['ticket']['told'], 'Stay on the branch.\n\nAnswer reviews.')

    def test_core_keeps_the_workbench_scope(self):
        self.assertEqual(sorted(wb_scopes.SCOPES), ['general', 'ticket', 'workbench'])

    def test_a_chat_of_a_scope_that_is_gone_still_shows(self):
        found = wb_scopes.describe({'scope': 'gone', 'cwd': '/w', 'facts': ''}, {})
        self.assertEqual((found['label'], found['access']), ('Gone', 'off'))
        self.assertNotIn('folder', wb_scopes.shown('general'))


class EditedTest(unittest.TestCase):
    def test_changes_are_trimmed_and_defaults_dropped(self):
        edits = wb_scopes.edited({'ticket': 'old'}, {EVERY: '  New words \n', 'ticket': wb_scopes.SCOPES['ticket']['told'] + '\n'})
        self.assertEqual(edits, {EVERY: 'New words'})

    def test_none_goes_back_to_the_default(self):
        self.assertEqual(wb_scopes.edited({'general': 'x'}, {'general': None}), {})

    def test_unknown_parts_are_refused(self):
        with self.assertRaises(ValueError):
            wb_scopes.edited({}, {'facts': 'x'})

    def test_catalogue(self):
        found = wb_scopes.catalogue({'general': 'Mine'}, {'ticket': 4})
        scopes = {s['scope']: s for s in found['scopes']}
        self.assertEqual((scopes['general']['told'], scopes['general']['edited'], scopes['general']['folder']), ('Mine', True, '/r'))
        self.assertEqual((scopes['ticket']['chats'], scopes['workbench']['chats']), (4, 0))


class RedraftPromptTest(unittest.TestCase):
    def test_a_scope_part_shows_the_shared_part_and_the_note(self):
        text = wb_scopes.redraft_prompt('ticket', '', ' shorter please ', {EVERY: 'Shared words'})
        self.assertIn('<shared>\nShared words\n</shared>', text)
        self.assertIn('What the user wants changed: shorter please', text)
        self.assertIn('(none yet)', text)
        self.assertIn('so leave them out', text)

    def test_the_every_part_has_no_shared_part(self):
        text = wb_scopes.redraft_prompt(EVERY, 'Current', '', {})
        self.assertNotIn('<shared>', text)
        self.assertNotIn('wants changed', text)
        self.assertIn('<current>\nCurrent\n</current>', text)


if __name__ == '__main__':
    unittest.main()
