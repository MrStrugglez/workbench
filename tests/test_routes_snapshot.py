"""No route is lost while Workbench is split into modules: every route in routes-before-restructure.txt (taken from
the code before the restructure) must still be served. `current_routes` reads them from the code; when the routes
move (the route table, then modules), it changes with them and the snapshot doesn't."""

import os
import unittest
from unittest import mock

import wb_modules
import workbench

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SNAPSHOT = os.path.join(ROOT, 'tests', 'routes-before-restructure.txt')


def snapshot():
    with open(SNAPSHOT, encoding='utf-8') as file:
        return [line.strip() for line in file if line.strip() and not line.startswith('#')]


def current_routes():
    """The route table workbench.py serves with every module on, plus the page itself (a static file, served before
    the table)."""
    app = mock.MagicMock()
    app.modules = wb_modules.Modules(app)
    return set(workbench.route_table(app, {})) | {'GET /'}


class RoutesSnapshotTest(unittest.TestCase):
    def test_every_route_from_before_is_still_served(self):
        missing = sorted(set(snapshot()) - current_routes())
        self.assertEqual(missing, [], f'routes lost: {missing}')

    def test_snapshot_has_no_repeats(self):
        routes = snapshot()
        self.assertEqual(len(routes), len(set(routes)))


if __name__ == '__main__':
    unittest.main()
