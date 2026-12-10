"""The real Workbench server, started for a test: `workbench.py serve` on a free port, with a throwaway data folder and
home folder (so no clones, Claude logs or glab sign-ins of yours are read) and WORKBENCH_OFFLINE=1 (so glab answers
from tests/offline, never the network)."""

import http.client
import json
import os
import socket
import subprocess
import sys
import tempfile
import time

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SERVER = os.path.join(ROOT, 'server', 'workbench.py')
START_SECONDS = 20
CONFIG = {'roots': [], 'repos': [], 'gitlabHost': 'gitlab.example.com'}


def free_port():
    with socket.socket() as probe:
        probe.bind(('127.0.0.1', 0))
        return probe.getsockname()[1]


class BootedServer:
    """Use with `with`: starts the server, waits until it answers, and stops it and removes its folders afterwards."""

    def __init__(self, config=None, env=None):
        self.config = {**CONFIG, **(config or {})}
        self.env = env or {}

    def __enter__(self):
        self.folder = tempfile.TemporaryDirectory()
        self.data = os.path.join(self.folder.name, 'data')
        home = os.path.join(self.folder.name, 'home')
        os.makedirs(self.data)
        os.makedirs(home)
        with open(os.path.join(self.data, 'config.json'), 'w', encoding='utf-8') as file:
            json.dump(self.config, file)
        self.port = free_port()
        self.log = open(os.path.join(self.folder.name, 'server.out'), 'w+', encoding='utf-8')
        # A stand-in can outlive the server for a moment: writing bytecode into this home would keep it from being removed.
        env = dict(os.environ, HOME=home, WORKBENCH_OFFLINE='1', PYTHONDONTWRITEBYTECODE='1', **self.env)
        env.pop('GLAB_CONFIG_DIR', None)
        self.process = subprocess.Popen([sys.executable, '-I', SERVER, 'serve', str(self.port), self.data], env=env,
                                        stdin=subprocess.DEVNULL, stdout=self.log, stderr=subprocess.STDOUT)
        self.wait_until_up()
        return self

    def wait_until_up(self):
        deadline = time.time() + START_SECONDS
        while time.time() < deadline:
            if self.process.poll() is not None:
                self.__exit__()
                raise RuntimeError(f'The server stopped at start-up:\n{self.output()}')
            try:
                if self.get('/api/version')[0] == 200:
                    return
            except OSError:
                pass
            time.sleep(0.1)
        self.__exit__()
        raise RuntimeError(f"The server didn't answer within {START_SECONDS}s:\n{self.output()}")

    def __exit__(self, *_):
        if self.process.poll() is None:
            self.process.terminate()
            try:
                self.process.wait(10)
            except subprocess.TimeoutExpired:
                self.process.kill()
                self.process.wait()
        self.log.close()
        self.folder.cleanup()

    def output(self):
        self.log.flush()
        self.log.seek(0)
        return self.log.read()

    @property
    def url(self):
        return f'http://127.0.0.1:{self.port}/'

    def get(self, path, timeout=30):
        """(status, body bytes) for a GET, sent the way the page sends it."""
        connection = http.client.HTTPConnection('127.0.0.1', self.port, timeout=timeout)
        try:
            connection.request('GET', path, headers={'Host': f'127.0.0.1:{self.port}'})
            response = connection.getresponse()
            return response.status, response.read()
        finally:
            connection.close()
