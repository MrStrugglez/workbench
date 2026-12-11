"""Devices read from what the tools print on this Mac (adb, devicectl, simctl, avdmanager), what may be done to one and when, the old page's
stars carried over, and a chore that's refused when the app on the device can't be stopped (docs/ticket-revamp/specs/devices.md)."""

import unittest

import wb_device_list as lists
import wb_device_read as read
import wb_device_rules as rules
from wb_device_chores import Chores
from wb_shared import Conflict

# adb devices -l: a phone over USB and Wi-Fi at once, one that hasn't allowed this Mac, one offline, and an emulator.
ADB = """List of devices attached
R5CW21HAJBZ            device usb:0-1 product:dm3qxxx model:SM_S918B device:dm3q transport_id:3
192.168.1.20:5555      device product:dm3qxxx model:SM_S918B device:dm3q transport_id:4
38121FDJH00B7Z         unauthorized usb:1-1 transport_id:5
0A1B2C3D               offline transport_id:6
emulator-5554          device product:sdk_gphone64_arm64 model:sdk_gphone64_arm64 device:emu64a transport_id:1
"""

DEVICECTL = [
    {'hardwareProperties': {'reality': 'physical', 'platform': 'iOS', 'udid': 'A1', 'deviceType': 'iPhone', 'marketingName': 'iPhone 13'},
     'deviceProperties': {'name': 'Work iPhone', 'osVersionNumber': '27.0.1'}, 'connectionProperties': {'pairingState': 'paired', 'tunnelState': 'unavailable'}},
    {'hardwareProperties': {'reality': 'physical', 'platform': 'iOS', 'udid': 'B2', 'deviceType': 'iPhone'},
     'deviceProperties': {'name': 'New iPhone'}, 'connectionProperties': {'pairingState': 'unpaired', 'transportType': 'wired'}},
    {'hardwareProperties': {'reality': 'simulated', 'platform': 'iOS', 'udid': 'C3'}, 'deviceProperties': {'name': 'iPhone 17'}},
]

AVDMANAGER = """Available devices definitions:
id: 0 or "automotive_1024p_landscape"
    Name: Automotive (1024p landscape)
    OEM : Google
    Tag : android-automotive-playstore
---------
id: 30 or "pixel_8"
    Name: Pixel 8
    OEM : Google
---------
id: 31 or "pixel_9_pro_xl"
    Name: Pixel 9 Pro XL
    OEM : Google
---------
id: 40 or "pixel_tablet"
    Name: Pixel Tablet
    OEM : Google
---------
id: 50 or "Galaxy Nexus"
    Name: Galaxy Nexus
    OEM : Google
"""


class ReadTest(unittest.TestCase):
    def test_android_phones(self):
        listed = read.adb_devices(ADB)
        props = {'R5CW21HAJBZ': {'model': 'SM-S918B', 'release': '17', 'serialno': 'R5CW21HAJBZ'},
                 '192.168.1.20:5555': {'model': 'SM-S918B', 'release': '17', 'serialno': 'R5CW21HAJBZ'}}
        found = read.phones(listed, props)
        self.assertEqual([(each['id'], each['state'], each['connection'], each['version']) for each in found],
                         [('serial:R5CW21HAJBZ', 'on', 'USB', 'Android 17'), ('serial:38121FDJH00B7Z', 'asks', 'USB', None), ('serial:0A1B2C3D', 'away', 'USB', None)])
        self.assertEqual(read.android_version('36'), 'Android 16')

    def test_iphones(self):
        found = read.iphones(DEVICECTL)
        self.assertEqual([(each['name'], each['state'], each['connection']) for each in found], [('Work iPhone', 'away', None), ('New iPhone', 'asks', 'USB')])

    def test_models_and_versions_fit(self):
        self.assertEqual([each['id'] for each in read.avd_models(AVDMANAGER)], ['pixel_9_pro_xl', 'pixel_8', 'pixel_tablet'])
        images = read.system_images(['/sdk/system-images/android-36/google_apis_playstore_ps16k/arm64-v8a', '/sdk/system-images/android-36/google_apis_playstore/arm64-v8a',
                                     '/sdk/system-images/android-35/google_apis_playstore_ps16k/arm64-v8a'])
        self.assertEqual([(each['id'], each['version']) for each in images],
                         [('system-images;android-36;google_apis_playstore;arm64-v8a', 'Android 16'), ('system-images;android-35;google_apis_playstore_ps16k;arm64-v8a', 'Android 15')])
        runtimes = [{'identifier': 'com.apple.CoreSimulator.SimRuntime.iOS-27-0', 'isAvailable': True, 'platform': 'iOS',
                     'supportedDeviceTypes': [{'identifier': 'x.iPhone-18-Pro', 'name': 'iPhone 18 Pro', 'productFamily': 'iPhone'}]},
                    {'identifier': 'com.apple.CoreSimulator.SimRuntime.iOS-18-4', 'isAvailable': True, 'platform': 'iOS',
                     'supportedDeviceTypes': [{'identifier': 'x.iPhone-16', 'name': 'iPhone 16', 'productFamily': 'iPhone'}]}]
        models, versions = read.sim_models(runtimes)
        self.assertEqual([each['version'] for each in versions], ['iOS 27.0', 'iOS 18.4'])
        pro = next(each for each in models if each['name'] == 'iPhone 18 Pro')
        self.assertTrue(rules.fits(pro, 'com.apple.CoreSimulator.SimRuntime.iOS-27-0'))
        self.assertFalse(rules.fits(pro, 'com.apple.CoreSimulator.SimRuntime.iOS-18-4'))
        self.assertEqual(read.avd_name(' My phone (2) '), 'My_phone__2_')
        self.assertEqual(rules.name_taken('Pixel_8', ['Pixel_8']), 'Pixel_8 is taken. Choose another name.')


class RulesTest(unittest.TestCase):
    EMULATOR = {'id': 'avd:x', 'name': 'optimi tackle', 'kind': 'emulator', 'state': 'on', 'connection': None}

    def test_what_may_be_done(self):
        self.assertIsNone(rules.refusal(self.EMULATOR, 'wipe'))
        self.assertEqual(rules.refusal(self.EMULATOR, 'start'), "That can't be done to optimi tackle now.")
        self.assertEqual(rules.refusal(self.EMULATOR, 'wipe', 'start'), 'optimi tackle is starting.')
        phone = {'id': 'serial:1', 'name': 'Pixel 8', 'kind': 'phone', 'state': 'on', 'connection': 'USB', 'user': {'label': '#355'}}
        self.assertEqual(rules.refusal(phone, 'wifi'), 'Stop the app first')
        self.assertEqual(rules.refusal(None, 'wipe'), "It's no longer on this Mac.")

    def test_stars_carried_once_and_usual_joined_once(self):
        usual = lists.carried([], [{'id': 'avd:x', 'name': 'optimi tackle', 'detail': 'Android 16'}, {'id': 'avd:x', 'name': 'again'}, 'junk'])
        self.assertEqual(usual, [{'id': 'avd:x', 'name': 'optimi tackle', 'kind': None, 'platform': None, 'form': None, 'version': 'Android 16'}])
        self.assertEqual(lists.joined(usual, {'id': 'avd:x', 'name': 'x'}), usual)


class Slots:
    def __init__(self, release):
        self.release = release

    def merged(self, name):
        return {}

    def call(self, name, *args):
        return self.release(*args)


class Look:
    def __init__(self, device):
        self.device = device
        self.again = []

    def fresh(self, device_id):
        return self.device

    def look_again(self, kinds):
        self.again.append(kinds)


class ChoresTest(unittest.TestCase):
    def test_nothing_is_done_when_the_app_cant_be_stopped(self):
        def refuse(device_id):
            raise Conflict("it won't stop")
        app = type('App', (), {'slots': Slots(refuse)})()
        device = {'id': 'avd:x', 'name': 'optimi tackle', 'kind': 'emulator', 'state': 'on', 'connection': None}
        chores = Chores(app, Look(device), None)
        chores.users = lambda: {'avd:x': {'label': '#353'}}
        wiped = []
        chores._wipe = wiped.append
        with self.assertRaises(Conflict) as said:
            chores.do('avd:x', 'wipe')
        self.assertEqual(str(said.exception), "#353's app couldn't be stopped, so nothing was done to optimi tackle: it won't stop")
        self.assertEqual(wiped, [])
        self.assertEqual(chores.doing, {})


if __name__ == '__main__':
    unittest.main()
