"""The steps of a start and what flutter's lines mean (docs/ticket-revamp/specs/run.md, rules 17 to 22, 27 and 29): one chip per step the run will
have, the step a line begins, how a reload went, and how a run that ended is told."""

BUILD = 'Building the app'
INSTALL = 'Installing'
START = 'Starting the app'
BOOT = {'emulator': 'Starting the emulator', 'simulator': 'Starting the simulator'}
# Lines of `flutter run` that begin a step: (start of the line, the step, or None once it runs).
LINES = [('Installing ', INSTALL), ('Syncing files to device', START), ('Flutter run key commands', None)]
SLOW = {'Starting the emulator': 'An emulator takes a minute or two to boot.', 'Starting the simulator': 'A simulator takes about a minute to boot.',
        BUILD: 'A first build in a fresh worktree can take several minutes.'}
SLOW_AFTER_MS = 20_000
NO_ANSWER_MS = 30_000
LOST = 'Lost connection to device.'
API_BUILD, API_START = 'Building the API', 'Starting the API'
# Where a start failed, by its step, for the title.
FAILED_IN = {BUILD: 'the build failed', INSTALL: "it didn't install", START: "the app didn't start", 'Starting the emulator': "the emulator didn't start",
             'Starting the simulator': "the simulator didn't start", API_BUILD: 'the build failed', API_START: "the API didn't start"}


def plan(device_kind, device_off, task=None):
    """The steps a Flutter start will have."""
    steps = [task] if task else []
    if device_off and device_kind in BOOT:
        steps.append(BOOT[device_kind])
    steps.append(BUILD)
    if device_kind in ('phone', 'emulator', 'iPhone'):
        steps.append(INSTALL)
    return steps + [START]


def api_plan(task=None):
    """.NET's two: its preLaunchTask (shown as itself when it's not a dotnet build) and starting it (rule 18)."""
    if not task:
        return [API_START]
    return [API_BUILD if 'build' in task['command'] and task['command'].split()[0].endswith('dotnet') else task['label'], API_START]


def from_line(line):
    """The step a line of `flutter run` begins: a step's name, 'running', or None."""
    for start, step in LINES:
        if line.startswith(start):
            return step or 'running'
    return None


def chips(steps, step, state, failed_step=None):
    """[{ name, state }] for the chips: a step flutter skipped counts as done once a later one started."""
    at = steps.index(step) if step in steps else steps.index(failed_step) if failed_step in steps else (len(steps) if state == 'running' else -1)
    out = []
    for n, name in enumerate(steps):
        if state == 'failed' and name == failed_step:
            out.append({'name': name, 'state': 'bad'})
        elif n < at:
            out.append({'name': name, 'state': 'done'})
        elif n == at and state == 'starting':
            out.append({'name': name, 'state': 'run'})
        else:
            out.append({'name': name, 'state': 'wait'})
    return out


def note(line):
    """How a reload or restart went, from flutter's words (rule 27): (words, tone), or None."""
    if line.startswith(('Reloaded ', 'Restarted application')):
        return line.strip(), 'ok'
    if line.startswith('Hot reload rejected'):
        return line.strip(), 'warn'
    if line.startswith('Try again after fixing the above error(s).'):
        return "The code doesn't compile. The log says where.", 'bad'
    return None


def note_now(run, now):
    """The line under the buttons as it stands now: nothing heard for 30 seconds after a press is said."""
    if run.get('noteTone') == 'busy' and run.get('noteAt') and now - run['noteAt'] > NO_ANSWER_MS:
        return {'words': 'No answer from flutter. The log may say why.', 'tone': 'warn', 'at': run['noteAt']}
    return {'words': run['note'], 'tone': run.get('noteTone'), 'at': run.get('noteAt')} if run.get('note') else None


def slow_words(step, step_at, now):
    return SLOW.get(step) if step and step_at and now - step_at > SLOW_AFTER_MS else None


def ended(code, stopped, ran, lost):
    """How a Flutter run that's over is told (rule 29): (state, why, tone)."""
    if stopped:
        return 'stopped', None, None
    if ran and (code == 0 or lost):
        return 'stopped', 'Stopped by itself: lost connection to the device' if lost else 'Stopped by itself', None
    if ran:
        return 'stopped', f'Stopped by itself (exit {code})', 'bad'
    if code == 127:
        return 'failed', "flutter wasn't found by your login shell. Add it to your PATH.", None
    return 'failed', None, None


def title(device_name, step, task=None):
    """"Didn't start on Pixel 8: the build failed" (rule 22)."""
    where = f'{step} failed' if task and step == task else FAILED_IN.get(step, 'it failed')
    return f"Didn't start on {device_name}: {where}" if device_name else f"Didn't start: {where}"
