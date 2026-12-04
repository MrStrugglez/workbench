"""Closing a ticket from tickets' own route: its board column label comes off and the note is left as a comment."""

import unittest
from unittest import mock

import wb_ticket_writes


class CloseTest(unittest.TestCase):
    def setUp(self):
        patcher = mock.patch('wb_ticket_writes.wb_gitlab')
        self.gitlab = patcher.start()
        self.gitlab.board.return_value = {'columns': [{'name': 'Doing'}]}
        self.addCleanup(patcher.stop)

    def test_closes_with_the_note(self):
        self.assertEqual(wb_ticket_writes.close({'projectId': '101', 'iid': '7', 'note': ' Done in !3 '}), {'ok': True})
        self.gitlab.move_ticket.assert_called_once_with(101, 7, 'closed', ['Doing'])
        self.gitlab.comment_on_ticket.assert_called_once_with(101, 7, 'Done in !3')

    def test_no_note_no_comment(self):
        self.gitlab.board.return_value = None
        wb_ticket_writes.close({'projectId': 101, 'iid': 7})
        self.gitlab.move_ticket.assert_called_once_with(101, 7, 'closed', [])
        self.gitlab.comment_on_ticket.assert_not_called()

    def test_its_routes_include_labels_and_close(self):
        self.assertLessEqual({'GET /api/boards/labels', 'POST /api/tickets/close'}, set(wb_ticket_writes.routes(None)))


if __name__ == '__main__':
    unittest.main()
