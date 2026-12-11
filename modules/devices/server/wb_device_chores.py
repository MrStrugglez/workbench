"""Doing things to a device (docs/ticket-revamp/specs/devices.md, rules 16 to 22): one at a time per device, seen by every window while
it's going on; before a shut down, restart, wipe or delete the app on it is stopped through devices.release, and if that fails nothing is done."""

import threading
import time

import wb_adb
import wb_device_read as read
import wb_xcrun
from wb_device_rules import RELEASE_FIRST, name_taken, refusal
from wb_shared import Conflict

BOOT_SECONDS = 240


class Chores:
    def __init__(self, app, look, usual):
        self.app, self.look, self.usual = app, look, usual
        self.lock = threading.Lock()
        self.doing = {}  # device id → the chore going on
        self.booting = {}  # device id → when it was started, until it's on

    def users(self):
        return self.app.slots.merged('devices.users')

    def device(self, device_id):
        device = self.look.fresh(device_id)
        return device and {**device, 'user': self.users().get(device_id)}

    def do(self, device_id, chore):
        device = self.device(device_id)
        # One booting (also for a run) isn't started again; shutting it down stays possible.
        booting = 'start' if chore == 'start' and self.now().get(device_id) == 'start' else None
        with self.lock:
            why = refusal(device, chore, self.doing.get(device_id) or booting)
            if why:
                raise Conflict(why)
            self.doing[device_id] = chore
        try:
            if chore in RELEASE_FIRST and device.get('user'):
                self.release(device)
            getattr(self, f'_{chore}')(device)
        except (RuntimeError, OSError) as error:
            raise Conflict(str(error)) from error
        finally:
            with self.lock:
                self.doing.pop(device_id, None)
            self.look.look_again(('android', 'simulators'))
        return {'ok': True}

    def release(self, device):
        """Stops the app on it first; Conflict when that fails, so nothing else is done (rule 17)."""
        try:
            self.app.slots.call('devices.release', device['id'])
        except Conflict as error:
            raise Conflict(f"{device['user']['label']}'s app couldn't be stopped, so nothing was done to {device['name']}: {error}") from error

    # Emulators and simulators

    def _shut(self, device):
        if device['kind'] == 'simulator':
            wb_xcrun.shutdown(device['udid'])
        elif device.get('serial') and not wb_adb.kill(device['serial'], lambda: {each['serial'] for each in read.adb_devices(wb_adb.listed())}):
            raise RuntimeError(f"{device['name']} didn't shut down in {wb_adb.SHUTDOWN_SECONDS} seconds.")

    def _start(self, device):
        self.boots(device)
        if device['kind'] == 'simulator':
            wb_xcrun.boot(device['udid'])
        else:
            wb_adb.start_avd(device['avd'])

    def _stop(self, device):
        self._shut(device)

    def _cold(self, device):
        self._shut(device)
        self.boots(device)
        wb_adb.start_avd(device['avd'], '-no-snapshot-load')

    def _restart(self, device):
        self._shut(device)
        self.boots(device)
        wb_xcrun.boot(device['udid'])

    def _wipe(self, device):
        """An emulator can only wipe while starting, so it starts again as new; a simulator is erased and stays off (rule 18)."""
        self._shut(device)
        if device['kind'] == 'simulator':
            wb_xcrun.erase(device['udid'])
        else:
            self.boots(device)
            wb_adb.start_avd(device['avd'], '-wipe-data')

    def _delete(self, device):
        self._shut(device)
        if device['kind'] == 'simulator':
            wb_xcrun.delete(device['udid'])
        else:
            wb_adb.delete(device['avd'])
        self.usual.drop([device['id']])

    # Phones

    def _wifi(self, device):
        address = wb_adb.wifi_address(device['serial'])
        if not address or not wb_adb.go_wifi(device['serial'], address):
            raise RuntimeError(f"Couldn't reach {device['name']} over Wi-Fi. Is it on the same network?")

    def _unwifi(self, device):
        wb_adb.leave_wifi(device['serial'])

    def _reconnect(self, device):
        wb_adb.reconnect(device['serial'])

    # A new one

    def new_choices(self, platform):
        """What the form offers: { models: [{ id, name, form, versions }], versions: [{ id, version }], taken, error }."""
        try:
            if platform == 'ios':
                models, versions = read.sim_models(wb_xcrun.runtimes())
                return {'models': models, 'versions': versions, 'taken': [], 'error': None}
            versions = read.system_images(wb_adb.image_paths())
            models = [{**model, 'versions': [each['id'] for each in versions]} for model in read.avd_models(wb_adb.models())]
            return {'models': models, 'versions': versions, 'taken': wb_adb.avds(), 'error': None}
        except (RuntimeError, OSError, ValueError) as error:
            return {'models': [], 'versions': [], 'taken': [], 'error': str(error)}

    def create(self, body):
        platform, name = body.get('platform'), (body.get('name') or '').strip()
        model, version = body.get('model') or '', body.get('version') or ''
        if not name or not model or not version:
            raise ValueError('A model, a version and a name, please.')
        try:
            if platform == 'ios':
                device_id = f'sim:{wb_xcrun.create(name, model, version)}'
                facts = {'kind': 'simulator', 'platform': 'ios', 'form': 'tablet' if 'iPad' in model else 'phone', 'version': None}
            else:
                avd = read.avd_name(name)
                taken = name_taken(avd, wb_adb.avds())
                if taken:
                    raise Conflict(taken)
                wb_adb.create(avd, version, model, name)
                device_id = f'avd:{avd}'
                facts = {'kind': 'emulator', 'platform': 'android', 'form': 'tablet' if 'tablet' in model else 'phone', 'version': read.android_version(version.split(';')[1][8:])}
        except (RuntimeError, OSError) as error:
            raise Conflict(str(error)) from error
        self.usual.add({'id': device_id, 'name': name, **facts})
        self.look.look_again(('android', 'simulators'))
        return {'id': device_id}

    def now(self):
        """device id → the chore going on there; an emulator or simulator just started counts as starting until it's on (rule 5)."""
        with self.lock:
            for device_id, since in list(self.booting.items()):
                if time.time() - since > BOOT_SECONDS:
                    del self.booting[device_id]
            return {**{device_id: 'start' for device_id in self.booting}, **self.doing}

    def booted(self, device_id):
        with self.lock:
            self.booting.pop(device_id, None)

    def boots(self, device):
        with self.lock:
            self.booting[device['id']] = time.time()
