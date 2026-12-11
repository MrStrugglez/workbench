"""The list of devices as both places show it (docs/ticket-revamp/specs/devices.md): what each kind of looking found, your usual devices laid
over it (rules 7 to 10), who has an app on each and what's being done to it, and the word at the right of its row."""

CHORE_WORDS = {'start': 'Starting', 'stop': 'Shutting down', 'cold': 'Cold booting', 'restart': 'Restarting', 'wipe': 'Wiping', 'delete': 'Deleting',
               'wifi': 'Going on Wi-Fi', 'unwifi': 'Leaving Wi-Fi', 'reconnect': 'Asking again'}
# Which kind of looking finds which device, by its id.
KIND_OF = {'avd': 'android', 'serial': 'android', 'sim': 'simulators'}
VIRTUAL = ('emulator', 'simulator')
SNAPSHOT = ('id', 'name', 'kind', 'platform', 'form', 'version')


def looked_by(device_id, kind=None):
    prefix = device_id.partition(':')[0]
    if prefix == 'flutter':
        return 'mac' if device_id == 'flutter:macos' else 'browser' if kind == 'browser' else 'iphones'
    return KIND_OF.get(prefix)


def can_shoot(device):
    """A screenshot: Android phones and emulators, and simulators, while on (rule 24)."""
    return device['state'] == 'on' and (device['platform'] == 'android' or device['kind'] == 'simulator')


def word(device):
    """(word, tone, spinning) at the right of a row, the first that's true. The picker puts "This ticket" over the rest but a chore."""
    if device.get('chore'):
        return CHORE_WORDS.get(device['chore'], device['chore']), None, True
    if device['state'] == 'starting':
        return 'Starting', None, True
    if device['state'] == 'asks':
        return ('Tap Allow on it' if device['platform'] == 'android' else 'Tap Trust on it'), 'warn', False
    if device.get('user'):
        return f"Running {device['user']['label']}", None, False
    return {'on': ('Ready', 'ok', False), 'looking': ('Looking', None, True), 'off': ('Off', None, False),
            'away': ('Not connected', None, False)}.get(device['state'], (device['state'], None, False))


def snapshot(device):
    return {key: device.get(key) for key in SNAPSHOT}


def listed(found, answered, usual, users=None, chores=None, platforms=None):
    """found: [device] from every kind of looking that answered; answered: the kinds that did, this time, without failing. usual: your usual
    devices' snapshots, in the order they joined. → (devices, gone): every device once, usual ones first in their order, each with usual,
    word, tone, spin, user, chore, shot; and the usual emulators and simulators to drop, as a search that worked no longer finds them."""
    users, chores = users or {}, chores or {}
    by_id = {device['id']: device for device in found}
    rows, gone = [], []
    for each in usual:
        device = by_id.pop(each['id'], None)
        if device:
            rows.append({**device, 'usual': True})
            continue
        kind = looked_by(each['id'], each.get('kind'))
        if kind not in answered:
            rows.append({**each, 'connection': None, 'state': 'looking', 'usual': True})
        elif each.get('kind') in VIRTUAL:
            gone.append(each['id'])
        else:
            rows.append({**each, 'connection': None, 'state': 'away', 'usual': True})
    rows += [{**device, 'usual': False} for device in found if device['id'] in by_id]
    if platforms:
        rows = [row for row in rows if row['platform'] in platforms]
    for row in rows:
        row['user'] = users.get(row['id'])
        row['chore'] = chores.get(row['id'])
        row['word'], row['tone'], row['spin'] = word(row)
        row['shot'] = can_shoot(row)
    return rows, gone


def joined(usual, device):
    """The usual devices with this one added at the end, once (rule 9)."""
    if any(each['id'] == device['id'] for each in usual):
        return usual
    return [*usual, snapshot(device)]


def carried(usual, pins):
    """The old page's starred devices carried into the usual ones, once, so nobody's stars are lost. Their old `detail` was the version."""
    out = list(usual)
    for pin in pins or []:
        if isinstance(pin, dict) and pin.get('id') and pin.get('name') and not any(each['id'] == pin['id'] for each in out):
            out.append({'id': pin['id'], 'name': pin['name'], 'kind': pin.get('kind'), 'platform': pin.get('platform'), 'form': pin.get('form'),
                        'version': pin.get('version') or pin.get('detail')})
    return out
