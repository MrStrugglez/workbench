"""Pipelines to try: the made-up project of tests/ticket_page.py with a GitLab whose pipelines really change when retried, cancelled, played or
run (offline/fake_pipelines.py). #355's branch has four pipelines from today and yesterday; the newest depends on the state.

    python3 -I tests/pipelines_page.py shot out.png [state] [1512x945] [probe] [dark 1|0]    state: one of STATES below"""

import json
import os
import sys
import time

sys.path[:0] = [os.path.dirname(os.path.dirname(os.path.abspath(__file__)))]

from tests.ticket_page import BRANCH, HOST, ME, TicketServer, look  # noqa: E402

STAGES = (('check', ('analyze', 'format')), ('test', ('unit', 'widget')), ('build', ('android-staging', 'ios-staging', 'macos-staging')), ('deploy', ('deploy-staging',)))
TOOK = {'analyze': 72, 'format': 18, 'unit': 281, 'widget': 185, 'android-staging': 500, 'ios-staging': 370, 'macos-staging': 153, 'deploy-staging': 40}
MACOS_LOG = '\n'.join([
    'section_start:1:prepare_executor\r\x1b[0KRunning with gitlab-runner 18.5.0', 'Preparing the "shell" executor', 'section_end:3:prepare_executor\r\x1b[0K',
    'section_start:4:get_sources\r\x1b[0KGetting source from Git repository', 'Fetching changes with git depth set to 20...', 'section_end:10:get_sources\r\x1b[0K',
    'section_start:11:step_script\r\x1b[0K$ flutter pub get', 'Resolving dependencies...', 'Got dependencies!',
    '$ dart run tool/check_env.dart config/env/env.staging', 'Checked 14 keys.',
    '$ flutter build macos --release --dart-define-from-file=config/env/env.staging', 'Building macOS application...', 'Running pod install...                             14.2s',
    'Compiling the Dart code for arm64 and x86_64...',
    'Error: config/env/env.staging has no ARTIFACT_SERVICE_URL, which config/env/env.example asks for.',
    '#0      Env._required (package:optimi_app/core/config/env.dart:41:7)', '#1      Env.load (package:optimi_app/core/config/env.dart:22:24)', 'Build process failed.',
    'section_end:130:step_script\r\x1b[0K', 'section_start:131:cleanup_file_variables\r\x1b[0KCleaning up project directory', 'section_end:132:cleanup_file_variables\r\x1b[0K',
    'ERROR: Job failed: exit code 1', ''])
RUNNING_LOG = 'section_start:1:step_script\r\x1b[0K$ flutter build apk --flavor staging\nResolving dependencies...\nGot dependencies!\nRunning Gradle task \'assembleStagingRelease\'...\n'
PASSED_LOG = 'section_start:1:step_script\r\x1b[0K$ flutter analyze\nAnalyzing app...\nNo issues found! (ran in 41.2s)\nsection_end:2:step_script\r\x1b[0K\nJob succeeded\n'


def iso(seconds_ago):
    return time.strftime('%Y-%m-%dT%H:%M:%SZ', time.gmtime(time.time() - seconds_ago))


def pipeline(number, title, sha, ago, took, states, started_ago=None):
    """states: job name → status; the rest passed. A job ago `started_ago` seconds is still going."""
    jobs = []
    for stage, names in STAGES:
        for name in names:
            status = states.get(name, 'success')
            running = status == 'running'
            jobs.append({'id': number * 10 + len(jobs), 'name': name, 'stage': stage, 'status': status, 'duration': None if running or status in ('created', 'pending', 'manual', 'skipped') else TOOK[name],
                         'startedAt': iso(97) if running else None, 'environment': 'staging' if name == 'deploy-staging' else None, 'manual': name == 'deploy-staging'})
    return {'id': number, 'iid': number - 84000, 'status': 'running' if any(j['status'] == 'running' for j in jobs) else 'failed' if 'failed' in states.values() else 'success',
            'ref': BRANCH, 'sha': sha, 'source': 'push', 'title': title, 'user': ME, 'at': iso(ago), 'startedAt': iso(started_ago or ago), 'finishedAt': None,
            'duration': took, 'mr': None, 'jobs': jobs}


def earlier():
    return [pipeline(84757, 'Test the fallback for downloads and covers', 'a41f0c2e', 38 * 60, 839, {'macos-staging': 'failed', 'deploy-staging': 'skipped'}),
            pipeline(84731, 'Do not fall back on cancel or 404', 'd02b9c7a', 7 * 3600, 851, {'deploy-staging': 'manual'}),
            pipeline(84702, f"Merge branch 'develop' into {BRANCH}", '9be2c71f', 22 * 3600, 868, {'deploy-staging': 'manual'}),
            pipeline(84688, 'Cover: same fallback as downloads', '58ce0f4b', 23 * 3600, 352, {'widget': 'failed', 'android-staging': 'skipped', 'ios-staging': 'skipped',
                                                                                              'macos-staging': 'skipped', 'deploy-staging': 'skipped'})]


failed_pipelines = earlier


def running():
    newest = pipeline(84761, 'Remember a failing book for ten minutes', 'e93d5b8c', 8 * 60, None,
                      {'android-staging': 'running', 'ios-staging': 'running', 'macos-staging': 'pending', 'deploy-staging': 'created'}, started_ago=450)
    return [newest] + failed_pipelines()


def passed():
    return [pipeline(84761, 'Remember a failing book for ten minutes', 'e93d5b8c', 22 * 60, 847, {'deploy-staging': 'manual'})] + failed_pipelines()


TESTS = {'84688': {'test_suites': [{'name': 'widget', 'test_cases': [{'name': name, 'classname': 'BookCoverImage', 'status': 'failed', 'system_output': 'Expected one call'} for name in
                                                                     ('asks for its cover once', 'keeps the cover on rebuild', 'shows the fallback cover')]}]}}
STATES = {
    'failed': failed_pipelines,
    'running': running,
    'passed': passed,
    'none': lambda: [{**failed_pipelines()[1], 'ref': 'develop'}],
    'noci': lambda: [],
}


class PipelinesServer(TicketServer):
    """`state`: one of STATES; more: what GitLab does (refuse, down: offline/fake_pipelines.py)."""

    def __init__(self, state='failed', config=None, **more):
        super().__init__(config=config)
        self.file = os.path.join(self.place.name, 'pipelines-on-gitlab.json')
        self.env['WORKBENCH_OFFLINE_PIPELINES'] = self.file
        found = STATES[state]()
        traces = {}
        for each in found:
            for job in each['jobs']:
                traces[str(job['id'])] = MACOS_LOG if job['status'] == 'failed' else RUNNING_LOG if job['status'] == 'running' else PASSED_LOG
        self.keep({'project': 'group/app', 'host': HOST, 'pipelines': found, 'traces': traces, 'tests': TESTS, 'writes': [], 'refuse': {}, **more})

    def keep(self, state):
        with open(self.file, 'w', encoding='utf-8') as file:
            json.dump(state, file)

    def now(self):
        with open(self.file, encoding='utf-8') as file:
            return json.load(file)

    def change(self, act):
        state = self.now()
        act(state)
        self.keep(state)

    def writes(self):
        return self.now()['writes']


ADDRESS = '#t/101/355/pipelines'


def main(args):
    state = args[2] if len(args) > 2 else 'failed'
    with PipelinesServer(state) as server:
        if args[0] == 'serve':
            print(server.url + '?new-ticket-page=1' + ADDRESS, flush=True)
            while True:
                time.sleep(60)
        size = args[3] if len(args) > 3 else '1512x945'
        probe = args[4] if len(args) > 4 else 'null'
        print(json.dumps(look(server, ADDRESS, probe, size, os.path.abspath(args[1]), dark=args[5] if len(args) > 5 else '1'), indent=1))


if __name__ == '__main__':
    main(sys.argv[1:] or ['serve'])
