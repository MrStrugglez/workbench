"""Android devices through the SDK's own tools: the phones and emulators adb sees, the emulators (AVDs) that could be
started, and starting one and waiting until it has booted. A device's id is `avd:<name>` for an emulator, running or
not, and `serial:<serial>` for anything else adb sees."""

import os
import subprocess
import time

BOOT_TIMEOUT_SECONDS = 240
SHUTDOWN_TIMEOUT_SECONDS = 20


def sdk():
    for name in ('ANDROID_HOME', 'ANDROID_SDK_ROOT'):
        if os.environ.get(name):
            return os.environ[name]
    return os.path.expanduser('~/Library/Android/sdk')


def tool(*parts):
    path = os.path.join(sdk(), *parts)
    return path if os.path.exists(path) else None


def adb():
    return tool('platform-tools', 'adb')


def emulator():
    return tool('emulator', 'emulator')


def _out(command, timeout=10):
    try:
        return subprocess.run(command, capture_output=True, text=True, timeout=timeout,
                              stdin=subprocess.DEVNULL).stdout
    except (OSError, subprocess.TimeoutExpired):
        return ''


def connected():
    """Serial -> description, for each device adb sees ready: the emulator's AVD name, or a phone's model."""
    if not adb():
        return {}
    found = {}
    for line in _out([adb(), 'devices', '-l']).splitlines()[1:]:
        parts = line.split()
        if len(parts) < 2 or parts[1] != 'device':
            continue
        serial = parts[0]
        if serial.startswith('emulator-'):
            found[serial] = {'avd': avd_of(serial)}
        else:
            model = next((p[6:] for p in parts if p.startswith('model:')), serial)
            found[serial] = {'model': model.replace('_', ' ')}
    return found


def avd_of(serial):
    lines = [line.strip() for line in _out([adb(), '-s', serial, 'emu', 'avd', 'name']).splitlines()]
    return next((line for line in lines if line and line != 'OK'), None)


def avds():
    return [line.strip() for line in _out([emulator(), '-list-avds']).splitlines()
            if line.strip() and not line.startswith('INFO')] if emulator() else []


def devices():
    """Every device to run on: phones first, then emulators, each {id, name, running, serial, kind, form, detail}."""
    seen = connected()
    running = {info['avd']: serial for serial, info in seen.items() if info.get('avd')}
    phones = [{'id': f'serial:{serial}', 'name': info['model'], 'running': True, 'serial': serial, 'kind': 'phone',
               'form': 'phone', 'detail': 'Plugged in'} for serial, info in seen.items() if 'model' in info]
    emulators = []
    for name in avds():
        facts = avd_facts(name)
        emulators.append({'id': f'avd:{name}', 'name': facts.get('name') or name.replace('_', ' '), 'running': name in running,
                          'serial': running.get(name), 'kind': 'emulator', 'form': facts.get('form', 'phone'),
                          'detail': f"API {facts['api']}" if facts.get('api') else 'Emulator'})
    return phones + emulators


def read_ini(path):
    found = {}
    try:
        with open(path, encoding='utf-8', errors='replace') as file:
            for line in file:
                key, sep, value = line.partition('=')
                if sep:
                    found[key.strip()] = value.strip()
    except OSError:
        pass
    return found


def avd_facts(name):
    """What the emulator's config.ini says: its display name, API level and whether it's a tablet (a wide screen). Its
    folder is the one ~/.android/avd/<name>.ini points at (not always <name>.avd)."""
    pointer = read_ini(os.path.expanduser(f'~/.android/avd/{name}.ini'))
    config = read_ini(os.path.join(pointer.get('path') or os.path.expanduser(f'~/.android/avd/{name}.avd'), 'config.ini'))
    if not config:
        return {}
    api = next((part[len('android-'):] for part in config.get('image.sysdir.1', '').split('/') if part.startswith('android-')), None)
    short_side = min(int(config.get('hw.lcd.width') or 0), int(config.get('hw.lcd.height') or 0)) if \
        (config.get('hw.lcd.width') or '').isdigit() and (config.get('hw.lcd.height') or '').isdigit() else 0
    tablet = 'tablet' in config.get('hw.device.name', '').lower() or short_side >= 1600
    return {'name': config.get('avd.ini.displayname'), 'api': api, 'form': 'tablet' if tablet else 'phone'}


def ready(serial):
    return _out([adb(), '-s', serial, 'shell', 'getprop', 'sys.boot_completed']).strip() == '1'


def serial_for(device_id, log, cancelled):
    """The serial to run on: a phone's, or an emulator's once it has booted (started now if it isn't running)."""
    kind, _, name = device_id.partition(':')
    if kind == 'serial':
        if name not in connected():
            raise RuntimeError(f'{name} is not connected any more.')
        return name
    if kind != 'avd' or name not in avds():
        raise LookupError(f'No emulator called {name}.')
    serial = next((s for s, info in connected().items() if info.get('avd') == name), None)
    if not serial:
        log(f'Starting the {name} emulator…\n')
        start_avd(name)
    deadline = time.time() + BOOT_TIMEOUT_SECONDS
    while time.time() < deadline and not cancelled():
        serial = serial or next((s for s, info in connected().items() if info.get('avd') == name), None)
        if serial and ready(serial):
            log(f'{name} is up as {serial}.\n')
            return serial
        time.sleep(2)
    if cancelled():
        raise InterruptedError()
    raise RuntimeError(f"The {name} emulator didn't finish booting in {BOOT_TIMEOUT_SECONDS // 60} minutes.")


def start_avd(name, *flags):
    """Starts the emulator and returns at once (it boots on its own). Flags: -no-snapshot-load for a cold boot,
    -wipe-data to start it as new."""
    if name not in avds():
        raise LookupError(f'No emulator called {name}.')
    subprocess.Popen([emulator(), '-avd', name, *flags], stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL,
                     stderr=subprocess.DEVNULL, start_new_session=True)


def stop_avd(name):
    """Shuts the emulator down if it's running, and waits until adb no longer sees it."""
    serial = next((s for s, info in connected().items() if info.get('avd') == name), None)
    if not serial:
        return
    _out([adb(), '-s', serial, 'emu', 'kill'])
    deadline = time.time() + SHUTDOWN_TIMEOUT_SECONDS
    while time.time() < deadline:
        if serial not in connected():
            time.sleep(1)  # the emulator's process outlives adb's sight of it by a moment; a restart needs it gone
            return
        time.sleep(0.5)
    raise RuntimeError(f"The {name} emulator didn't shut down in {SHUTDOWN_TIMEOUT_SECONDS} seconds.")
