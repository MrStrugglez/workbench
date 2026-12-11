"""One app per device and per ticket, and the Run button that says so (docs/ticket-revamp/specs/run.md, rules 12 to 16 and the table "The Run
button and the line under it"). A place is a device id, or for .NET a port ("port:5000")."""

from wb_run_choice import is_live

DOING = {'start': 'starting', 'stop': 'shutting down', 'cold': 'cold booting', 'restart': 'restarting', 'wipe': 'wiping', 'delete': 'being deleted'}
SLOW_BOOT = {'emulator': 'An emulator takes a minute or two to boot.', 'simulator': 'A simulator takes about a minute to boot.'}


def in_the_way(runs, ticket, place):
    """The live runs a start here would end: the one on this place, and this ticket's own (rule 12)."""
    return [run for run in runs if run.get('kind', 'app') == 'app' and is_live(run) and (run.get('place') == place or run.get('ticket') == ticket)]


def refusal(runs, ticket, place, replaces):
    """Rule 15.2: a run in the way the page didn't say it would stop. (words, the run) or None."""
    # Another ticket's app is named first: that's who the press would put out.
    for run in sorted(in_the_way(runs, ticket, place), key=lambda run: run.get('ticket') == ticket):
        if run['id'] not in (replaces or []):
            if run.get('ticket') == ticket:
                return f"{label(run)} is running on {run.get('deviceName')} now.", run
            return f"{label(run)}'s app ({run.get('config')}) is running on {run.get('deviceName')} now.", run
    return None


def label(run):
    return f"#{run.get('iid') or '?'}"


def button(device, config, ticket, project, runs, env_line=None, last=None):
    """{ label, off, line, tone, replaces } for Run with this configuration on this device; the first row of the table that's true."""
    def say(text, off=False, tone=None, words=None, replaces=()):
        return {'label': text, 'off': off, 'line': words, 'tone': tone, 'replaces': [run['id'] for run in replaces]}

    if not device:
        return say('Run', True, None, 'There is no device to run on yet.')
    if config.get('off'):
        return say('Run', True, None, config['off'])
    name = device['name']
    if device['state'] == 'asks':
        tap = 'Trust' if device['platform'] == 'ios' else 'Allow'
        return say('Run', True, 'warn', f'Unlock the phone and tap {tap}. Run comes on by itself.')
    if device['state'] == 'looking':
        return say('Run', True, None, f'Looking for {name}.')
    if device['state'] == 'away':
        return say('Run', True, None, f"{name} isn't connected. Plug it in, or choose another.")
    if device.get('chore') in DOING:
        return say('Run', True, None, f"{name}: {DOING[device['chore']]}. Run comes on when that's done.")
    if device['kind'] == 'simulator' and config.get('mode') != 'debug':
        return say('Run', True, None, 'Simulators only run debug.')
    way = in_the_way(runs, ticket, device['id'])
    other = next((run for run in way if run.get('ticket') != ticket), None)
    own = next((run for run in way if run.get('ticket') == ticket), None)
    if other:
        same = 'Both tickets install the same app, so yours takes its place.' if other.get('project') == project else 'It stops first.'
        return say(f'Replace {label(other)} and run', False, 'warn', f"{label(other)}'s app ({other.get('config')}) is running there. {same}", way)
    if own and own.get('place') == device['id']:
        again = f" again with {config['name']}" if own.get('config') != config['name'] else ' again'
        return say('Run again', False, None, f'Stops the app, builds it{again} and starts it.', way)
    if own:
        off = f" {name} is off, so it starts too." if device['state'] == 'off' else ''
        return say('Run here instead', False, None, f"{label(own)} stops on {own.get('deviceName')} first.{off}", way)
    if last and last.get('state') == 'failed':
        return say('Run again', False, None, env_line)
    if device['state'] == 'off' and device['kind'] in SLOW_BOOT:
        return say('Run', False, None, f"It's off, so it starts first. {SLOW_BOOT[device['kind']]}")
    return say('Run', False, None, env_line)


def api_button(config, ticket, port, runs, last=None):
    """The same for .NET, where the place is the port (rule 13)."""
    place = f'port:{port}'
    way = in_the_way(runs, ticket, place)
    other = next((run for run in way if run.get('ticket') != ticket), None)
    if config.get('off'):
        return {'label': 'Run', 'off': True, 'line': config['off'], 'tone': None, 'replaces': []}
    if other:
        return {'label': f'Replace {label(other)} and run', 'off': False, 'tone': 'warn', 'replaces': [run['id'] for run in way],
                'line': f"{label(other)}'s API is running at the same address, so it stops first."}
    again = 'Run again' if last and last.get('state') == 'failed' else 'Run'
    builds = 'Builds the API, then starts it.' if (config.get('config') or {}).get('preLaunchTask') else 'Starts the API.'
    return {'label': again, 'off': False, 'tone': None, 'replaces': [run['id'] for run in way], 'line': f"{builds} Its address shows here when it's ready."}
