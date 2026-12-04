"""workbench.py's request guard: only this computer's Host (against DNS rebinding), no other site's Origin, and changes
(POST) only with the X-Workbench header. Runs the real handler on a free port in this process, with a stand-in App, so
no data folder is read or written."""

import http.client
import json
import socket
import tempfile
import threading
import unittest
from http.server import ThreadingHTTPServer
from unittest import mock

import wb_modules
import workbench


def free_port():
    with socket.socket() as probe:
        probe.bind(('127.0.0.1', 0))
        return probe.getsockname()[1]


class GuardTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.data = tempfile.TemporaryDirectory()
        app = mock.MagicMock()
        app.data = cls.data.name
        app.chats.any_running.return_value = False
        app.modules = wb_modules.Modules(app, folder=cls.data.name)
        cls.port = free_port()
        cls.server = ThreadingHTTPServer(('127.0.0.1', cls.port), workbench.make_handler(app, cls.port, {}))
        cls.server.daemon_threads = True
        threading.Thread(target=cls.server.serve_forever, daemon=True).start()

    @classmethod
    def tearDownClass(cls):
        cls.server.shutdown()
        cls.server.server_close()
        cls.data.cleanup()

    def request(self, method, path, headers, body=None):
        connection = http.client.HTTPConnection('127.0.0.1', self.port, timeout=10)
        connection.putrequest(method, path, skip_host=True)
        for name, value in headers.items():
            connection.putheader(name, value)
        data = json.dumps(body).encode() if body is not None else b''
        connection.putheader('Content-Length', str(len(data)))
        connection.endheaders(data)
        response = connection.getresponse()
        status, text = response.status, response.read()
        connection.close()
        return status, text

    def host(self, name='127.0.0.1'):
        return f'{name}:{self.port}'

    def test_get_from_this_computer_is_answered(self):
        status, text = self.request('GET', '/api/version', {'Host': self.host()})
        self.assertEqual(status, 200)
        self.assertEqual(json.loads(text)['version'], workbench.VERSION)
        self.assertEqual(self.request('GET', '/api/version', {'Host': self.host('localhost')})[0], 200)

    def test_other_hosts_are_refused(self):
        for host in ('evil.example:%d' % self.port, '127.0.0.1:1', '127.0.0.1', ''):
            with self.subTest(host=host):
                self.assertEqual(self.request('GET', '/api/version', {'Host': host})[0], 403)
        self.assertEqual(self.request('GET', '/api/version', {})[0], 403)

    def test_other_origins_are_refused(self):
        self.assertEqual(self.request('GET', '/api/version', {'Host': self.host(), 'Origin': 'http://evil.example'})[0], 403)
        self.assertEqual(self.request('GET', '/api/version', {'Host': self.host(), 'Origin': f'http://{self.host()}'})[0], 200)

    def test_post_needs_the_workbench_header(self):
        self.assertEqual(self.request('POST', '/api/nowhere', {'Host': self.host()}, {})[0], 403)
        self.assertEqual(self.request('POST', '/api/nowhere', {'Host': self.host(), 'X-Workbench': '0'}, {})[0], 403)
        # With the header it gets through the guard, to an unknown route.
        self.assertEqual(self.request('POST', '/api/nowhere', {'Host': self.host(), 'X-Workbench': '1'}, {})[0], 404)

    def test_post_with_header_from_another_origin_is_refused(self):
        headers = {'Host': self.host(), 'X-Workbench': '1', 'Origin': 'http://evil.example'}
        self.assertEqual(self.request('POST', '/api/nowhere', headers, {})[0], 403)

    def test_post_with_a_bad_host_is_refused_even_with_the_header(self):
        self.assertEqual(self.request('POST', '/api/nowhere', {'Host': 'evil.example', 'X-Workbench': '1'}, {})[0], 403)

    def test_static_files_stay_inside_the_web_folder(self):
        self.assertEqual(self.request('GET', '/app.js', {'Host': self.host()})[0], 200)
        for path in ('/../server/workbench.py', '/%2e%2e/server/workbench.py', '/office/../../server/workbench.py'):
            with self.subTest(path=path):
                status, text = self.request('GET', path, {'Host': self.host()})
                self.assertNotEqual(status, 200)
                self.assertNotIn(b'def make_handler', text)


if __name__ == '__main__':
    unittest.main()
