"""Looking for devices (docs/ticket-revamp/specs/devices.md, rule 15): each kind on its own thread, Android and simulators every 3 seconds,
iPhones and browsers every 15, and only while a list is open (watched in the last 10 seconds). A slow or failing kind never holds up the
others: the answer is what each knows by then, what's still being looked for, and what failed, in words."""

import threading
import time

import wb_adb
import wb_device_read as read
import wb_xcrun

WATCH_SECONDS = 10
EVERY = {'android': 3, 'simulators': 3, 'iphones': 15, 'browser': 15}
FAILED = {'android': "Couldn't look for Android devices", 'simulators': "Couldn't look for simulators", 'iphones': "Couldn't look for iPhones",
          'browser': "Couldn't look for browsers"}


class Looking:
    def __init__(self):
        self.lock = threading.Lock()
        self.found = {}       # kind → [device], from its last look that worked
        self.answered = set()  # kinds whose last look worked
        self.errors = {}      # kind → words, while its looks fail
        self.threads = {}
        self.watched = {}     # kind → until when it's looked at
        self.again = {kind: threading.Event() for kind in EVERY}
        self.turns = {kind: threading.Lock() for kind in EVERY}  # one look of a kind at a time
        self.props = {}       # adb serial → what the phone said of itself
        self.mac = read.mac(wb_xcrun.mac_version())

    def watch(self, kinds=('android', 'simulators', 'iphones')):
        until = time.time() + WATCH_SECONDS
        with self.lock:
            for kind in kinds:
                self.watched[kind] = until
                if kind not in self.threads or not self.threads[kind].is_alive():
                    self.threads[kind] = threading.Thread(target=self._loop, args=(kind,), daemon=True)
                    self.threads[kind].start()

    def look_again(self, kinds=EVERY):
        """⟳: every kind looks now, the slow ones too."""
        for kind in kinds:
            self.again[kind].set()

    def now(self):
        """(every device known, the kinds that answered, the kinds still being looked for, failures)."""
        with self.lock:
            found = [device for kind in ('android', 'simulators', 'iphones', 'browser') for device in self.found.get(kind, [])]
            looking = [kind for kind in self.watched if kind not in self.found and kind not in self.errors]
            return [*found, self.mac], {*self.answered, 'mac'}, looking, dict(self.errors)

    def _loop(self, kind):
        while time.time() < self.watched.get(kind, 0):
            self.once(kind)
            self.again[kind].wait(EVERY[kind])
            self.again[kind].clear()

    def once(self, kind):
        try:
            with self.turns[kind]:
                found = getattr(self, f'_{kind}')()
        except (RuntimeError, OSError, ValueError) as error:
            with self.lock:
                self.answered.discard(kind)
                self.errors[kind] = f'{FAILED[kind]}: {error}' if not str(error).startswith(('Android:', 'iOS:')) else str(error)
            return
        with self.lock:
            self.found[kind] = found
            self.answered.add(kind)
            self.errors.pop(kind, None)

    def _android(self):
        listed = read.adb_devices(wb_adb.listed())
        seen = {each['serial'] for each in listed}
        for gone in [serial for serial in self.props if serial not in seen]:
            del self.props[gone]
        for each in listed:
            if each['status'] == 'device' and not each['emulator'] and not self.props.get(each['serial']):
                self.props[each['serial']] = wb_adb.props(each['serial'])
        running = {}
        for each in listed:
            if each['emulator'] and each['status'] in ('device', 'offline'):
                # Asked at every look, never remembered: a serial an emulator gave up goes to the next one that boots.
                name = wb_adb.emulator_name(each['serial'])
                if name:
                    running[name] = {'serial': each['serial'], 'booted': each['status'] == 'device' and wb_adb.booted(each['serial'])}
        emulators = [read.avd(name, wb_adb.avd_config(name), running.get(name)) for name in wb_adb.avds()]
        return read.phones(listed, self.props) + emulators

    @staticmethod
    def _simulators():
        return read.simulators(wb_xcrun.simulators())

    @staticmethod
    def _iphones():
        return read.iphones(wb_xcrun.real_devices())

    @staticmethod
    def _browser():
        return read.browsers(wb_xcrun.flutter_devices())

    def device(self, device_id):
        found, _, _, _ = self.now()
        return next((device for device in found if device['id'] == device_id), None)

    def fresh(self, device_id):
        """The device after a look of its own kind now, for a chore or a run about to use it."""
        kind = {'avd': 'android', 'serial': 'android', 'sim': 'simulators'}.get(device_id.partition(':')[0])
        if kind:
            self.once(kind)
        return self.device(device_id)
