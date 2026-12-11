"""What's chosen when the Run screen opens (docs/ticket-revamp/specs/run.md, rules 10, 11 and 45), and who has a device or port."""

MOBILE = ('phone', 'emulator', 'simulator', 'iPhone')
LIVE = ('starting', 'running')


def is_live(run):
    return bool(run) and run.get('state') in LIVE


def config_choice(configs, ticket_last=None, project_last=None):
    """The one this ticket ran last, else the project's last, else the first; one that's gone or off is skipped."""
    names = [each['name'] for each in configs if not each.get('off')]
    for name in (ticket_last, project_last):
        if name in names:
            return name
    return names[0] if names else (configs[0]['name'] if configs else None)


def holder(runs, place):
    """The live run on a device or port, if any."""
    return next((run for run in runs if is_live(run) and run.get('place') == place), None)


def device_choice(devices, platforms, ticket, runs, ticket_device=None, project_device=None, free_only=False):
    """The first device that exists and the app builds for (rule 11). free_only: Claude's choice, among devices nobody else uses (rule 45)."""
    builds = [device for device in devices if device['platform'] in platforms]
    by_id = {device['id']: device for device in builds}

    def free(device):
        run = holder(runs, device['id'])
        return not run or run.get('ticket') == ticket

    def usable(device):
        return device and device['state'] not in ('away',) and (free(device) or not free_only)

    own = next((run for run in runs if run.get('ticket') == ticket and run.get('kind', 'app') == 'app' and run.get('device')), None)
    for wanted in ((own or {}).get('device'), ticket_device):
        if wanted in by_id and (not free_only or free(by_id[wanted])):
            return wanted
    if project_device in by_id and free(by_id[project_device]):
        return project_device
    usual = [device for device in builds if device.get('usual') and device['kind'] in MOBILE + ('Mac',)]
    for state in ('on', 'off'):
        hit = next((device for device in usual if device['state'] == state and free(device)), None)
        if hit:
            return hit['id']
    hit = next((device for device in builds if device['kind'] in MOBILE and device['state'] == 'on' and free(device)), None)
    if hit:
        return hit['id']
    mac = by_id.get('flutter:macos')
    if mac and usable(mac):
        return mac['id']
    hit = next((device for device in builds if usable(device)), None)
    return hit['id'] if hit else None
