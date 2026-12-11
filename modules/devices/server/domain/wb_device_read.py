"""The tools' own output read into devices (docs/ticket-revamp/specs/devices.md, rules 1 to 5): adb's list and a phone's properties, an
emulator's config.ini, simctl's and devicectl's JSON, avdmanager's models and the SDK's system images. Plain text in, plain values out.

A device: { id, name, kind, platform, form, version, connection, state } with state on | off | asks | away | starting, and what reaches it:
serial (adb), avd, udid."""

import re

# Android's API level as its version (36 is Android 16).
ANDROID = {36: '16', 35: '15', 34: '14', 33: '13', 32: '12L', 31: '12', 30: '11', 29: '10', 28: '9', 27: '8.1', 26: '8.0'}
WIFI_SERIAL = re.compile(r'^\d{1,3}(\.\d{1,3}){3}:\d+$|\._adb-tls-connect\._tcp')
NOT_A_PHONE = re.compile(r'wear|tv|automotive|desktop|xr|resizable|freeform|rollable|slider|foldable|in ', re.I)


def android_version(api):
    try:
        number = int(api)
    except (TypeError, ValueError):
        return None
    return f'Android {ANDROID[number]}' if number in ANDROID else f'API {number}'


def adb_devices(text):
    """`adb devices -l` → [{ serial, status, wifi, model, emulator }]. status is adb's: device, unauthorized, offline, …"""
    found = []
    lines = text.splitlines()
    # adb may say it's starting its daemon first: only what follows its header is a device.
    header = next((n for n, line in enumerate(lines) if line.startswith('List of devices attached')), None)
    for line in lines[header + 1:] if header is not None else []:
        parts = line.split()
        if len(parts) < 2 or line.startswith('*'):
            continue
        serial, status = parts[0], parts[1]
        model = next((part[6:] for part in parts if part.startswith('model:')), '')
        found.append({'serial': serial, 'status': status, 'wifi': bool(WIFI_SERIAL.search(serial)), 'model': model.replace('_', ' '),
                      'emulator': serial.startswith('emulator-')})
    return found


def phone_state(status):
    """adb's word → the device's state: unauthorized asks, offline is away."""
    return {'device': 'on', 'unauthorized': 'asks'}.get(status, 'away')


def phones(listed, props):
    """Android phones, one per phone however it's connected (rule 2): `listed` from adb_devices, `props` serial → { model, release, serialno }
    (what getprop said; nothing for a phone that asks). Seen over USB and Wi-Fi at once: one row, USB is used."""
    seen = {}
    for each in listed:
        if each['emulator']:
            continue
        own = props.get(each['serial']) or {}
        serialno = own.get('serialno') or each['serial']
        seen.setdefault(f'serial:{serialno}', []).append({
            'id': f'serial:{serialno}', 'name': own.get('model') or each['model'] or each['serial'], 'kind': 'phone', 'platform': 'android',
            'form': 'phone', 'version': f"Android {own['release']}" if own.get('release') else None, 'connection': 'Wi-Fi' if each['wifi'] else 'USB',
            'state': phone_state(each['status']), 'serial': each['serial']})
    return [sorted(ways, key=lambda way: (way['state'] != 'on', way['connection'] != 'USB'))[0] for ways in seen.values()]


def avd(name, config, running=None):
    """An emulator from its config.ini (a dict). running: { serial, booted } when adb sees it."""
    api = next((part[len('android-'):] for part in config.get('image.sysdir.1', '').split('/') if part.startswith('android-')), None)
    width, height = config.get('hw.lcd.width') or '', config.get('hw.lcd.height') or ''
    short_side = min(int(width), int(height)) if width.isdigit() and height.isdigit() else 0
    tablet = 'tablet' in config.get('hw.device.name', '').lower() or short_side >= 1600
    state = 'off' if not running else 'on' if running.get('booted') else 'starting'
    return {'id': f'avd:{name}', 'name': config.get('avd.ini.displayname') or name.replace('_', ' '), 'kind': 'emulator', 'platform': 'android',
            'form': 'tablet' if tablet else 'phone', 'version': android_version(api), 'connection': None, 'state': state, 'avd': name,
            'serial': (running or {}).get('serial')}


def runtime_version(identifier):
    """com.apple.CoreSimulator.SimRuntime.iOS-27-0 → (27, 0)."""
    return tuple(int(n) for n in re.findall(r'\d+', identifier.rsplit('iOS-', 1)[-1]))


SIM_STATES = {'Booted': 'on', 'Booting': 'starting', 'Shutdown': 'off', 'Shutting Down': 'off'}


def simulators(listed):
    """`simctl list devices available -j`'s devices → iOS simulators, newest iOS first."""
    found = []
    ios = {runtime: sims for runtime, sims in (listed or {}).items() if '.SimRuntime.iOS-' in runtime}
    for runtime, sims in sorted(ios.items(), key=lambda item: runtime_version(item[0]), reverse=True):
        version = '.'.join(map(str, runtime_version(runtime)))
        for sim in sims:
            found.append({'id': f"sim:{sim['udid']}", 'name': sim['name'], 'kind': 'simulator', 'platform': 'ios',
                          'form': 'tablet' if sim['name'].startswith('iPad') else 'phone', 'version': f'iOS {version}', 'connection': None,
                          'state': SIM_STATES.get(sim.get('state'), 'off'), 'udid': sim['udid'], 'runtime': runtime})
    return found


def iphones(listed):
    """devicectl's devices → real iPhones and iPads (its simulators are left to simctl). Connected: it has a way in (transportType). Not paired:
    it asks. Known but not connected: away."""
    found = []
    for device in listed or []:
        hardware, props, link = device.get('hardwareProperties') or {}, device.get('deviceProperties') or {}, device.get('connectionProperties') or {}
        if hardware.get('reality') != 'physical' or hardware.get('platform') != 'iOS' or not hardware.get('udid'):
            continue
        connected = bool(link.get('transportType'))
        state = 'away' if not connected else 'on' if link.get('pairingState') == 'paired' else 'asks'
        found.append({'id': f"flutter:{hardware['udid']}", 'name': props.get('name') or hardware.get('marketingName') or 'iPhone',
                      'kind': 'iPhone', 'platform': 'ios', 'form': 'tablet' if hardware.get('deviceType') == 'iPad' else 'phone',
                      'version': f"iOS {props['osVersionNumber']}" if props.get('osVersionNumber') else None,
                      'connection': {'wired': 'USB', 'localNetwork': 'Wi-Fi'}.get(link.get('transportType')), 'state': state, 'udid': hardware['udid']})
    return found


def mac(version):
    return {'id': 'flutter:macos', 'name': 'This Mac', 'kind': 'Mac', 'platform': 'macos', 'form': 'desktop', 'version': f'macOS {version}' if version else 'macOS',
            'connection': None, 'state': 'on'}


def browsers(listed):
    """`flutter devices --machine` → the browsers it offers."""
    return [{'id': f"flutter:{each['id']}", 'name': each.get('name') or each['id'], 'kind': 'browser', 'platform': 'web', 'form': 'browser',
             'version': ' '.join((each.get('sdk') or '').split()[:2]) or None, 'connection': None, 'state': 'on'}
            for each in listed or [] if each.get('targetPlatform') == 'web-javascript' and each.get('isSupported', True)]


def avd_models(text):
    """`avdmanager list device` → phones and tablets [{ id, name, form }], newest first. No watches, TVs, cars or desktops."""
    found = []
    for block in text.split('---------'):
        ident = re.search(r'id: \d+ or "([^"]+)"', block)
        name = re.search(r'Name: (.+)', block)
        tag = re.search(r'Tag : (.+)', block)
        oem = re.search(r'OEM : (.+)', block)
        if not ident or not name or (tag and NOT_A_PHONE.search(tag.group(1))) or NOT_A_PHONE.search(ident.group(1)):
            continue
        if (oem and oem.group(1).strip() != 'Google') or ident.group(1).startswith(('Nexus', 'Galaxy')):
            continue
        form = 'tablet' if re.search(r'tablet|pixel_c$', ident.group(1)) else 'phone'
        found.append({'id': ident.group(1), 'name': name.group(1).strip(), 'form': form})
    number = lambda model: int((re.search(r'(\d+)', model['name']) or [0, 0])[1])
    return sorted(found, key=lambda model: (model['form'] != 'phone', -number(model), model['name']))


def system_images(paths):
    """System image folders (system-images/android-36/google_apis_playstore/arm64-v8a) → one per version, newest first: [{ id (the
    package path), version, api }]. Two of one version: the one with Google Play and without 16 KB pages."""
    best = {}
    for path in paths:
        parts = path.strip('/').split('/')[-4:]
        if len(parts) < 4 or parts[0] != 'system-images' or parts[3] != 'arm64-v8a' or not parts[1].startswith('android-'):
            continue
        api, tag = parts[1][len('android-'):], parts[2]
        score = ('playstore' in tag) * 2 + ('16k' not in tag)
        if api.isdigit() and (api not in best or score > best[api][0]):
            best[api] = (score, {'id': ';'.join(parts), 'version': android_version(api), 'api': int(api)})
    return [each for _, each in sorted(best.values(), key=lambda pair: -pair[1]['api'])]


def sim_models(runtimes):
    """`simctl list runtimes -j`'s available iOS runtimes → (models [{ id, name, form, versions: [runtime ids] }], versions [{ id, version }]),
    newest version first. A model is offered only with the versions that can run it."""
    ios = sorted((r for r in runtimes or [] if r.get('isAvailable') and r.get('platform', 'iOS') == 'iOS' and '.SimRuntime.iOS-' in r.get('identifier', '')),
                 key=lambda r: runtime_version(r['identifier']), reverse=True)
    models = {}
    for runtime in ios:
        for kind in runtime.get('supportedDeviceTypes') or []:
            if kind.get('productFamily') not in ('iPhone', 'iPad'):
                continue
            model = models.setdefault(kind['identifier'], {'id': kind['identifier'], 'name': kind['name'],
                                                           'form': 'tablet' if kind['productFamily'] == 'iPad' else 'phone', 'versions': []})
            model['versions'].append(runtime['identifier'])
    versions = [{'id': r['identifier'], 'version': f"iOS {'.'.join(map(str, runtime_version(r['identifier'])))}"} for r in ios]
    newest = lambda model: (model['form'] != 'phone', -max(runtime_version(v) for v in model['versions'])[0], model['name'])
    return sorted(models.values(), key=newest), versions


def avd_name(name):
    """The AVD name for a typed name: anything but a letter, digit, . _ or - becomes _ (rule 21)."""
    return re.sub(r'[^A-Za-z0-9._-]', '_', name.strip())
