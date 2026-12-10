"""The whole server starts and answers: the page, its files, and every GET route that can be asked without a chat,
agent or file id. Nothing may answer 500, and no route may be missing (the router's own 'Not found'). Then the same
with each module turned off (with what needs it): its routes and page parts are gone and everything else answers;
and with every module off, core alone."""

import json
import os
import unittest

import wb_modules
from tests.boot import ROOT, BootedServer
from tests.test_routes_snapshot import REMOVED, snapshot

# GET routes that need an id of something that doesn't exist in an empty data folder, or that stream forever.
NEEDS_AN_ID = {'/api/chat/events', '/api/chat/file', '/api/chat/scope', '/api/agents/file', '/api/agents/trace',
               '/api/images/*', '/api/upload'}
# The offline glab's ticket and project (tests/offline/answers.json), for routes about one ticket or project.
QUERY = 'projectId=101&iid=7&project=group%2Fapp'
ROUTER_NOT_FOUND = 'Not found'


def get_routes(left_out=()):
    return [route.split(' ', 1)[1] for route in snapshot() if route.startswith('GET /api/')
            and route.split(' ', 1)[1] not in NEEDS_AN_ID and route not in REMOVED and route not in left_out]


def off_sets():
    """For each module: (it, every module turned off with it), turning off what needs it too."""
    manifests, _ = wb_modules.read(os.path.join(ROOT, 'modules'))
    return manifests, [(name, wb_modules.switched(manifests, [], name, False)) for name in sorted(manifests)]


def assert_answers(test, server, paths):
    for path in paths:
        with test.subTest(path=path):
            status, body = server.get(f'{path}?{QUERY}')
            answer = json.loads(body or b'null')
            test.assertNotEqual(status, 500, f'{path}: {answer}\n{server.output()}')
            test.assertFalse(status == 404 and answer.get('error') == ROUTER_NOT_FOUND, f'{path} is missing')


class BootTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.server = BootedServer().__enter__()

    @classmethod
    def tearDownClass(cls):
        cls.server.__exit__()

    def test_page_and_its_files_are_served(self):
        for path in ('/', '/app.js', '/workbench.css'):
            with self.subTest(path=path):
                status, body = self.server.get(path)
                self.assertEqual(status, 200)
                self.assertTrue(body)

    def test_version(self):
        status, body = self.server.get('/api/version')
        self.assertEqual(status, 200)
        self.assertIn('version', json.loads(body))

    def test_every_get_route_answers(self):
        assert_answers(self, self.server, get_routes())

    def test_modules_are_listed(self):
        status, body = self.server.get('/api/modules')
        self.assertEqual(status, 200)
        self.assertEqual(sorted(json.loads(body)), ['leftBehind', 'modules', 'restartNeeded'])

    def test_the_page_has_its_module_parts_filled_in(self):
        page = self.server.get('/')[1].decode('utf-8')
        self.assertIn('window.WB_MODULES = [', page)
        self.assertNotIn('<!-- modules:', page)
        manifests, _ = off_sets()
        for name, manifest in manifests.items():
            for path in [*manifest.get('scripts', []), *manifest.get('styles', [])]:
                with self.subTest(module=name, path=path):
                    self.assertIn(f'/m/{name}/{path}', page)
                    self.assertEqual(self.server.get(f'/m/{name}/{path}')[0], 200)

    def test_tickets_come_from_the_offline_glab(self):
        status, body = self.server.get('/api/tickets')
        self.assertEqual(status, 200)
        self.assertEqual([ticket['title'] for ticket in json.loads(body)], ['Offline ticket'])


class BootEachOffTest(unittest.TestCase):
    def test_boot_each_off(self):
        manifests, sets = off_sets()
        for name, off in sets:
            gone = [route for other in off for route in manifests[other].get('routes', [])]
            with self.subTest(module=name), BootedServer({'modulesOff': off}) as server:
                states = {m['name']: m['state'] for m in json.loads(server.get('/api/modules')[1])['modules']}
                self.assertEqual(sorted(m for m, state in states.items() if state != 'on'), off)
                page = server.get('/')[1].decode('utf-8')
                for other in off:
                    self.assertNotIn(f'/m/{other}/', page)
                for route in gone:
                    method, path = route.split(' ', 1)
                    if method == 'GET':
                        status, body = server.get(path.rstrip('*'))
                        self.assertEqual((status, json.loads(body).get('error')), (404, ROUTER_NOT_FOUND), route)
                assert_answers(self, server, get_routes(gone))

    def test_core_alone(self):
        """Every module off: core still serves the page, Settings and the Workbench view with its chat."""
        manifests, _ = off_sets()
        gone = [route for manifest in manifests.values() for route in manifest.get('routes', [])]
        with BootedServer({'modulesOff': sorted(manifests)}) as server:
            states = {m['name']: m['state'] for m in json.loads(server.get('/api/modules')[1])['modules']}
            self.assertEqual(set(states.values()), {'off'})
            self.assertNotIn('/m/', server.get('/')[1].decode('utf-8'))
            assert_answers(self, server, get_routes(gone))
            self.assertEqual([s['scope'] for s in json.loads(server.get('/api/scopes')[1])['scopes']], ['workbench'])
            self.assertEqual(server.get('/api/workbench')[0], 200)


if __name__ == '__main__':
    unittest.main()
