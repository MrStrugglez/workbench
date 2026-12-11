"""What may be done to a device, and when (docs/ticket-revamp/specs/devices.md, rules 16 to 22 and the menu)."""

# Chores and the devices they're for.
FOR = {
    'start': lambda d: d['kind'] in ('emulator', 'simulator') and d['state'] == 'off',
    'stop': lambda d: d['kind'] in ('emulator', 'simulator') and d['state'] in ('on', 'starting'),
    'cold': lambda d: d['kind'] == 'emulator',
    'restart': lambda d: d['kind'] == 'simulator' and d['state'] == 'on',
    'wipe': lambda d: d['kind'] in ('emulator', 'simulator'),
    'delete': lambda d: d['kind'] in ('emulator', 'simulator'),
    'wifi': lambda d: d['kind'] == 'phone' and d['connection'] == 'USB' and d['state'] == 'on',
    'unwifi': lambda d: d['kind'] == 'phone' and d['connection'] == 'Wi-Fi',
    'reconnect': lambda d: d['kind'] == 'phone' and d['state'] == 'asks',
}
# Before these, the app on the device is stopped; if that fails, nothing is done (rule 17).
RELEASE_FIRST = ('stop', 'cold', 'restart', 'wipe', 'delete')
DOING = {'start': 'starting', 'stop': 'shutting down', 'cold': 'cold booting', 'restart': 'restarting', 'wipe': 'being wiped', 'delete': 'being deleted',
         'wifi': 'going on Wi-Fi', 'unwifi': 'leaving Wi-Fi', 'reconnect': 'being asked again'}


def refusal(device, chore, doing=None):
    """Why the chore can't be done to the device now, in words; None when it can. doing: the chore going on there already."""
    if not device:
        return "It's no longer on this Mac."
    if chore not in FOR:
        return f'There is no "{chore}" for a device.'
    if doing:
        return f"{device['name']} is {DOING.get(doing, 'busy')}."
    if chore in ('wifi', 'unwifi') and device.get('user'):
        return 'Stop the app first'
    if not FOR[chore](device):
        return f"That can't be done to {device['name']} now."
    return None


def name_taken(name, avd_names):
    """An Android name that's taken is refused under the field (rule 22); simulators may share a name."""
    return f'{name} is taken. Choose another name.' if name in avd_names else None


def fits(model, version_id):
    """Whether a simulator model can run that iOS version (its runtime id)."""
    return version_id in (model.get('versions') or [])
