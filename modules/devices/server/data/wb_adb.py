"""Android through the SDK's own tools: adb (phones, running emulators, screenshots, Wi-Fi), the emulator (AVDs, starting one) and
avdmanager (models, making and deleting AVDs). The SDK is where ANDROID_HOME says, else Android Studio's."""

import glob
import os
import subprocess
import time

QUICK_SECONDS = 10
SHUTDOWN_SECONDS = 20
CREATE_SECONDS = 120


def sdk():
    # Tests: only the stand-in SDK, never yours.
    if os.environ.get('WORKBENCH_OFFLINE'):
        return os.environ.get('WORKBENCH_OFFLINE_ANDROID_HOME') or os.path.join(os.path.expanduser('~'), 'no-android-sdk')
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


def avdmanager():
    return tool('cmdline-tools', 'latest', 'bin', 'avdmanager') or next(iter(sorted(glob.glob(os.path.join(sdk(), 'cmdline-tools', '*', 'bin', 'avdmanager')))), None)


def run(command, timeout=QUICK_SECONDS, given=None):
    """(exit code, output, errors); a tool that hangs counts as failed."""
    try:
        done = subprocess.run(command, capture_output=True, text=True, timeout=timeout, input=given, stdin=None if given is not None else subprocess.DEVNULL)
    except subprocess.TimeoutExpired:
        return 124, '', f'{os.path.basename(command[0])} took over {timeout} seconds'
    except OSError as error:
        return 127, '', str(error)
    return done.returncode, done.stdout, done.stderr.strip()


def out(command, timeout=QUICK_SECONDS):
    return run(command, timeout)[1]


def listed():
    """`adb devices -l` as it printed it; RuntimeError without an SDK."""
    if not adb():
        raise RuntimeError(f'Android: no SDK found at {sdk().replace(os.path.expanduser("~"), "~", 1)}')
    code, text, error = run([adb(), 'devices', '-l'])
    if code:
        raise RuntimeError(error or f'adb devices failed (exit {code})')
    return text


def props(serial):
    """What a phone says of itself: { model, release, serialno }; {} when it can't be asked."""
    found = {}
    for line in out([adb(), '-s', serial, 'shell', 'getprop']).splitlines():
        key, _, value = line.partition(']: [')
        found[key.lstrip('[')] = value.rstrip(']')
    names = {'model': 'ro.product.model', 'release': 'ro.build.version.release', 'serialno': 'ro.serialno', 'booted': 'sys.boot_completed'}
    return {own: found[theirs] for own, theirs in names.items() if found.get(theirs)}


def emulator_name(serial):
    lines = [line.strip() for line in out([adb(), '-s', serial, 'emu', 'avd', 'name']).splitlines()]
    return next((line for line in lines if line and line != 'OK'), None)


def avds():
    """The AVDs made; RuntimeError when the emulator can't say (missing, slow, failing), so the look fails rather than finding none and dropping
    your usual emulators."""
    if not emulator():
        raise RuntimeError(f'Android: no emulator in the SDK at {sdk().replace(os.path.expanduser("~"), "~", 1)}')
    code, text, error = run([emulator(), '-list-avds'])
    if code:
        raise RuntimeError(f"The emulator couldn't list its AVDs: {error or f'exit {code}'}")
    return [line.strip() for line in text.splitlines() if line.strip() and not line.startswith('INFO')]


def read_ini(path):
    """key=value lines; {} for a file that isn't there."""
    found = {}
    if not os.path.isfile(path):
        return found
    with open(path, encoding='utf-8', errors='replace') as file:
        for line in file:
            key, sep, value = line.partition('=')
            if sep:
                found[key.strip()] = value.strip()
    return found


def avd_folder(name):
    """Its folder is the one ~/.android/avd/<name>.ini points at (not always <name>.avd)."""
    pointer = read_ini(os.path.expanduser(f'~/.android/avd/{name}.ini'))
    return pointer.get('path') or os.path.expanduser(f'~/.android/avd/{name}.avd')


def avd_config(name):
    return read_ini(os.path.join(avd_folder(name), 'config.ini'))


def start_avd(name, *flags):
    """Starts the emulator and returns at once; it boots on its own. -no-snapshot-load: a cold boot; -wipe-data: as new."""
    subprocess.Popen([emulator(), '-avd', name, *flags], stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
                     start_new_session=True)


def kill(serial, seen):
    """Shuts a running emulator down and waits until adb no longer sees it. seen() answers the serials adb sees."""
    out([adb(), '-s', serial, 'emu', 'kill'])
    deadline = time.time() + SHUTDOWN_SECONDS
    while time.time() < deadline:
        if serial not in seen():
            time.sleep(1)  # the emulator's process outlives adb's sight of it by a moment; starting it again needs it gone
            return True
        time.sleep(0.5)
    return False


def booted(serial):
    return out([adb(), '-s', serial, 'shell', 'getprop', 'sys.boot_completed']).strip() == '1'


def screenshot(serial):
    try:
        done = subprocess.run([adb(), '-s', serial, 'exec-out', 'screencap', '-p'], capture_output=True, timeout=30, stdin=subprocess.DEVNULL)
    except (OSError, subprocess.TimeoutExpired) as error:
        raise RuntimeError(str(error)) from error
    if done.returncode or not done.stdout.startswith(b'\x89PNG'):
        raise RuntimeError(done.stderr.decode('utf-8', 'replace').strip() or 'adb gave no picture')
    return done.stdout


def wifi_address(serial):
    """The phone's address on its Wi-Fi network, or None."""
    for line in out([adb(), '-s', serial, 'shell', 'ip', 'route']).splitlines():
        if 'wlan' in line and ' src ' in line:
            return line.split(' src ')[1].split()[0]
    return None


def go_wifi(serial, address):
    code, _, error = run([adb(), '-s', serial, 'tcpip', '5555'])
    if code:
        return False
    time.sleep(1)
    code, text, _ = run([adb(), 'connect', f'{address}:5555'], timeout=20)
    return code == 0 and 'connected' in text and 'cannot' not in text and 'failed' not in text


def leave_wifi(serial):
    return run([adb(), 'disconnect', serial])[0] == 0


def reconnect(serial):
    return run([adb(), '-s', serial, 'reconnect'])[0] == 0


def image_paths():
    return glob.glob(os.path.join(sdk(), 'system-images', 'android-*', '*', 'arm64-v8a'))


def models():
    """`avdmanager list device` as printed; RuntimeError when it's missing or finds no Java."""
    tool_path = avdmanager()
    if not tool_path:
        raise RuntimeError("Making emulators needs Android Studio's command-line tools")
    code, text, error = run([tool_path, 'list', 'device'], timeout=60)
    if code or 'id:' not in text:
        raise RuntimeError("Making emulators needs Android Studio's command-line tools" + (f": {error.splitlines()[0]}" if error else ''))
    return text


def create(name, package, model, shown):
    """Makes the AVD, answering no to a custom profile, and gives it the typed name to show."""
    code, text, error = run([avdmanager(), 'create', 'avd', '-n', name, '-k', package, '-d', model], timeout=CREATE_SECONDS, given='no\n')
    if code:
        raise RuntimeError((error or text).strip().splitlines()[-1] if (error or text).strip() else f'avdmanager failed (exit {code})')
    path = os.path.join(avd_folder(name), 'config.ini')
    with open(path, 'a', encoding='utf-8') as file:
        file.write(f'\navd.ini.displayname={shown}\n')


def delete(name):
    code, text, error = run([avdmanager(), 'delete', 'avd', '-n', name], timeout=60)
    if code:
        raise RuntimeError((error or text).strip() or f'avdmanager failed (exit {code})')
