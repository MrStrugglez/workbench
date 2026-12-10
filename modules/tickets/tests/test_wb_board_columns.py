"""wb_board_columns: which column is which, where a card is, and past testing (docs/ticket-revamp/states.md, part 5)."""

import unittest

import wb_board_columns as board

APP = ['Development: In Progress', 'Code: Review', 'Testing: Staging Internal Track', 'Ready for Release Build', 'Testing: Prod Internal Track', 'Store: Review']
CASES = [
    (APP, 'Development: In Progress', 'Code: Review', 'Testing: Staging Internal Track'),
    (['Development: In Progress'], 'Development: In Progress', None, None),
    (['To do', 'DOING', 'Review', 'qa', 'Done'], 'DOING', 'Review', 'qa'),
    (['Work in progress', 'Test', 'Store review'], 'Work in progress', None, 'Test'),
    (['Latest', 'Reviewed', 'Attested'], None, None, None),
    ([], None, None, None),
]


class ColumnsTest(unittest.TestCase):
    def test_which_column_is_which(self):
        for columns, progress, review, testing in CASES:
            with self.subTest(columns=columns):
                self.assertEqual((board.in_progress(columns), board.review(columns), board.testing(columns)), (progress, review, testing))

    def test_a_card_with_several_columns_is_in_the_last(self):
        self.assertEqual(board.card_column(APP, ['Code: Review', 'Bug', 'Development: In Progress']), 'Code: Review')
        self.assertIsNone(board.card_column(APP, ['Bug']))

    def test_past_testing(self):
        past = [name for name in APP if board.past_testing(APP, [name])]
        self.assertEqual(past, APP[3:])
        self.assertFalse(board.past_testing(['Doing', 'Store: Review'], ['Store: Review']))


if __name__ == '__main__':
    unittest.main()
