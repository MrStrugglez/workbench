"""What the phase 7 review found in looking for devices: an emulator serial taken over by another AVD, an emulator that can't list its AVDs,
adb's daemon lines, and a Start while a run is booting the emulator."""

import os
import stat
import tempfile
import unittest
from unittest import mock

import wb_adb
import wb_device_read as read
from wb_device_chores import Chores
from wb_device_look import Looking
from wb_shared import Conflict


class Emulators:
    """adb as far as _android asks it: one emulator serial, held by whichever AVD `holder` names now."""
    def __init__(self):
        self.holder = 'Pixel_7'

    def patches(self):
        return [mock.patch.object(wb_adb, 'listed', lambda: 'List of devices attached\nemulator-5554   device model:sdk transport_id:1\n'),
                mock.patch.object(wb_adb, 'emulator_name', lambda serial: self.holder),
                mock.patch.object(wb_adb, 'booted', lambda serial: True),
                mock.patch.object(wb_adb, 'avds', lambda: ['Pixel_7', 'Pixel_9']),
                mock.patch.object(wb_adb, 'avd_config', lambda name: {})]


class LookTest(unittest.TestCase):
    def test_a_serial_another_emulator_took_over_belongs_to_it(self):
        adb = Emulators()
        patches = adb.patches()
        for each in patches:
            each.start()
        self.addCleanup(lambda: [each.stop() for each in patches])
        look = Looking()
        first = {d['id']: (d['state'], d.get('serial')) for d in look._android()}
        self.assertEqual(first['avd:Pixel_7'], ('on', 'emulator-5554'))
        adb.holder = 'Pixel_9'  # Pixel 7 shut down; Pixel 9 booted on the same port
        then = {d['id']: (d['state'], d.get('serial')) for d in look._android()}
        self.assertEqual(then['avd:Pixel_9'], ('on', 'emulator-5554'))
        self.assertEqual(then['avd:Pixel_7'][0], 'off')

    def test_an_emulator_that_cant_list_its_avds_fails_the_look(self):
        sdk = tempfile.mkdtemp()
        os.makedirs(os.path.join(sdk, 'emulator'))
        with mock.patch.dict(os.environ, {'WORKBENCH_OFFLINE': '1', 'WORKBENCH_OFFLINE_ANDROID_HOME': sdk}):
            with self.assertRaises(RuntimeError):
                wb_adb.avds()  # no emulator at all
            tool = os.path.join(sdk, 'emulator', 'emulator')
            with open(tool, 'w') as file:
                file.write('#!/bin/sh\necho "broken" >&2\nexit 3\n')
            os.chmod(tool, stat.S_IRWXU)
            with self.assertRaises(RuntimeError):
                wb_adb.avds()
            with mock.patch.object(wb_adb, 'run', lambda command, timeout=10, given=None: (124, '', 'emulator took over 10 seconds')):
                with self.assertRaises(RuntimeError):
                    wb_adb.avds()
            with mock.patch.object(wb_adb, 'listed', lambda: 'List of devices attached\n'):
                look = Looking()
                look.once('android')
        self.assertNotIn('android', look.answered)  # so your usual emulators aren't dropped as gone
        self.assertIn('android', look.errors)

    def test_adbs_daemon_lines_arent_devices(self):
        text = ('* daemon not running; starting now at tcp:5037\n* daemon started successfully\nList of devices attached\n'
                'R5CW21HAJBZ  device usb:0-1 model:SM_S918B transport_id:3\n')
        self.assertEqual([each['serial'] for each in read.adb_devices(text)], ['R5CW21HAJBZ'])
        self.assertEqual(read.adb_devices('* daemon not running; starting now at tcp:5037\n'), [])


class Look:
    def __init__(self, device):
        self.device = device

    def fresh(self, device_id):
        return self.device

    def look_again(self, kinds):
        pass


class BootingTest(unittest.TestCase):
    def test_start_is_refused_while_a_run_boots_the_emulator(self):
        device = {'id': 'avd:Pixel_7', 'name': 'Pixel 7', 'kind': 'emulator', 'state': 'off', 'connection': None}
        chores = Chores(None, Look(device), None)
        chores.users = lambda: {}
        started = []
        chores._start = started.append
        chores.boots(device)  # a run began booting it
        with self.assertRaises(Conflict):
            chores.do('avd:Pixel_7', 'start')
        self.assertEqual(started, [])


if __name__ == '__main__':
    unittest.main()
