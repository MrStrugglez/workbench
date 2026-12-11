"""What runs in a folder refuses what would take its branch or files away, in exactly that folder."""

import unittest

from wb_run_busy import busy_in


def run(**more):
    return {'kind': 'app', 'label': 'App', 'folder': '/w/app-7', 'state': 'running', **more}


class BusyTest(unittest.TestCase):
    def test_the_app_and_a_task(self):
        found = busy_in([run(), run(kind='task', label='Tests')], '/w/app-7')
        self.assertEqual([each['what'] for each in found], ['The app', 'The task Tests'])
        self.assertEqual([('merge' in each['refuses'], 'remove' in each['refuses']) for each in found], [(False, True), (True, True)])

    def test_not_another_folder_or_one_that_ended(self):
        self.assertEqual(busy_in([run(), run(folder='/w/app-77')], '/w/app-77')[1:], [])
        self.assertEqual(busy_in([run(folder='/w/app-77'), run(state='ended')], '/w/app-7'), [])
