"""The devices of this Mac (docs/ticket-revamp/specs/devices.md): the list both places show, your usual devices, doing things to a device,
screenshots and the clipboard. It knows nothing of tickets: who has an app on a device comes from the slot devices.users, stopping it from
devices.release, and a screenshot is handed to devices.shot.

The service (app.service('devices')): list(platforms), reach(id, log, cancelled), screenshot(id), copy(paths), use(id)."""

import os
import time

import wb_adb
import wb_clipboard
import wb_device_list as lists
import wb_xcrun
from wb_device_chores import Chores
from wb_device_look import Looking
from wb_device_store import Store
from wb_shared import Conflict

PLATFORMS = ('android', 'ios', 'macos', 'web')
AVD_BOOT_SECONDS = 240
SIM_BOOT_SECONDS = 180


class Usual:
    def __init__(self, store):
        self.store = store

    def all(self):
        return self.store.read()['usual']

    def add(self, device):
        self.store.change(lambda kept: {**kept, 'usual': lists.joined(kept['usual'], device)})

    def drop(self, ids):
        self.store.change(lambda kept: {**kept, 'usual': [each for each in kept['usual'] if each['id'] not in ids]})

    def carry(self, pins):
        """The old page's stars, once."""
        self.store.change(lambda kept: kept if kept['carried'] else {'usual': lists.carried(kept['usual'], pins), 'carried': True})


class Devices:
    def __init__(self, app):
        self.app = app
        self.look = Looking()
        self.usual = Usual(Store(os.path.join(app.data, 'modules', 'devices')))
        self.chores = Chores(app, self.look, self.usual)

    def users(self):
        return self.app.slots.merged('devices.users')

    def list(self, platforms=None, fresh=None):
        """{ devices, looking, errors }: every device of those platforms, usual ones first (lists.listed says what each has). fresh: a device
        id whose kind is looked at again first, for a start about to use it."""
        kinds = ['android', 'simulators', 'iphones'] + (['browser'] if platforms and 'web' in platforms else [])
        self.look.watch(kinds)
        if fresh:
            self.look.fresh(fresh)
        found, answered, looking, errors = self.look.now()
        chores = self.chores.now()
        for device in found:
            if device['id'] in chores and chores[device['id']] == 'start' and device['state'] == 'on':
                self.chores.booted(device['id'])
        rows, gone = lists.listed(found, answered, self.usual.all(), self.users(), self.chores.now(), platforms)
        if gone:
            self.usual.drop(gone)
        return {'devices': rows, 'looking': looking, 'errors': errors}

    def device(self, device_id):
        return next((each for each in self.list()['devices'] if each['id'] == device_id), None)

    def use(self, device_id):
        """You ran on it: it joins your usual devices (rule 8)."""
        device = self.device(device_id)
        if device:
            self.usual.add(device)

    def reach(self, device_id, log, cancelled):
        """What `flutter run -d` takes for the device, booting an emulator or simulator first when it's off."""
        kind, _, name = device_id.partition(':')
        device = self.look.fresh(device_id) or {'name': name, 'state': 'away'}
        if kind == 'avd':
            return self._reach_avd(device, name, log, cancelled)
        if kind == 'sim':
            if device['state'] != 'on':
                log(f"Starting {device['name']}…\n")
                self.chores.boots({'id': device_id})
                wb_xcrun.boot(name)
                if not wb_xcrun.wait_booted(name, cancelled, SIM_BOOT_SECONDS):
                    raise RuntimeError(f"{device['name']} didn't finish booting in {SIM_BOOT_SECONDS // 60} minutes.")
                self.chores.booted(device_id)
            return name
        if kind == 'serial':
            if device['state'] == 'asks':
                raise RuntimeError(f"{device['name']} hasn't allowed this Mac. Unlock it and tap Allow.")
            if device['state'] != 'on':
                raise RuntimeError(f"{device['name']} isn't connected any more.")
            return device['serial']
        if kind == 'flutter' and name:
            if device.get('state') == 'away' and name != 'macos' and device.get('kind') == 'iPhone':
                raise RuntimeError(f"{device['name']} isn't connected any more.")
            return name
        raise LookupError(f'No device called {device_id}.')

    def _reach_avd(self, device, name, log, cancelled):
        if device['state'] == 'away' or name not in wb_adb.avds():
            raise LookupError(f'No emulator called {name}.')
        if device['state'] == 'off':
            log(f"Starting {device['name']}…\n")
            self.chores.boots({'id': device['id']})
            wb_adb.start_avd(name)
        deadline = time.time() + AVD_BOOT_SECONDS
        while time.time() < deadline:
            if cancelled():
                raise InterruptedError()
            now = self.look.fresh(device['id'])
            if now and now['state'] == 'on' and now.get('serial'):
                self.chores.booted(device['id'])
                log(f"{device['name']} is up as {now['serial']}.\n")
                return now['serial']
            time.sleep(2)
        raise RuntimeError(f"{device['name']} didn't finish booting in {AVD_BOOT_SECONDS // 60} minutes.")

    def screenshot(self, device_id):
        """A PNG in the device's full size (rule 24)."""
        device = self.look.fresh(device_id)
        if not device or not lists.can_shoot(device):
            raise Conflict("That device can't give a screenshot now.")
        try:
            return wb_xcrun.screenshot(device['udid']) if device['kind'] == 'simulator' else wb_adb.screenshot(device['serial'])
        except RuntimeError as error:
            raise Conflict(f"Couldn't take a screenshot of {device['name']}: {error}") from error

    @staticmethod
    def copy(paths):
        wb_clipboard.copy(paths)

    # Routes

    def answer(self, query):
        platforms = [each for each in (query.get('platforms') or '').split(',') if each in PLATFORMS] or None
        return self.list(platforms)

    def shot(self, body):
        """Camera: a screenshot, kept by whoever has an app on the device (devices.shot), and copied. A shot nobody keeps is only copied, from
        a file of its own."""
        device_id = body.get('device') or ''
        png = self.screenshot(device_id)
        kept = [each for each in self.app.slots.call('devices.shot', device_id, png) if each]
        path = kept[0]['path'] if kept else self._loose(png)
        try:
            self.copy([path])
        except RuntimeError as error:
            return {'kept': kept[0] if kept else None, 'copied': False, 'why': str(error)}
        return {'kept': kept[0] if kept else None, 'copied': True}

    def _loose(self, png):
        folder = os.path.join(self.app.data, 'modules', 'devices', 'shots')
        os.makedirs(folder, exist_ok=True)
        for old in os.listdir(folder):
            os.remove(os.path.join(folder, old))
        path = os.path.join(folder, f'{int(time.time() * 1000)}.png')
        with open(path, 'wb') as file:
            file.write(png)
        return path

    def release(self, body):
        """Stop app: whoever has an app on the device stops it, at once. The device stays on."""
        self.app.slots.call('devices.release', body.get('device') or '')
        return {'ok': True}

    def set_usual(self, body):
        device = self.device(body.get('device') or '')
        if not device:
            raise Conflict("It's no longer on this Mac.")
        if body.get('on'):
            self.usual.add(device)
        else:
            self.usual.drop([device['id']])
        return self.list()


_made = []


def the_devices(app):
    if not _made:
        _made.append(Devices(app))
    return _made[0]


def service(app):
    return the_devices(app)


def routes(app):
    devices = the_devices(app)
    return {
        'GET /api/devices': devices.answer,
        'GET /api/devices/used': lambda query: {'users': devices.users()},
        'POST /api/devices/look': lambda body: devices.look.look_again() or devices.list(),
        'POST /api/devices/chore': lambda body: devices.chores.do(body.get('device') or '', body.get('chore') or ''),
        'POST /api/devices/usual': devices.set_usual,
        'POST /api/devices/carry': lambda body: devices.usual.carry(body.get('pins') or []) or {'ok': True},
        'POST /api/devices/shot': devices.shot,
        'POST /api/devices/release': devices.release,
        'GET /api/devices/new': lambda query: devices.chores.new_choices(query.get('platform') or 'android'),
        'POST /api/devices/create': devices.chores.create,
    }
