"""The whole server starts and answers: the page, its files, and every GET route that can be asked without a chat,
agent or file id. Nothing may answer 500, and no route may be missing (the router's own 'Not found')."""

import json
import unittest

from tests.boot import BootedServer
from tests.test_routes_snapshot import snapshot

# GET routes that need an id of something that doesn't exist in an empty data folder, or that stream forever.
NEEDS_AN_ID = {'/api/chat/events', '/api/chat/file', '/api/chat/scope', '/api/agents/file', '/api/agents/trace',
               '/api/images/*', '/api/upload'}
# The offline glab's ticket and project (tests/offline/answers.json), for routes about one ticket or project.
QUERY = 'projectId=101&iid=7&project=group%2Fapp'
ROUTER_NOT_FOUND = 'Not found'


def get_routes():
    return [route.split(' ', 1)[1] for route in snapshot()
            if route.startswith('GET /api/') and route.split(' ', 1)[1] not in NEEDS_AN_ID]


class BootTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.server = BootedServer().__enter__()

    @classmethod
    def tearDownClass(cls):
        cls.server.__exit__()

    def test_page_and_its_files_are_served(self):
        for path in ('/', '/app.js', '/workbench.css', '/office/engine/version.js'):
            with self.subTest(path=path):
                status, body = self.server.get(path)
                self.assertEqual(status, 200)
                self.assertTrue(body)

    def test_version(self):
        status, body = self.server.get('/api/version')
        self.assertEqual(status, 200)
        self.assertIn('version', json.loads(body))

    def test_every_get_route_answers(self):
        for path in get_routes():
            with self.subTest(path=path):
                status, body = self.server.get(f'{path}?{QUERY}')
                answer = json.loads(body or b'null')
                self.assertNotEqual(status, 500, f'{path}: {answer}\n{self.server.output()}')
                self.assertFalse(status == 404 and answer.get('error') == ROUTER_NOT_FOUND, f'{path} is missing')

    def test_modules_are_listed(self):
        status, body = self.server.get('/api/modules')
        self.assertEqual(status, 200)
        self.assertEqual(sorted(json.loads(body)), ['leftBehind', 'modules', 'restartNeeded'])

    def test_the_page_has_its_module_parts_filled_in(self):
        page = self.server.get('/')[1].decode('utf-8')
        self.assertIn('window.WB_MODULES = [', page)
        self.assertNotIn('<!-- modules:', page)

    def test_tickets_come_from_the_offline_glab(self):
        status, body = self.server.get('/api/tickets')
        self.assertEqual(status, 200)
        self.assertEqual([ticket['title'] for ticket in json.loads(body)], ['Offline ticket'])


if __name__ == '__main__':
    unittest.main()
