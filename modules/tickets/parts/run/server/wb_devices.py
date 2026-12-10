"""Every device a folder's Flutter app can be run on: only the platforms it has a folder for (android/, ios/, macos/,
web/, windows/, linux/), and on those what this Mac has. Android's phones and emulators come from the SDK
(wb_android), iOS simulators from Xcode's simctl (every one available, booted on Run), and the rest (this Mac, a browser, an iPhone plugged in) from `flutter devices`. A device's id says how to reach it:
`avd:<name>` and `serial:<serial>` (Android), `sim:<udid>` (an iOS simulator), `flutter:<id>` (anything else)."""

import json
import os
import re
import shlex
import subprocess
import time

import wb_android

PLATFORMS = ('android', 'ios', 'macos', 'web', 'windows', 'linux')
SIM_BOOT_TIMEOUT_SECONDS = 180
# `flutter devices`' targetPlatform -> the platform folder it builds from, the kind of device and its form.
FLUTTER_KINDS = {'ios': ('ios', 'iPhone', 'phone'), 'darwin': ('macos', 'Mac', 'desktop'),
                 'web-javascript': ('web', 'browser', 'browser'),
                 'windows-x64': ('windows', 'Windows', 'desktop'), 'windows-arm64': ('windows', 'Windows', 'desktop'),
                 'linux-x64': ('linux', 'Linux', 'desktop'), 'linux-arm64': ('linux', 'Linux', 'desktop')}
ORDER = ['phone', 'iPhone', 'emulator', 'simulator', 'Mac', 'Windows', 'Linux', 'browser']


def platforms(folder):
    return [name for name in PLATFORMS if os.path.isdir(os.path.join(folder, name))]


def devices(folder):
    """[{id, name, kind, platform, form, detail, running}]: phones first, then emulators and simulators, then this
    Mac and the browser."""
    have = platforms(folder)
    found = [dict(d, platform='android') for d in wb_android.devices() if 'android' in have] if wb_android.adb() else []
    if 'ios' in have:
        found += simulators()
    others = flutter_devices(have)
    return sorted(found + others, key=lambda d: ORDER.index(d['kind']))


def _out(command, timeout=30):
    try:
        return subprocess.run(command, capture_output=True, text=True, timeout=timeout, stdin=subprocess.DEVNULL).stdout
    except (OSError, subprocess.TimeoutExpired):
        return ''


def flutter_devices(have):
    """What `flutter devices` sees besides Android phones and iOS simulators, for the platforms the app has."""
    shell = os.environ.get('SHELL') or '/bin/zsh'
    out = _out([shell, '-l', '-i', '-c', 'flutter devices --machine'])
    start = out.find('[')
    try:
        listed = json.loads(out[start:]) if start >= 0 else []
    except ValueError:
        return []
    found = []
    for device in listed:
        platform, kind, form = FLUTTER_KINDS.get(device.get('targetPlatform'), (None, None, None))
        if not platform or platform not in have or not device.get('isSupported') or device.get('emulator'):
            continue
        found.append({'id': f"flutter:{device['id']}", 'name': device['name'], 'kind': kind, 'platform': platform,
                      'form': form, 'detail': short_sdk(device.get('sdk') or ''), 'running': True})
    return found


def short_sdk(sdk):
    """`flutter devices`' sdk, short: "macOS 27.0.1 26A434 darwin-arm64" -> "macOS 27.0.1"."""
    return ' '.join(sdk.split()[:2])


def simulators():
    """Every available iOS simulator, newest iOS first, each with its iOS version as its detail and `newest` on the
    newest iOS's (the picker offers those first)."""
    try:
        listed = json.loads(_out(['xcrun', 'simctl', 'list', 'devices', 'available', '-j']) or '{}').get('devices', {})
    except ValueError:
        return []
    ios = {runtime: sims for runtime, sims in listed.items() if '.SimRuntime.iOS-' in runtime}
    newest = max(ios, key=runtime_version) if ios else None
    found = []
    for runtime, sims in sorted(ios.items(), key=lambda item: runtime_version(item[0]), reverse=True):
        version = '.'.join(map(str, runtime_version(runtime)))
        for sim in sims:
            found.append({'id': f"sim:{sim['udid']}", 'name': sim['name'], 'kind': 'simulator', 'platform': 'ios',
                          'form': 'tablet' if sim['name'].startswith('iPad') else 'phone', 'detail': f'iOS {version}',
                          'newest': runtime == newest, 'running': sim.get('state') == 'Booted'})
    return found


def runtime_version(runtime):
    return tuple(int(n) for n in re.findall(r'\d+', runtime.rsplit('iOS-', 1)[-1]))


# What can be done to an emulator or simulator from the picker.
CHORES = ('start', 'stop', 'restart', 'wipe')


def manage(device_id, chore):
    """Starts, shuts down, restarts (cold) or wipes an emulator or simulator. Starting and restarting return once it's
    booting; wiping an emulator starts it wiped (the emulator wipes as it starts), a simulator is erased and left off."""
    kind, _, name = device_id.partition(':')
    if chore not in CHORES:
        raise ValueError(f'Unknown device chore: {chore}.')
    if kind == 'avd':
        if not wb_android.emulator():
            raise RuntimeError(f'No Android SDK found at {wb_android.sdk()}.')
        if chore != 'start':
            wb_android.stop_avd(name)
        flags = {'start': [], 'stop': None, 'restart': ['-no-snapshot-load'], 'wipe': ['-wipe-data']}[chore]
        if flags is not None:
            wb_android.start_avd(name, *flags)
    elif kind == 'sim':
        manage_simulator(name, chore)
    else:
        raise LookupError('Only emulators and simulators can be started, shut down or wiped from here.')


def manage_simulator(udid, chore):
    if chore != 'start':
        simctl('shutdown', udid)
    if chore == 'wipe':
        simctl('erase', udid)
    if chore in ('start', 'restart'):
        simctl('boot', udid)
        subprocess.run(['open', '-a', 'Simulator'], capture_output=True, stdin=subprocess.DEVNULL)


def simctl(*args):
    result = subprocess.run(['xcrun', 'simctl', *args], capture_output=True, text=True, stdin=subprocess.DEVNULL, timeout=120)
    error = result.stderr.strip()
    # Shutting down one that's off, or booting one that's up, isn't a failure ("…in current state: Shutdown").
    if result.returncode != 0 and 'current state' not in error:
        raise RuntimeError(f"xcrun simctl {args[0]} failed: {error or result.returncode}")


def target_for(device_id, log, cancelled):
    """What `flutter run -d` takes for the device: booting an emulator or simulator first when it isn't up."""
    kind, _, name = device_id.partition(':')
    if kind in ('avd', 'serial'):
        if not wb_android.adb():
            raise RuntimeError(f'No Android SDK found at {wb_android.sdk()}. Set ANDROID_HOME, or install it with Android Studio.')
        return wb_android.serial_for(device_id, log, cancelled)
    if kind == 'sim':
        return boot_simulator(name, log, cancelled)
    if kind == 'flutter' and name:
        return name
    raise LookupError(f'No device called {device_id}.')


def boot_simulator(udid, log, cancelled):
    """Boots the simulator (and shows Simulator) unless it's up, waiting until it has finished booting."""
    log(f'Starting the simulator {udid}…\n')
    subprocess.run(['open', '-a', 'Simulator'], capture_output=True, stdin=subprocess.DEVNULL)
    proc = subprocess.Popen(['xcrun', 'simctl', 'bootstatus', udid, '-b'], stdin=subprocess.DEVNULL,
                            stdout=subprocess.DEVNULL, stderr=subprocess.PIPE, text=True)
    deadline = time.time() + SIM_BOOT_TIMEOUT_SECONDS
    while proc.poll() is None:
        if cancelled() or time.time() > deadline:
            proc.kill()
            if cancelled():
                raise InterruptedError()
            raise RuntimeError(f"The simulator didn't finish booting in {SIM_BOOT_TIMEOUT_SECONDS // 60} minutes.")
        time.sleep(1)
    if proc.returncode != 0:
        raise RuntimeError(f"The simulator didn't boot: {proc.stderr.read().strip() or shlex.quote(udid)}")
    log('The simulator is up.\n')
    return udid
