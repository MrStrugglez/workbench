"""Run's rules without a server (docs/ticket-revamp/specs/run.md): the configurations of both repos, the Run button's table row by row, the
steps from real flutter lines, a reload that doesn't compile, how a run that ended is told, .NET's environment and address, and what Claude may do."""

import unittest

import wb_run_api_rules as api
import wb_run_button as buttons
import wb_run_claude as claude
import wb_run_configs as configs
import wb_run_steps as steps
from wb_run_choice import config_choice, device_choice

# optimi-app's launch.json, as it is (env file names only).
APP = [{'name': f'{env} {mode}', 'request': 'launch', 'type': 'dart', 'program': 'lib/main.dart', 'flutterMode': mode.lower(),
        'toolArgs': ['--flavor', flavor, f'--dart-define-from-file=config/env/env.{env.lower()}']}
       for env, mode, flavor in (('Local', 'Debug', 'staging'), ('Dev', 'Debug', 'staging'), ('Staging', 'Profile', 'staging'), ('Prod', 'Release', 'prod'))]
# optimi-app-api's.
API = [{'name': 'Local Debug', 'type': 'coreclr', 'request': 'launch', 'preLaunchTask': 'Project: Build',
        'program': '${workspaceFolder}/OptimiAppApi/bin/Debug/net10.0/optimi-app-api.dll', 'cwd': '${workspaceFolder}/OptimiAppApi',
        'env': {'ASPNETCORE_ENVIRONMENT': 'Local'}, 'serverReadyAction': {'action': 'openExternally', 'pattern': r'\bNow listening on:\s+(https?://\S+)', 'uriFormat': '%s/scalar'}}]

PIXEL = {'id': 'serial:P8', 'name': 'Pixel 8', 'kind': 'phone', 'platform': 'android', 'state': 'on'}
XL = {'id': 'avd:XL', 'name': 'Pixel 9 Pro XL', 'kind': 'emulator', 'platform': 'android', 'state': 'off'}
SIM = {'id': 'sim:1', 'name': 'iPhone 18 Pro', 'kind': 'simulator', 'platform': 'ios', 'state': 'off'}
CONFIG = {'name': 'Local Debug', 'mode': 'debug', 'off': None, 'config': {}}


def run(ticket='101-355', place='serial:P8', state='running', **more):
    iid = ticket.split('-')[1]
    return {'id': f'r{iid}{place}', 'kind': 'app', 'ticket': ticket, 'iid': int(iid), 'place': place, 'device': place, 'deviceName': 'Pixel 8',
            'config': 'Dev Debug', 'project': 'group/app', 'state': state, **more}


class ConfigsTest(unittest.TestCase):
    def test_both_repos(self):
        shown = configs.shown(APP + API + [{'name': 'Attach', 'type': 'dart', 'request': 'attach'}, {'name': 'Node', 'type': 'node', 'request': 'launch'}], ['android', 'ios'])
        self.assertEqual([(each['name'], each['kind'], each['mode'], each['flavor'], each['envFile']) for each in shown],
                         [('Local Debug', 'flutter', 'debug', 'staging', 'env.local'), ('Dev Debug', 'flutter', 'debug', 'staging', 'env.dev'),
                          ('Staging Profile', 'flutter', 'profile', 'staging', 'env.staging'), ('Prod Release', 'flutter', 'release', 'prod', 'env.prod'),
                          ('Local Debug', 'dotnet', 'debug', None, None)])

    def test_a_variable_vs_code_fills_in_is_off(self):
        found = configs.shown([{'name': 'Asks', 'type': 'dart', 'toolArgs': ['--flavor', '${input:flavor}']}], ['android'])
        self.assertEqual(found[0]['off'], 'VS Code fills in ${input:flavor} when it starts')

    def test_nothing_to_run(self):
        self.assertEqual(configs.nothing('miebooks-android', False, []), 'miebooks-android has no .vscode/launch.json, so there\'s nothing to run here.')

    def test_last_choice(self):
        shown = configs.shown(APP, ['android'])
        self.assertEqual(config_choice(shown, 'Gone', 'Dev Debug'), 'Dev Debug')
        self.assertEqual(config_choice(shown), 'Local Debug')


class ButtonTest(unittest.TestCase):
    def say(self, device, runs=(), config=CONFIG, last=None, line='Reads env.local from your clone.'):
        found = buttons.button(device, config, '101-355', 'group/app', list(runs), line, last)
        return found['label'], found['off'], found['line']

    def test_each_row(self):
        self.assertEqual(self.say(None), ('Run', True, 'There is no device to run on yet.'))
        self.assertEqual(self.say({**PIXEL, 'state': 'asks'}), ('Run', True, 'Unlock the phone and tap Allow. Run comes on by itself.'))
        self.assertEqual(self.say({**PIXEL, 'platform': 'ios', 'kind': 'iPhone', 'state': 'asks'})[2], 'Unlock the phone and tap Trust. Run comes on by itself.')
        self.assertEqual(self.say({**PIXEL, 'state': 'away'}), ('Run', True, "Pixel 8 isn't connected. Plug it in, or choose another."))
        self.assertEqual(self.say({**XL, 'chore': 'wipe'}), ('Run', True, "Pixel 9 Pro XL: wiping. Run comes on when that's done."))
        self.assertEqual(self.say(SIM, config={**CONFIG, 'mode': 'profile'}), ('Run', True, 'Simulators only run debug.'))
        self.assertEqual(self.say(PIXEL, [run('101-353')]),
                         ('Replace #353 and run', False, "#353's app (Dev Debug) is running there. Both tickets install the same app, so yours takes its place."))
        self.assertEqual(self.say(PIXEL, [run(config='Local Debug')]), ('Run again', False, 'Stops the app, builds it again and starts it.'))
        self.assertEqual(self.say(PIXEL, [run()]), ('Run again', False, 'Stops the app, builds it again with Local Debug and starts it.'))
        self.assertEqual(self.say(XL, [run()]), ('Run here instead', False, '#355 stops on Pixel 8 first. Pixel 9 Pro XL is off, so it starts too.'))
        self.assertEqual(self.say(PIXEL, last={'state': 'failed'})[:2], ('Run again', False))
        self.assertEqual(self.say(XL), ('Run', False, "It's off, so it starts first. An emulator takes a minute or two to boot."))
        self.assertEqual(self.say(PIXEL), ('Run', False, 'Reads env.local from your clone.'))

    def test_refusal_names_the_other_ticket_first_and_ignores_ended_runs(self):
        runs = [run(place='avd:XL'), run('101-14'), run('101-20', state='stopped')]
        self.assertEqual(buttons.refusal(runs, '101-355', 'serial:P8', [])[0], "#14's app (Dev Debug) is running on Pixel 8 now.")
        self.assertIsNone(buttons.refusal(runs, '101-355', 'serial:P8', [r['id'] for r in runs]))

    def test_the_api_has_the_port_as_its_place(self):
        found = buttons.api_button({'config': API[0]}, '101-355', 5000, [run('101-14', place='port:5000')])
        self.assertEqual((found['label'], found['line']), ('Replace #14 and run', "#14's API is running at the same address, so it stops first."))


class StepsTest(unittest.TestCase):
    def test_from_real_lines(self):
        lines = ['Launching lib/main.dart on Pixel 8 in debug mode...', "Running Gradle task 'assembleStagingDebug'...", 'Installing build/app/outputs/flutter-apk/app.apk...',
                 'Syncing files to device Pixel 8...', 'Flutter run key commands.']
        self.assertEqual([steps.from_line(line) for line in lines], [None, None, 'Installing', 'Starting the app', 'running'])
        self.assertEqual(steps.plan('simulator', True), ['Starting the simulator', 'Building the app', 'Starting the app'])
        self.assertEqual(steps.plan('Mac', False, 'Pub get'), ['Pub get', 'Building the app', 'Starting the app'])

    def test_a_skipped_step_counts_as_done(self):
        found = steps.chips(['Building the app', 'Installing', 'Starting the app'], 'Starting the app', 'starting')
        self.assertEqual([chip['state'] for chip in found], ['done', 'done', 'run'])

    def test_reload_words(self):
        self.assertEqual(steps.note('Reloaded 3 of 912 libraries in 402ms.'), ('Reloaded 3 of 912 libraries in 402ms.', 'ok'))
        self.assertEqual(steps.note('Hot reload rejected: Const class cannot become non-const')[1], 'warn')
        self.assertEqual(steps.note('Try again after fixing the above error(s).'), ("The code doesn't compile. The log says where.", 'bad'))
        silent = {'noteTone': 'busy', 'noteAt': 1000, 'note': 'Reloading'}
        self.assertEqual(steps.note_now(silent, 32_000)['words'], 'No answer from flutter. The log may say why.')

    def test_how_a_run_ended(self):
        self.assertEqual(steps.ended(0, False, True, True), ('stopped', 'Stopped by itself: lost connection to the device', None))
        self.assertEqual(steps.ended(134, False, True, False), ('stopped', 'Stopped by itself (exit 134)', 'bad'))
        self.assertEqual(steps.ended(1, True, False, False)[0], 'stopped')
        self.assertEqual(steps.ended(127, False, False, False)[1], "flutter wasn't found by your login shell. Add it to your PATH.")
        self.assertEqual(steps.title('Pixel 8', 'Building the app'), "Didn't start on Pixel 8: the build failed")


class ApiTest(unittest.TestCase):
    def test_environment_and_port(self):
        settings = {'profiles': {'Docker': {'commandName': 'Docker'}, 'Local': {'commandName': 'Project', 'applicationUrl': 'http://localhost:5181',
                                                                                    'environmentVariables': {'A': '1'}}}}
        chosen = api.profile(settings, None, False)
        env = api.environment({}, chosen, {'A': '2'})
        self.assertEqual((env['A'], env['ASPNETCORE_URLS']), ('2', 'http://localhost:5181'))
        self.assertEqual(api.port([], env), 5181)
        self.assertEqual(api.port(['--urls', 'http://0.0.0.0:7000'], env), 7000)
        self.assertEqual(api.port([], {}), 5000)
        self.assertIsNone(api.profile(settings, None, True))

    def test_address_and_open(self):
        url = api.address('      Now listening on: http://[::]:5000', API[0]['serverReadyAction']['pattern'])
        self.assertEqual(url, 'http://localhost:5000')
        self.assertEqual(api.open_target(API[0]['serverReadyAction'], url), ('http://localhost:5000/scalar', 'Open API reference'))
        self.assertEqual(api.open_target(None, url), (url, 'Open'))
        self.assertEqual(api.command('/x/api.dll', ['--a']), ['dotnet', '/x/api.dll', '--a'])


class ClaudeTest(unittest.TestCase):
    def test_only_its_own_tickets_run(self):
        self.assertIsNone(claude.may_stop(run(), '101-355'))
        self.assertEqual(claude.may_stop(run('101-14'), '101-355'), "That's #14's app. Only the user stops another ticket's app.")
        self.assertIn('Free devices: Pixel 9 Pro XL (avd:XL)', claude.blocked([run('101-14')], '101-355', 'serial:P8', [PIXEL, XL]))

    def test_free_devices_only(self):
        found = device_choice([PIXEL, XL], ['android'], '101-355', [run('101-14')], free_only=True)
        self.assertEqual(found, 'avd:XL')


if __name__ == '__main__':
    unittest.main()
