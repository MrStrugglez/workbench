"""Run over tests/ticket_page.py's made-up project, with stand-in devices and build tools: #355's branch in one worktree and #14's in another,
each with a launch.json; a Pixel 8 plugged in, the emulator "optimi tackle" on, "Pixel 9 Pro XL" off, the simulator "iPhone 18 Pro" off, and an
iPhone that hasn't trusted this Mac. flutter and dotnet are tests/offline/bin's, adb, the emulator and xcrun tests/offline/devices/fake_devices.py;
the clipboard is a file. Nothing real is listed, booted, built or run.

    python3 -I tests/run_page.py shot out.png [state] [1512x945] [dark 1|0]    state: one of SHOWS"""

import http.client
import json
import os
import sys
import time

sys.path[:0] = [os.path.dirname(os.path.dirname(os.path.abspath(__file__)))]

from tests.boot import ROOT  # noqa: E402
from tests.git_page import GitServer  # noqa: E402
from tests.ticket_page import git, look, write  # noqa: E402

FAKE = os.path.join(ROOT, 'tests', 'offline', 'devices', 'fake_devices.py')
PIXEL, TACKLE, PIXEL_XL, SIM, IPHONE = 'serial:38121FDJH00B7Z', 'avd:optimi_tackle', 'avd:Pixel_9_Pro_XL', 'sim:5A1C0DE0-0000-4000-8000-000000000018', 'flutter:00008110-000A1B2C3D4E5F6G'
OTHER = '14-return-artifact-urls'
CONFIG = 'iOS-27-0'

LAUNCH = """{
  // The app's configurations, as optimi-app has them.
  "version": "0.2.0",
  "configurations": [
    { "name": "Local Debug", "request": "launch", "type": "dart", "program": "lib/main.dart",
      "toolArgs": ["--flavor", "staging", "--dart-define-from-file=config/env/env.local"] },
    { "name": "Dev Debug", "request": "launch", "type": "dart", "toolArgs": ["--flavor", "staging", "--dart-define-from-file=config/env/env.dev"] },
    { "name": "Staging Profile", "request": "launch", "type": "dart", "flutterMode": "profile", "toolArgs": ["--flavor", "staging"] },
  ]
}
"""

API_LAUNCH = """{
  "configurations": [
    { "name": "Local Debug", "type": "coreclr", "request": "launch", "preLaunchTask": "Project: Build",
      "program": "${workspaceFolder}/Api/bin/Debug/net10.0/api.dll", "cwd": "${workspaceFolder}/Api", "env": { "ASPNETCORE_ENVIRONMENT": "Local" },
      "serverReadyAction": { "action": "openExternally", "pattern": "\\\\bNow listening on:\\\\s+(https?://\\\\S+)", "uriFormat": "%s/scalar" } }
  ]
}
"""

API_TASKS = """{ "version": "2.0.0", "tasks": [ { "label": "Project: Build", "command": "dotnet", "type": "process", "args": ["build", "Api.sln"] } ] }"""


def world():
    """What the stand-ins find."""
    sim = lambda udid, name, state: {'udid': udid, 'name': name, 'state': state, 'isAvailable': True,
                                     'deviceTypeIdentifier': f"com.apple.CoreSimulator.SimDeviceType.{name.replace(' ', '-')}"}
    runtime = f'com.apple.CoreSimulator.SimRuntime.{CONFIG}'
    return {
        'android': [{'serial': '38121FDJH00B7Z', 'status': 'device', 'model': 'Pixel 8', 'release': '16', 'serialno': '38121FDJH00B7Z'},
                    {'serial': 'emulator-5554', 'status': 'device', 'model': 'sdk_gphone64_arm64', 'avd': 'optimi_tackle'}],
        'avds': {'optimi_tackle': {'running': True}, 'Pixel_9_Pro_XL': {'running': False}},
        'simulators': {runtime: [sim(SIM.split(':')[1], 'iPhone 18 Pro', 'Shutdown'), sim('5A1C0DE0-0000-4000-8000-000000000017', 'iPhone 17', 'Shutdown')]},
        'runtimes': [{'identifier': runtime, 'name': 'iOS 27.0', 'version': '27.0', 'platform': 'iOS', 'isAvailable': True, 'supportedDeviceTypes': []}],
        'iphones': [{'hardwareProperties': {'reality': 'physical', 'platform': 'iOS', 'udid': IPHONE.split(':')[1], 'deviceType': 'iPhone', 'marketingName': 'iPhone 16'},
                     'deviceProperties': {'name': 'Test iPhone', 'osVersionNumber': '27.0'},
                     'connectionProperties': {'transportType': 'wired', 'pairingState': 'unpaired'}}],
        'did': [],
    }


def link(folder, name):
    os.makedirs(folder, exist_ok=True)
    os.symlink(FAKE, os.path.join(folder, name))


class RunServer(GitServer):
    """#355 in .worktrees/app-355 and #14 in .worktrees/app-14, both Flutter; api=True makes #14's a .NET API instead."""

    def __init__(self, api=False, **how):
        super().__init__(behind=0, dirty=False, **how)
        self.other = os.path.realpath(os.path.join(os.path.dirname(self.clone), '.worktrees', 'app-14'))
        git(self.clone, 'worktree', 'add', '-q', '-b', OTHER, self.other, 'develop')
        for folder in (self.worktree, self.other):
            write(folder, '.vscode/launch.json', LAUNCH)
            write(folder, 'android/README', 'Android\n')
            write(folder, 'ios/README', 'iOS\n')
        if api:
            write(self.other, '.vscode/launch.json', API_LAUNCH)
            write(self.other, '.vscode/tasks.json', API_TASKS)
            write(self.other, 'Api/Properties/launchSettings.json', '{"profiles": {"Local": {"commandName": "Project", "applicationUrl": "http://localhost:5181", "environmentVariables": {"Stripe__Key": "sk_live_abc"}}}}')
        # The env file only the clone has (rule 8).
        write(self.clone, 'config/env/env.local', '{"API": "http://10.0.2.2:5000"}\n')
        tools = os.path.join(self.place.name, 'tools')
        link(os.path.join(tools, 'sdk', 'platform-tools'), 'adb')
        link(os.path.join(tools, 'sdk', 'emulator'), 'emulator')
        link(tools, 'xcrun')
        self.devices = os.path.join(self.place.name, 'devices.json')
        self.set_world(world())
        self.clipboard = os.path.join(self.place.name, 'clipboard.jsonl')
        self.env.update(WORKBENCH_OFFLINE_DEVICES=self.devices, WORKBENCH_OFFLINE_XCRUN=os.path.join(tools, 'xcrun'),
                        WORKBENCH_OFFLINE_ANDROID_HOME=os.path.join(tools, 'sdk'), WORKBENCH_OFFLINE_CLIPBOARD=self.clipboard,
                        WORKBENCH_OFFLINE_FLUTTER_STEP='0.15')

    def set_world(self, found):
        with open(self.devices, 'w', encoding='utf-8') as file:
            json.dump(found, file)

    def world(self):
        with open(self.devices, encoding='utf-8') as file:
            return json.load(file)

    def copied(self):
        try:
            with open(self.clipboard, encoding='utf-8') as file:
                return [json.loads(line) for line in file]
        except FileNotFoundError:
            return []

    def post(self, path, **body):
        connection = http.client.HTTPConnection('127.0.0.1', self.port, timeout=120)
        headers = {'Host': f'127.0.0.1:{self.port}', 'Content-Type': 'application/json', 'X-Workbench': '1'}
        connection.request('POST', path, json.dumps(body), headers)
        response = connection.getresponse()
        answer = json.loads(response.read() or b'{}')
        connection.close()
        return response.status, answer

    def ask(self, path):
        status, body = self.get(path, timeout=60)
        if status != 200:
            raise AssertionError(f'{path}: {status} {body[:300]}')
        return json.loads(body)

    def runs(self):
        return self.ask('/api/run/runs')['runs']

    def wait(self, test, what, seconds=30):
        deadline = time.time() + seconds
        while time.time() < deadline:
            found = test()
            if found:
                return found
            time.sleep(0.2)
        raise AssertionError(f'never: {what}; runs: {json.dumps(self.runs(), indent=1)[:3000]}')

    def run_of(self, iid, state=None):
        return next((run for run in self.runs() if run['ticket'] == f'101-{iid}' and run['kind'] == 'app' and (not state or run['state'] == state)), None)

    def start(self, iid, device=None, config='Local Debug', replaces=()):
        return self.post('/api/run/start', projectId=101, iid=iid, config=config, device=device, replaces=list(replaces))


SHOWS = ('idle', 'running', 'failed', 'api', 'log')
OPEN_LOG = "(async () => { for (let n = 0; n < 80 && !document.querySelector('.rn-card'); n += 1) await new Promise((r) => setTimeout(r, 100)); document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'l', bubbles: true })); await new Promise((r) => setTimeout(r, 2500)); return document.querySelector('.rn-log')?.innerText.slice(0, 300) ?? null; })()"


def main(args):
    out = os.path.abspath(args[0])
    state = args[1] if len(args) > 1 else 'running'
    size = args[2] if len(args) > 2 else '1512x945'
    dark = args[3] if len(args) > 3 else '1'
    with RunServer(api=state == 'api') as server:
        iid = 14 if state == 'api' else 355
        if state == 'failed':
            write(server.worktree, '.offline-flutter-fails', 'yes\n')
        if state in ('running', 'failed', 'api', 'log'):
            server.start(iid, PIXEL)
            server.wait(lambda: server.run_of(iid, 'running') or server.run_of(iid, 'failed'), 'a run')
        if state in ('running', 'log'):
            server.post('/api/devices/shot', device=PIXEL)
        address = f'#t/101/{iid}/run'
        print(json.dumps(look(server, address, OPEN_LOG if state == 'log' else 'null', size, out, seconds='4', dark=dark, frames=state == 'log'), indent=1)[:2000])


if __name__ == '__main__':
    main(sys.argv[1:])
