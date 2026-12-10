import unittest

import wb_marks


def file(version, path='a.dart', old=None):
    return {'path': path, 'oldPath': old or path, 'version': version}


class MarksTest(unittest.TestCase):
    def test_taking_a_mark_off_restores_what_was_reviewed_before(self):
        first = wb_marks.mark({}, [file('v1')], 'base1', 10)
        second = wb_marks.mark(first, [file('v2')], 'base2', 20)
        self.assertEqual(second['a.dart'], {'version': 'v2', 'at': 20, 'base': 'base2', 'before': {'version': 'v1', 'at': 10, 'base': 'base1'}})
        self.assertEqual(wb_marks.unmark(second, [file('v2')]), first)
        self.assertEqual(wb_marks.unmark(first, [file('v1')]), {})

    def test_marking_the_same_version_twice_keeps_what_was_before(self):
        marks = wb_marks.mark(wb_marks.mark(wb_marks.mark({}, [file('v1')], 'b', 1), [file('v2')], 'b', 2), [file('v2')], 'b', 3)
        self.assertEqual(marks['a.dart']['before']['version'], 'v1')

    def test_a_folder_is_one_change_and_others_stay(self):
        marks = wb_marks.mark({'z.dart': {'version': 'z1', 'at': 1, 'base': None}}, [file('v1'), file('w1', 'b.dart')], 'b', 5)
        self.assertEqual(sorted(marks), ['a.dart', 'b.dart', 'z.dart'])
        self.assertEqual(sorted(wb_marks.unmark(marks, [file('v1'), file('w1', 'b.dart')])), ['z.dart'])

    def test_a_renamed_file_takes_its_mark_along(self):
        marks = wb_marks.mark({'old.dart': {'version': 'v1', 'at': 1, 'base': 'b'}}, [file('v2', 'new.dart', 'old.dart')], 'b', 2)
        self.assertEqual((sorted(marks), marks['new.dart']['before']['version']), (['new.dart'], 'v1'))

    def test_a_deleted_file_has_no_version(self):
        self.assertIsNone(wb_marks.mark({}, [file(None)], 'b', 1)['a.dart']['version'])


if __name__ == '__main__':
    unittest.main()
