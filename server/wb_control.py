"""The Workbench control centre: what a chat that changes Workbench is told, which of Workbench's own files changed
since the server started (so the page can offer to reload or restart) and which are uncommitted, each with the part it
belongs to (core or a module) and what applies it, the server's log, rebuilding the app, and two
checks worth running before applying a change: Workbench's own tests (tests/) and a syntax check of the page's scripts."""

import glob
import json
import os
import re
import shutil
import subprocess
import sys

import wb_git
import wb_modules
import wb_shared

ROOT = wb_shared.ROOT
WEB = os.path.join(ROOT, 'web')
LOG_TAIL_BYTES = 200000
BUILD_TIMEOUT_SECONDS = 300
TESTS_TIMEOUT_SECONDS = 720
CHECK_TIMEOUT_SECONDS = 60
OUTPUT_LIMIT = 12000
CHANGED_LIMIT = 300
WATCHED = ('server', 'web', 'modules', 'mac', 'docs', 'tests', 'tools')
RAN = re.compile(r'^Ran (\d+) tests? in ', re.MULTILINE)
# Parses each file given as an argument the way the page will (as a function body, so nothing in it runs) and reports
# the ones that don't parse. Node.js isn't installed, but macOS has JavaScriptCore behind osascript.
CHECK_SCRIPT = """ObjC.import('Foundation');
function run(paths) {
  return JSON.stringify(paths.map((path) => {
    const source = $.NSString.stringWithContentsOfFileEncodingError(path, 4, null);
    if (source.isNil()) return { path, error: "Couldn't read it as UTF-8 text." };
    try {
      new Function(source.js);
      return { path };
    } catch (error) {
      return { path, error: String(error) };
    }
  }));
}"""

CONTEXT = f"""This chat changes Workbench itself, the app the user is talking to you in. It lives in {ROOT}, a local git
repo with no remote (commit only when the user asks):
- Workbench is a small core plus modules. Core is the frame, the rail, the chat panel, Settings and the Workbench view;
  every feature is a module that can be turned off (Settings → Modules) or removed. docs/modules.md says how to write
  one, lists the slots, and has the rules; tests/test_modules.py, test_boundaries.py and test_layers.py enforce them.
- server/: Python 3.9, standard library only. workbench.py starts the server and holds the route table, wb_app.py is
  the core App, wb_modules.py loads modules, wb_slots.py joins their fills; lib/ holds shared libraries (git, GitLab,
  Claude's logs). Each wb_*.py owns one job, described in its docstring.
- web/: core's page: plain HTML, CSS and JavaScript, no build step. Components are Preact + htm + Signals (vendored
  in web/vendor/, never edited) through WB.ui; server data goes through WB.resource. docs/state.md is the standard for
  loading, errors, empty states and actions. app.js, views.js and slots.js are shared; each panel has its own file.
  workbench.css holds tokens, shared components and core's parts only.
- modules/<name>/: one folder per module (module.json, server/, web/, tests/). Core never names a module; a module
  reaches only core, lib/ and the modules in its "needs" (and those in "fills", which may be off). A module's parts
  are modules in its parts/ folder. New code is in layers (domain/, data/, state/, ui/): tests/test_layers.py.
  modules/agents/web/office/engine/ is generated from the agent-office mod by tools/port-office.js: re-run the port
  rather than editing it.
- tests/: `python3 -I -m unittest discover -s tests -t .` runs them all, modules' own tests too (several minutes:
  each module is booted off once, with a page check).
- mac/: the Mac app (Swift), built into Workbench.app by mac/build.sh.
- data/: the user's chats, reviews and settings. Never edit or delete anything there.
Keep to the existing style: small named functions, the WB namespace on the page, one job per file, comments only where
the code can't say it. Node.js isn't installed; `osascript -l JavaScript` can parse a file to check its syntax.
The Workbench server is running this chat, so never restart, stop or kill it. Tell the user what a change needs
instead: server/ or a module's server/ or module.json → Restart in the control centre, web/ or a module's web/ →
Reload, mac/ → Rebuild app and reopen the app."""


def files_changed_since(started_at):
    """Which parts of Workbench changed on disk since the server started."""
    def newest(pattern):
        times = [os.path.getmtime(path) for path in glob.glob(os.path.join(ROOT, pattern), recursive=True)]
        return max(times) if times else 0

    places = ('modules/*', f'modules/*/{wb_modules.PARTS}/*')
    app_built = app_built_at()
    return {
        'server': max(newest('server/**/*.py'), *(newest(f'{place}/{what}') for place in places for what in ('server/**/*.py', 'module.json'))) > started_at,
        'web': max(newest('web/**/*'), *(newest(f'{place}/web/**/*') for place in places)) * 1000,
        'app': newest('mac/*') > app_built,
    }


def app_built_at():
    app_binary = os.path.join(ROOT, 'Workbench.app', 'Contents', 'MacOS', 'Workbench')
    return os.path.getmtime(app_binary) if os.path.exists(app_binary) else 0


def changed_files(started_at, root=ROOT):
    """Workbench's files that are uncommitted or changed since the server started, newest first:
    [{path, part ('core' or a module's name), git (porcelain code, '' once committed), apply, changedAt (ms)}]."""
    uncommitted = git_status(root)
    recent = {path for path in walk(root) if mtime(root, path) > started_at}
    paths = sorted(set(uncommitted) | recent, key=lambda path: -mtime(root, path))
    return {'files': [{'path': path, 'part': part_of(path), 'git': uncommitted.get(path, ''), 'apply': apply_for(path),
                       'changedAt': int(mtime(root, path) * 1000)} for path in paths[:CHANGED_LIMIT]],
            'more': max(0, len(paths) - CHANGED_LIMIT)}


def git_status(root):
    try:
        lines = wb_git.git(root, 'status', '--porcelain=v1', '--untracked-files=all', check=False).splitlines()
    except (OSError, wb_git.GitError):
        return {}
    return {line[3:].split(' -> ')[-1].strip('"'): line[:2].strip() for line in lines if len(line) > 3}


def walk(root):
    for top in WATCHED:
        for folder, folders, files in os.walk(os.path.join(root, top)):
            folders[:] = [name for name in folders if name != '__pycache__' and not name.startswith('.')]
            for name in files:
                if not name.startswith('.'):
                    yield os.path.relpath(os.path.join(folder, name), root)


def mtime(root, path):
    try:
        return os.path.getmtime(os.path.join(root, path))
    except OSError:
        return 0


def in_module(path):
    """(the module a file is in, its path there), or (None, the path as it is) for core's."""
    parts = path.split('/')
    if parts[0] != 'modules' or len(parts) < 3:
        return None, parts
    if parts[2] == wb_modules.PARTS and len(parts) > 4:
        return f'{parts[1]}-{parts[3]}', parts[4:]
    return parts[1], parts[2:]


def part_of(path):
    return in_module(path)[0] or 'core'


def apply_for(path):
    """What makes a change to the file take effect: 'restart', 'reload', 'rebuild', or None (docs, tests, tools)."""
    module, parts = in_module(path)
    if module and parts == ['module.json']:
        return 'restart'
    if parts[0] == 'server':
        return 'restart' if path.endswith('.py') else None
    return {'web': 'reload', 'mac': 'rebuild'}.get(parts[0]) if len(parts) > 1 else None


def log_tail(data, lines):
    path = os.path.join(data, 'server.log')
    try:
        with open(path, 'rb') as file:
            file.seek(max(0, os.path.getsize(path) - LOG_TAIL_BYTES))
            text = file.read().decode('utf-8', 'replace')
    except OSError:
        return ''
    return '\n'.join(text.splitlines()[-lines:])


def rebuild_app():
    """Runs mac/build.sh; the new app is used from the next time Workbench is opened."""
    try:
        result = subprocess.run(['/bin/bash', os.path.join(ROOT, 'mac', 'build.sh')], capture_output=True, text=True,
                                timeout=BUILD_TIMEOUT_SECONDS, stdin=subprocess.DEVNULL)
    except subprocess.TimeoutExpired:
        return {'ok': False, 'output': 'The build took too long.'}
    return {'ok': result.returncode == 0, 'output': (result.stdout + result.stderr).strip()[-4000:]}


# Checks to run before applying a change

def run_tests():
    """Runs tests/ in a separate Python, so a broken change can't take the server down with it."""
    try:
        result = subprocess.run([sys.executable, '-I', '-m', 'unittest', 'discover', '-s', 'tests', '-t', '.'], cwd=ROOT,
                                capture_output=True, text=True, encoding='utf-8', errors='replace',
                                timeout=TESTS_TIMEOUT_SECONDS, stdin=subprocess.DEVNULL)
    except subprocess.TimeoutExpired:
        return {'ok': False, 'summary': f'Stopped after {TESTS_TIMEOUT_SECONDS} seconds', 'output': ''}
    return test_summary(result.returncode, result.stdout + result.stderr)


def test_summary(returncode, output):
    """How a unittest run went, in a line, with its whole output when it didn't pass."""
    ran = RAN.search(output)
    if returncode == 0 and ran:
        return {'ok': True, 'summary': f'{ran.group(1)} tests passed', 'output': ''}
    output = output.strip()
    last = output.splitlines()[-1] if output else ''
    return {'ok': False, 'summary': f'{ran.group(1)} tests ran: {last}' if ran else "The tests didn't run",
            'output': output[-OUTPUT_LIMIT:]}


def check_page(folder=WEB, modules=wb_modules.FOLDER):
    """Syntax-checks the scripts the page loads: core's (the folder's top level) and the ones each module's module.json
    lists. Files in a module's subfolders (the Office's frame, generated from a mod) are its own business."""
    manifests, places = wb_modules.read(modules)[0], wb_modules.find(modules)
    paths = sorted(glob.glob(os.path.join(folder, '*.js'))) + [
        os.path.join(places[name][0], script) for name, manifest in sorted(manifests.items())
        for script in manifest.get('scripts', []) if isinstance(script, str)]
    if not shutil.which('osascript'):
        return page_failure("osascript isn't on this Mac, so the page can't be checked.")
    try:
        result = subprocess.run(['osascript', '-l', 'JavaScript', '-e', CHECK_SCRIPT, *paths], capture_output=True,
                                text=True, encoding='utf-8', errors='replace', timeout=CHECK_TIMEOUT_SECONDS,
                                stdin=subprocess.DEVNULL)
        checked = json.loads(result.stdout or 'null')
    except subprocess.TimeoutExpired:
        return page_failure('Checking the page took too long.')
    except ValueError:
        checked = None
    if not isinstance(checked, list):
        return page_failure(f"The check didn't run: {result.stderr.strip()[:500]}")
    errors = [{'file': os.path.basename(item['path']), 'error': item['error']} for item in checked if item.get('error')]
    return {'ok': not errors, 'checked': len(checked), 'errors': errors,
            'summary': f"{len(errors)} of {len(checked)} scripts won't load" if errors else f'All {len(checked)} scripts parse',
            'output': '\n'.join(f"{e['file']}: {e['error']}" for e in errors)}


def page_failure(why):
    return {'ok': False, 'checked': 0, 'errors': [], 'summary': why, 'output': ''}


def routes(app):
    """The control centre's checks (its other routes are core's, in workbench.py)."""
    return {
        'POST /api/workbench/tests': lambda body: run_tests(),
        'POST /api/workbench/check-page': lambda body: check_page(),
    }
