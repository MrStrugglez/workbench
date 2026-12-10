"""The devices a folder's app can run on: only the platforms it has folders for, iOS simulators from simctl (every
one, newest iOS first, its version as the detail), the rest from `flutter devices` (its simulators and Android left to the
others), and an id that says how to reach each."""

import json
import os
import tempfile
import unittest
from unittest import mock

import wb_devices

SIMCTL = {'devices': {
    'com.apple.CoreSimulator.SimRuntime.iOS-26-4': [{'name': 'iPhone 17', 'udid': 'OLD', 'state': 'Shutdown'},
                                                    {'name': 'iPhone 16', 'udid': 'OLD-UP', 'state': 'Booted'}],
    'com.apple.CoreSimulator.SimRuntime.iOS-27-0': [{'name': 'iPhone 18 Pro', 'udid': 'NEW', 'state': 'Shutdown'}],
    'com.apple.CoreSimulator.SimRuntime.watchOS-12-0': [{'name': 'Watch', 'udid': 'W', 'state': 'Shutdown'}],
}}
FLUTTER = [
    {'name': 'macOS', 'id': 'macos', 'isSupported': True, 'targetPlatform': 'darwin', 'emulator': False},
    {'name': 'Chrome', 'id': 'chrome', 'isSupported': True, 'targetPlatform': 'web-javascript', 'emulator': False},
    {'name': 'iPhone 16', 'id': 'OLD-UP', 'isSupported': True, 'targetPlatform': 'ios', 'emulator': True},
    {'name': 'Pixel', 'id': 'emulator-5554', 'isSupported': True, 'targetPlatform': 'android-arm64', 'emulator': True},
]


def fake_out(command, timeout=30):
    if command[:2] == ['xcrun', 'simctl']:
        return json.dumps(SIMCTL)
    return 'Resolving dependencies…\n' + json.dumps(FLUTTER)


class DevicesTest(unittest.TestCase):
    def setUp(self):
        self.folder = tempfile.TemporaryDirectory()
        self.addCleanup(self.folder.cleanup)
        patches = [mock.patch.object(wb_devices, '_out', fake_out),
                   mock.patch.object(wb_devices.wb_android, 'adb', return_value=None)]
        for patch in patches:
            patch.start()
            self.addCleanup(patch.stop)

    def app_with(self, *platforms):
        for name in platforms:
            os.makedirs(os.path.join(self.folder.name, name))
        return self.folder.name

    def test_only_the_platforms_the_app_has_are_offered(self):
        ids = [d['id'] for d in wb_devices.devices(self.app_with('ios', 'macos', 'windows'))]
        self.assertEqual(ids, ['sim:NEW', 'sim:OLD', 'sim:OLD-UP', 'flutter:macos'])

    def test_a_web_app_gets_the_browser(self):
        self.assertEqual([d['id'] for d in wb_devices.devices(self.app_with('web'))], ['flutter:chrome'])

    def test_simulators_say_their_ios_and_whether_its_the_newest(self):
        sims = wb_devices.simulators()
        self.assertEqual([(d['name'], d['detail'], d['newest'], d['running']) for d in sims],
                         [('iPhone 18 Pro', 'iOS 27.0', True, False), ('iPhone 17', 'iOS 26.4', False, False),
                          ('iPhone 16', 'iOS 26.4', False, True)])

    def test_each_id_says_how_to_reach_it(self):
        with mock.patch.object(wb_devices, 'boot_simulator', return_value='NEW') as boot:
            self.assertEqual(wb_devices.target_for('sim:NEW', print, lambda: False), 'NEW')
            boot.assert_called_once()
        self.assertEqual(wb_devices.target_for('flutter:macos', print, lambda: False), 'macos')
        with self.assertRaises(RuntimeError):
            wb_devices.target_for('avd:Pixel', print, lambda: False)
        with self.assertRaises(LookupError):
            wb_devices.target_for('nope', print, lambda: False)


class ChoresTest(unittest.TestCase):
    """Starting, shutting down, restarting (cold) and wiping: what each asks of the emulator and of simctl."""

    def setUp(self):
        self.calls = []
        patches = [
            mock.patch.object(wb_devices.wb_android, 'emulator', return_value='/sdk/emulator'),
            mock.patch.object(wb_devices.wb_android, 'stop_avd', lambda name: self.calls.append(('stop', name))),
            mock.patch.object(wb_devices.wb_android, 'start_avd', lambda name, *flags: self.calls.append(('start', name, *flags))),
            mock.patch.object(wb_devices, 'simctl', lambda *args: self.calls.append(('simctl', *args))),
            mock.patch.object(wb_devices.subprocess, 'run'),
        ]
        for patch in patches:
            patch.start()
            self.addCleanup(patch.stop)

    def test_an_emulator_restarts_cold_and_wipes_by_starting_wiped(self):
        wb_devices.manage('avd:Pixel', 'restart')
        wb_devices.manage('avd:Pixel', 'wipe')
        wb_devices.manage('avd:Pixel', 'stop')
        self.assertEqual(self.calls, [('stop', 'Pixel'), ('start', 'Pixel', '-no-snapshot-load'),
                                      ('stop', 'Pixel'), ('start', 'Pixel', '-wipe-data'), ('stop', 'Pixel')])

    def test_a_simulator_is_erased_and_left_off(self):
        wb_devices.manage('sim:NEW', 'wipe')
        wb_devices.manage('sim:NEW', 'start')
        self.assertEqual(self.calls, [('simctl', 'shutdown', 'NEW'), ('simctl', 'erase', 'NEW'), ('simctl', 'boot', 'NEW')])

    def test_only_emulators_and_simulators_and_known_chores(self):
        with self.assertRaises(LookupError):
            wb_devices.manage('flutter:macos', 'stop')
        with self.assertRaises(ValueError):
            wb_devices.manage('avd:Pixel', 'explode')


if __name__ == '__main__':
    unittest.main()
