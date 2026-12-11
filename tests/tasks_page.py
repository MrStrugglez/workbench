"""Tasks over tests/ticket_page.py's made-up project: #355's branch in its worktree, with a .vscode/tasks.json shaped like a Flutter project's
(flows of single steps, a public upload, production, a Windows build, one only VS Code can run, a comment, a trailing comma) and launch.json
naming one of them. flutter and dart are stand-ins in a throwaway folder: nothing real is built, uploaded or run.

    python3 -I tests/tasks_page.py shot out.png ['#t/101/355/tasks'] [1512x945] [probe]"""

import http.client
import json
import os
import stat
import sys
import time

sys.path[:0] = [os.path.dirname(os.path.dirname(os.path.abspath(__file__)))]

from tests.git_page import GitServer  # noqa: E402
from tests.run_page import RunServer  # noqa: E402
from tests.ticket_page import look, write  # noqa: E402

TASKS = """{
  // Made up for the test, shaped like a Flutter project's tasks.
  "version": "2.0.0",
  "tasks": [
    {
      "label": "Build: Android | Staging",
      "dependsOn": [
        "Project: Flutter Clean",
        "Project: Flutter Pub Get",
        "Project: Build Runner",
        "Flutter Build: Android | Staging",
      ],
      "dependsOrder": "sequence",
      "type": "shell",
      "problemMatcher": []
    },
    {
      "label": "Build: Android | Prod",
      "dependsOn": ["Project: Flutter Pub Get", "Flutter Build: Android | Prod"],
      "dependsOrder": "sequence",
      "type": "shell"
    },
    {
      "label": "Build: iOS | Staging",
      "dependsOn": ["Project: Flutter Pub Get", "Upload: iOS | Staging"],
      "dependsOrder": "sequence",
      "type": "shell"
    },
    {
      "label": "Build: Windows | Staging",
      "dependsOn": ["Project: Flutter Pub Get", "Flutter Build: Windows | Staging"],
      "dependsOrder": "sequence",
      "type": "shell"
    },
    {
      "label": "Project: Clean and Build",
      "dependsOn": ["Project: Flutter Clean", "Project: Flutter Pub Get", "Project: Build Runner"],
      "type": "shell"
    },
    { "label": "Project: Flutter Clean", "command": "flutter clean", "type": "shell" },
    { "label": "Project: Flutter Pub Get", "command": "flutter pub get", "type": "shell" },
    { "label": "Project: Build Runner", "command": "dart run build_runner build --delete-conflicting-outputs", "type": "shell", "problemMatcher": [] },
    { "label": "Project: Slow", "command": "flutter test --slow", "type": "shell" },
    { "label": "Project: Token", "command": "echo calling", "args": ["--token=${env:FAKE_TOKEN}"], "type": "shell" },
    { "label": "Flutter Build: Android | Staging", "command": "flutter build appbundle --flavor staging --debug", "type": "shell" },
    { "label": "Flutter Build: Android | Prod", "command": "flutter build appbundle --flavor prod --debug", "type": "shell" },
    { "label": "Flutter Build: Windows | Staging", "command": "flutter build windows", "type": "shell" },
    { "label": "Upload: iOS | Staging", "command": "dart tool/upload_build.dart build/ios/ipa", "type": "shell" },
    { "label": "Run: Flavor", "command": "flutter run --flavor ${input:flavor}", "type": "shell" }
  ],
  "inputs": [{ "id": "flavor", "type": "pickString", "options": ["staging", "prod"], "description": "Flavor" }]
}
"""

LAUNCH = """{
  "version": "0.2.0",
  "configurations": [{ "name": "Local Debug", "request": "launch", "type": "dart", "preLaunchTask": "Project: Flutter Pub Get" }]
}
"""

FLUTTER = """#!/bin/sh
# Stands in for flutter in Tasks' tests.
case "$1 $2" in
  "clean "*) echo "Deleting build..."; echo "Deleting .dart_tool..." ;;
  "pub get") echo "Resolving dependencies..."; echo "Got dependencies!"; echo "22 packages have newer versions incompatible with dependency constraints." ;;
  "build appbundle")
    if [ -f FAIL_BUILD ]; then
      n=1; while [ $n -le 20 ]; do echo "Running Gradle task 'bundleStagingRelease'... line $n"; n=$((n+1)); done
      echo "lib/core/network/network_file_0.dart:5:3: Error: The method 'artifactUrlFor' isn't defined for the class 'Client'."
      echo ""; echo "FAILURE: Build failed with an exception."; echo ""; echo "* What went wrong:"
      echo "Execution failed for task ':app:compileFlutterBuildStagingRelease'."; exit 1
    fi
    echo "✓ Built build/app/outputs/bundle/stagingRelease/app-staging-release.aab (48.2MB)" ;;
  "test --slow") echo "Testing slowly"; sleep 60 ;;
  *) echo "flutter $*" ;;
esac
"""

DART = """#!/bin/sh
# Stands in for dart in Tasks' tests.
case "$1 $2" in
  "run build_runner") echo "[INFO] Succeeded after 1.2s with 412 outputs (2081 actions)" ;;
  *) echo "dart $*" ;;
esac
"""


class TasksServer(GitServer):
    """#355 in .worktrees/app-355 with TASKS; flutter and dart are stand-ins. fail=True makes the Android build fail to compile."""

    def __init__(self, fail=False, **how):
        super().__init__(behind=0, dirty=False, **how)
        write(self.worktree, '.vscode/tasks.json', TASKS)
        write(self.worktree, '.vscode/launch.json', LAUNCH)
        if fail:
            write(self.worktree, 'FAIL_BUILD', 'yes\n')
        tools = os.path.join(self.place.name, 'stand-ins')
        for name, text in (('flutter', FLUTTER), ('dart', DART)):
            write(tools, name, text)
            path = os.path.join(tools, name)
            os.chmod(path, os.stat(path).st_mode | stat.S_IXUSR)
        self.env['PATH'] = os.pathsep.join([tools, self.env['PATH']])
        self.env['FAKE_TOKEN'] = 's3cr3t-value'

    post, ask = RunServer.post, RunServer.ask

    def runs(self):
        return self.ask('/api/tasks/runs?projectId=101&iid=355')['runs']

    def wait(self, test, what, seconds=30):
        deadline = time.time() + seconds
        while time.time() < deadline:
            found = test()
            if found:
                return found
            time.sleep(0.2)
        raise AssertionError(f'never: {what}; runs: {json.dumps(self.runs(), indent=1)[:3000]}')

    def run(self, label, **more):
        return self.post('/api/tasks/run', projectId=101, iid=355, label=label, **more)

    def send(self, route, body):
        """post() for a body with a "path" of its own."""
        connection = http.client.HTTPConnection('127.0.0.1', self.port, timeout=120)
        connection.request('POST', route, json.dumps(body), {'Host': f'127.0.0.1:{self.port}', 'Content-Type': 'application/json', 'X-Workbench': '1'})
        response = connection.getresponse()
        answer = json.loads(response.read() or b'{}')
        connection.close()
        return response.status, answer

    def said(self, path, **body):
        """What Claude's plain-text routes answer, from inside the worktree."""
        connection = http.client.HTTPConnection('127.0.0.1', self.port, timeout=300)
        connection.request('POST', path, json.dumps({'folder': self.worktree, **body}),
                           {'Host': f'127.0.0.1:{self.port}', 'Content-Type': 'application/json', 'X-Workbench': '1'})
        text = connection.getresponse().read().decode('utf-8')
        connection.close()
        return text

    def tasks_text(self):
        with open(os.path.join(self.worktree, '.vscode', 'tasks.json'), encoding='utf-8') as file:
            return file.read()


def main(args):
    with TasksServer(fail=True) as server:
        address = args[2] if len(args) > 2 else '#t/101/355/tasks'
        size = args[3] if len(args) > 3 else '1512x945'
        print(json.dumps(look(server, address, args[4] if len(args) > 4 else 'null', size, os.path.abspath(args[1])), indent=1)[:3000])


if __name__ == '__main__':
    main(sys.argv[1:])
