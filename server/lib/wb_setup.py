"""This Mac's setup, worked out rather than written down, so Workbench runs on another Mac by copying its folder:
which GitLab server your clones come from (from glab's sign-ins and the clones' remotes), and a checklist of what
Workbench needs (Claude Code, glab signed in, clones found) with how to fix each. Also the Mac's folder picker, and
opening a folder in Finder or VS Code."""

import json
import os
import re
import subprocess
import sys

GLAB_CONFIGS = ('~/Library/Application Support/glab-cli/config.yml', '~/.config/glab-cli/config.yml')
HOST_NAME = re.compile(r'^[A-Za-z0-9.-]+(:\d+)?$')
ORIGIN_URL = re.compile(r'\[remote "origin"\][^\[]*?url\s*=\s*(\S+)', re.DOTALL)
CHECK_TIMEOUT_SECONDS = 8


def valid_host(name):
    return bool(HOST_NAME.match(name or ''))


def glab_hosts():
    """The GitLab servers glab has sign-ins for, from its config file (only the host names are read)."""
    paths = [os.path.join(os.environ['GLAB_CONFIG_DIR'], 'config.yml')] if os.environ.get('GLAB_CONFIG_DIR') else []
    for path in paths + [os.path.expanduser(p) for p in GLAB_CONFIGS]:
        try:
            with open(path, encoding='utf-8') as file:
                lines = file.read().splitlines()
        except OSError:
            continue
        hosts, inside = [], False
        for line in lines:
            if line.startswith('hosts:'):
                inside = True
            elif inside and line and not line.startswith(' '):
                break
            elif inside and re.match(r'^    [^ #][^:]*:\s*$', line):
                hosts.append(line.strip()[:-1])
        return hosts
    return []


def origin_urls(roots):
    """The origin remote of every clone directly inside the folders, read from .git/config (no git calls)."""
    urls = []
    for root in roots:
        root = os.path.expanduser(root)
        try:
            names = os.listdir(root)
        except OSError:
            continue
        for name in names:
            try:
                with open(os.path.join(root, name, '.git', 'config'), encoding='utf-8') as file:
                    found = ORIGIN_URL.search(file.read())
            except OSError:
                continue
            if found:
                urls.append(found.group(1))
    return urls


def detect_gitlab_host(roots):
    """The glab host most of your clones point at; else the first one that isn't gitlab.com; else gitlab.com."""
    hosts = glab_hosts()
    urls = origin_urls(roots)
    counts = {host: sum(1 for url in urls if host in url) for host in hosts}
    best = max(counts, key=counts.get, default=None)
    if best and counts[best]:
        return best
    return next((host for host in hosts if host != 'gitlab.com'), hosts[0] if hosts else 'gitlab.com')


def _run(args):
    try:
        result = subprocess.run(args, capture_output=True, text=True, timeout=CHECK_TIMEOUT_SECONDS, stdin=subprocess.DEVNULL)
        return result.returncode, (result.stdout + result.stderr).strip()
    except (OSError, subprocess.TimeoutExpired) as error:
        return 1, str(error)


def gitlab_sign_in(glab, host):
    """{ ok, user, message } for glab's sign-in to the host (asks glab, which may check with the server)."""
    if not glab:
        return {'ok': False, 'user': None, 'message': 'glab is not installed.'}
    code, output = _run([glab, 'auth', 'status', '--hostname', host])
    user = re.search(r'Logged in to \S+ as (\S+)', output)
    if code == 0 and user:
        return {'ok': True, 'user': user.group(1), 'message': f'Signed in as {user.group(1)}'}
    lines = [line.strip(' ✓x✗') for line in output.splitlines() if line.strip() and 'token' not in line.lower()]
    return {'ok': False, 'user': None, 'message': lines[-1] if lines else f'Not signed in to {host}.'}


def checklist(claude, glab, host, clones):
    """What Workbench needs on this Mac, each { id, label, ok, detail, fix } (fix: a command to run, or None)."""
    claude_version = _run([claude, '--version'])[1].splitlines()[0] if claude else ''
    sign_in = gitlab_sign_in(glab, host)
    return [
        {'id': 'claude', 'label': 'Claude Code', 'ok': bool(claude),
         'detail': f'{claude_version} · {claude}' if claude else 'Not found on this Mac.',
         'fix': None if claude else 'curl -fsSL https://claude.ai/install.sh | bash'},
        {'id': 'glab', 'label': 'GitLab CLI (glab)', 'ok': bool(glab), 'detail': glab or 'Not installed.',
         'fix': None if glab else 'brew install glab'},
        {'id': 'gitlab', 'label': f'Signed in to {host}', 'ok': sign_in['ok'], 'detail': sign_in['message'],
         'fix': None if sign_in['ok'] else f'glab auth login --hostname {host}'},
        {'id': 'clones', 'label': 'Clones found', 'ok': bool(clones),
         'detail': f"{len(clones)} clone{'s' if len(clones) != 1 else ''} of {host} projects" if clones
         else f'None yet: add the folder that holds your {host} clones under Clones.', 'fix': None},
        {'id': 'python', 'label': 'Python', 'ok': sys.version_info >= (3, 9), 'detail': sys.version.split()[0] + f' · {sys.executable}',
         'fix': None},
    ]


def reveal(path):
    subprocess.Popen(['open', path], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)


def reveal_file(path):
    """Shows a file or folder in Finder, selected in its folder."""
    subprocess.Popen(['open', '-R', path], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)


def open_in_vscode(*paths):
    """A folder, or a folder and a file in it."""
    subprocess.Popen(['open', '-b', 'com.microsoft.VSCode', *paths], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)


def open_in_terminal(path):
    subprocess.Popen(['open', '-b', 'com.apple.Terminal', path], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)


def pick_folder(prompt):
    """Opens the macOS folder picker and returns the chosen folder, or None when it was cancelled. Raises OSError when
    the picker can't open."""
    script = ['tell application "System Events"', 'activate',
              f'set chosen to POSIX path of (choose folder with prompt {json.dumps(prompt or "Choose a folder")})',
              'end tell', 'return chosen']
    args = ['osascript']
    for line in script:
        args += ['-e', line]
    try:
        result = subprocess.run(args, capture_output=True, text=True, timeout=600)
    except subprocess.TimeoutExpired:
        return None
    if result.returncode != 0:
        if '-128' in result.stderr:
            return None
        raise OSError(f"Couldn't open the folder picker: {result.stderr.strip()}")
    return result.stdout.strip().rstrip('/') or None
