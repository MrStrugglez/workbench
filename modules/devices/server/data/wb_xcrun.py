"""iOS through Xcode's tools: simctl (simulators, their runtimes and models, booting, erasing, making and deleting them, screenshots) and
devicectl (iPhones and iPads that are real), and This Mac's own version."""

import json
import os
import platform
import shlex
import subprocess
import tempfile
import time

QUICK_SECONDS = 30
BOOT_SECONDS = 180


def program():
    """xcrun; in tests only the stand-in WORKBENCH_OFFLINE_XCRUN names, so no test ever lists, boots or changes a real simulator."""
    if os.environ.get('WORKBENCH_OFFLINE'):
        if not os.environ.get('WORKBENCH_OFFLINE_XCRUN'):
            raise RuntimeError('iOS: not looked at in tests')
        return os.environ['WORKBENCH_OFFLINE_XCRUN']
    return 'xcrun'


def xcrun(*args, timeout=QUICK_SECONDS):
    """xcrun's output; RuntimeError in xcrun's own words when it fails (no Xcode, a licence not accepted)."""
    try:
        done = subprocess.run([program(), *args], capture_output=True, text=True, timeout=timeout, stdin=subprocess.DEVNULL)
    except subprocess.TimeoutExpired as error:
        raise RuntimeError(f'xcrun {args[0]} took over {timeout} seconds') from error
    except OSError as error:
        raise RuntimeError(f'iOS: {error}') from error
    if done.returncode:
        words = (done.stderr or done.stdout).strip().splitlines()
        raise RuntimeError(f"xcrun {' '.join(args[:2])}: {words[-1] if words else f'exit {done.returncode}'}")
    return done.stdout


def simulators():
    """simctl's available devices by runtime."""
    return json.loads(xcrun('simctl', 'list', 'devices', 'available', '-j') or '{}').get('devices', {})


def runtimes():
    return json.loads(xcrun('simctl', 'list', 'runtimes', '-j') or '{}').get('runtimes', [])


def real_devices():
    """devicectl's devices (it writes its JSON to a file)."""
    with tempfile.TemporaryDirectory() as folder:
        path = os.path.join(folder, 'devices.json')
        xcrun('devicectl', 'list', 'devices', '--quiet', '--json-output', path)
        with open(path, encoding='utf-8') as file:
            return (json.load(file).get('result') or {}).get('devices') or []


def show_simulator():
    subprocess.run(['open', '-a', 'Simulator'], capture_output=True, stdin=subprocess.DEVNULL)


def simctl(*args, timeout=120):
    """A simctl change. Shutting down one that's off, or booting one that's up, isn't a failure."""
    try:
        xcrun('simctl', *args, timeout=timeout)
    except RuntimeError as error:
        if 'current state' not in str(error):
            raise


def boot(udid):
    simctl('boot', udid)
    show_simulator()


def wait_booted(udid, cancelled, seconds=BOOT_SECONDS):
    """Waits until the simulator has finished booting; False when it didn't in time."""
    proc = subprocess.Popen([program(), 'simctl', 'bootstatus', udid, '-b'], stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.PIPE,
                            text=True)
    deadline = time.time() + seconds
    while proc.poll() is None:
        if cancelled() or time.time() > deadline:
            proc.kill()
            proc.wait()
            if cancelled():
                raise InterruptedError()
            return False
        time.sleep(1)
    if proc.returncode:
        raise RuntimeError(f"The simulator didn't boot: {proc.stderr.read().strip()}")
    return True


def shutdown(udid):
    simctl('shutdown', udid)


def erase(udid):
    simctl('erase', udid)


def delete(udid):
    simctl('delete', udid)


def create(name, model, runtime):
    return xcrun('simctl', 'create', name, model, runtime, timeout=120).strip()


def screenshot(udid):
    with tempfile.TemporaryDirectory() as folder:
        path = os.path.join(folder, 'shot.png')
        xcrun('simctl', 'io', udid, 'screenshot', '--type=png', path, timeout=60)
        with open(path, 'rb') as file:
            return file.read()


def mac_version():
    """This Mac's macOS, as "27.0"."""
    return '.'.join(platform.mac_ver()[0].split('.')[:2])


def flutter_devices():
    """`flutter devices --machine`, through your login shell (it's slow: seconds)."""
    shell = os.environ.get('SHELL') or '/bin/zsh'
    line = 'flutter devices --machine'
    if os.environ.get('WORKBENCH_OFFLINE'):
        line = f"export PATH={shlex.quote(os.environ.get('PATH', ''))}; {line}"
    try:
        text = subprocess.run([shell, '-l', '-i', '-c', line], capture_output=True, text=True, timeout=60,
                              stdin=subprocess.DEVNULL).stdout
    except (OSError, subprocess.TimeoutExpired) as error:
        raise RuntimeError(f"Couldn't ask flutter for browsers: {error}") from error
    start = text.find('[')
    try:
        return json.loads(text[start:]) if start >= 0 else []
    except ValueError as error:
        raise RuntimeError("Couldn't read flutter's list of devices") from error
