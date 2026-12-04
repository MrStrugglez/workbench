"""No route is lost while Workbench is split into modules: every route in routes-before-restructure.txt (taken from
the code before the restructure) must still be served. `current_routes` reads them from the code; when the routes
move (the route table, then modules), it changes with them and the snapshot doesn't."""

import ast
import os
import unittest
from unittest import mock

import workbench

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SNAPSHOT = os.path.join(ROOT, 'tests', 'routes-before-restructure.txt')


def snapshot():
    with open(SNAPSHOT, encoding='utf-8') as file:
        return [line.strip() for line in file if line.strip() and not line.startswith('#')]


def handler_routes():
    """'GET /api/x' for each path the handler's get() and post() compare against ('/api/images/*' for a prefix)."""
    with open(workbench.__file__, encoding='utf-8') as file:
        tree = ast.parse(file.read())
    routes = set()
    for function in ast.walk(tree):
        if not isinstance(function, ast.FunctionDef) or function.name not in ('get', 'post'):
            continue
        method = function.name.upper()
        for node in ast.walk(function):
            if (isinstance(node, ast.Compare) and isinstance(node.left, ast.Name) and node.left.id == 'path'
                    and isinstance(node.ops[0], ast.Eq) and isinstance(node.comparators[0], ast.Constant)):
                routes.add(f'{method} {node.comparators[0].value}')
            if (isinstance(node, ast.Call) and isinstance(node.func, ast.Attribute) and node.func.attr == 'startswith'
                    and isinstance(node.func.value, ast.Name) and node.func.value.id == 'path'
                    and isinstance(node.args[0], ast.Constant)):
                routes.add(f'{method} {node.args[0].value}*')
    return routes


def current_routes():
    routes = handler_routes()
    for module in workbench.FEATURE_MODULES:
        routes.update(module.routes(mock.MagicMock()))
    return routes


class RoutesSnapshotTest(unittest.TestCase):
    def test_every_route_from_before_is_still_served(self):
        missing = sorted(set(snapshot()) - current_routes())
        self.assertEqual(missing, [], f'routes lost: {missing}')

    def test_snapshot_has_no_repeats(self):
        routes = snapshot()
        self.assertEqual(len(routes), len(set(routes)))


if __name__ == '__main__':
    unittest.main()
