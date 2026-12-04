"""The Workbench control centre: what a chat that changes Workbench is told, which of Workbench's own files changed
since the server started (so the page can offer to reload or restart), the server's log, rebuilding the app, and two
checks worth running before applying a change: Workbench's own tests (tests/) and a syntax check of the page's scripts."""

import glob
import json
import os
import re
import shutil
import subprocess
import sys

import wb_modules
import wb_shared

ROOT = wb_shared.ROOT
WEB = os.path.join(ROOT, 'web')
LOG_TAIL_BYTES = 200000
BUILD_TIMEOUT_SECONDS = 300
TESTS_TIMEOUT_SECONDS = 720
CHECK_TIMEOUT_SECONDS = 60
OUTPUT_LIMIT = 12000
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
  one, lists the slots, and has the rules; tests/test_modules.py and tests/test_boundaries.py enforce them.
- server/: Python 3.9, standard library only. workbench.py starts the server and holds the route table, wb_app.py is
  the core App, wb_modules.py loads modules, wb_slots.py joins their fills; lib/ holds shared libraries (git, GitLab,
  Claude's logs). Each wb_*.py owns one job, described in its docstring.
- web/: core's page: plain HTML, CSS and JavaScript, no build step or libraries. app.js, views.js and slots.js are
  shared; each panel has its own file. workbench.css holds tokens, shared components and core's parts only.
- modules/<name>/: one folder per module (module.json, server/, web/, tests/). Core never names a module; a module
  reaches only core, lib/ and the modules in its "needs" (and those in "fills", which may be off).
  modules/office/web/office/engine/ is generated from the agent-office mod by tools/port-office.js: re-run the port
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

    app_binary = os.path.join(ROOT, 'Workbench.app', 'Contents', 'MacOS', 'Workbench')
    app_built = os.path.getmtime(app_binary) if os.path.exists(app_binary) else 0
    return {
        'server': max(newest('server/**/*.py'), newest('modules/*/server/**/*.py'), newest('modules/*/module.json')) > started_at,
        'web': max(newest('web/**/*'), newest('modules/*/web/**/*')) * 1000,
        'app': newest('mac/*') > app_built,
    }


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
    manifests, _ = wb_modules.read(modules)
    paths = sorted(glob.glob(os.path.join(folder, '*.js'))) + [
        os.path.join(modules, name, script) for name, manifest in sorted(manifests.items())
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
