"""Tickets' git worktrees: each ticket can get its own folder with its branch checked out, so Claude works on several
tickets of one repo at once while your clone stays yours (to build and run things in).

A branch is checked out in one folder at a time, so a ticket's branch is in its worktree, in your clone, or nowhere.
Lending it to your clone detaches the worktree (it stays, waiting); handing it back checks it out there again.

Worktrees live in <first root>/.worktrees/<clone>-<iid>: a hidden folder with no .git of its own, so it's never taken
for a clone. A new one gets Claude's local settings and the gitignored files you list for its clone copied in, then
runs the clone's setup command (`flutter pub get`, say) in the background. How that went is kept beside the worktree's
own git files (<clone>/.git/worktrees/<name>/), so it goes when the worktree does."""

import glob
import json
import os
import shutil
import subprocess
import threading
import time

import wb_git

FOLDER = '.worktrees'
ALWAYS_COPIED = ('.claude/settings.local.json',)
SETUP_TIMEOUT_SECONDS = 1800
SETUP_LOG_TAIL = 4000

_running = set()
_lock = threading.Lock()


def root_for(roots):
    return os.path.join(os.path.expanduser(roots[0] if roots else '~'), FOLDER)


def path_for(roots, clone, iid):
    return os.path.realpath(os.path.join(root_for(roots), f'{os.path.basename(clone.rstrip("/"))}-{iid}'))


listing = wb_git.worktree_list


def place_of(clone, branch, own_path, current):
    """Where the branch is checked out: ('worktree', its folder), ('clone', the clone) or (None, None), plus the
    ticket's worktree folder when it has one (its own, or another worktree the branch is checked out in). current is
    the branch the clone is on."""
    worktrees = listing(clone)
    holding = next((w['path'] for w in worktrees if w['branch'] == branch), None)
    has_own = any(w['path'] == own_path for w in worktrees)
    worktree = holding or (own_path if has_own else None)
    if holding:
        return 'worktree', holding, worktree
    if current == branch:
        return 'clone', clone, worktree
    return None, None, worktree


# Creating, lending to the clone and removing

def create(clone, path, branch, base):
    """A worktree at path with the branch checked out: the local branch, else one tracking origin's, else a new one
    from base."""
    os.makedirs(os.path.dirname(path), exist_ok=True)
    wb_git.git(clone, 'worktree', 'prune', check=False)
    if wb_git.ref_exists(clone, f'refs/heads/{branch}'):
        args = [path, branch]
    elif wb_git.ref_exists(clone, f'refs/remotes/origin/{branch}'):
        args = ['--track', '-b', branch, path, f'origin/{branch}']
    else:
        args = ['--no-track', '-b', branch, path, base]
    wb_git.git(clone, 'worktree', 'add', '--quiet', *args, timeout=300)


def attach(path, branch):
    """Checks the branch out again in a worktree that was lent out (detached)."""
    wb_git.git(path, 'switch', branch)


def lend(clone, path, branch):
    """Moves the branch from its worktree to the clone; the worktree stays, detached at the same commit."""
    wb_git.git(path, 'switch', '--detach')
    try:
        wb_git.git(clone, 'switch', branch)
    except wb_git.GitError:
        attach(path, branch)
        raise


def remove(clone, path):
    """Removes the worktree's folder (git refuses when it has changes) and keeps the branch."""
    wb_git.git(clone, 'worktree', 'remove', path)
    wb_git.git(clone, 'worktree', 'prune', check=False)


# Setting a new worktree up: the files git doesn't have, then the clone's setup command

def copy_setup_files(clone, path, patterns):
    """Copies the gitignored files matching the patterns (and Claude's local settings) from the clone, where the
    worktree doesn't have them yet and its branch ignores them too; never into the clone itself. Returns the paths copied."""
    copied = []
    if os.path.realpath(clone) == os.path.realpath(path):
        return copied
    wanted = [relative for relative in setup_files(clone, patterns) if not os.path.exists(os.path.join(path, relative))]
    # Only what the worktree's own branch ignores too: elsewhere a copied env file or key could be committed.
    ignored = set(wb_git.git(path, 'check-ignore', '--', *wanted, check=False).split('\n')) if wanted else set()
    for relative in wanted:
        target = os.path.join(path, relative)
        if relative not in ignored:
            continue
        os.makedirs(os.path.dirname(target), exist_ok=True)
        shutil.copy2(os.path.join(clone, relative), target)
        copied.append(relative)
    return copied


def setup_files(folder, patterns):
    """The gitignored files in the folder that setting a worktree up is about, by their path in it."""
    matched = set()
    for pattern in [*ALWAYS_COPIED, *patterns]:
        pattern = pattern.strip().lstrip('/')
        if not pattern or '..' in pattern.split('/'):
            continue
        for found in glob.glob(os.path.join(folder, pattern), recursive=True):
            if os.path.isfile(found):
                matched.add(os.path.relpath(found, folder))
    if not matched:
        return []
    ignored = wb_git.git(folder, 'check-ignore', '--', *sorted(matched), check=False).split('\n')
    return sorted(set(filter(None, ignored)) & matched)


def _git_dir(path):
    """The worktree's own git folder, read from its .git file (no git call: this is asked on every panel load)."""
    try:
        with open(os.path.join(path, '.git'), encoding='utf-8') as file:
            line = file.read().strip()
    except OSError:
        return None
    return line[len('gitdir: '):] if line.startswith('gitdir: ') else None


def _setup_file(path, name):
    git_dir = _git_dir(path)
    return os.path.join(git_dir, f'workbench-setup.{name}') if git_dir else None


def setup_state(path):
    """How the worktree's setup went: {state: running | done | failed | interrupted, command, at, log (when it
    failed)}, or None when it had nothing to run."""
    state_path = _setup_file(path, 'json')
    try:
        with open(state_path, encoding='utf-8') as file:
            state = json.load(file)
    except (TypeError, OSError, ValueError):
        return None
    with _lock:
        if state.get('state') == 'running' and path not in _running:
            state['state'] = 'interrupted'
    if state.get('state') in ('failed', 'interrupted'):
        try:
            with open(_setup_file(path, 'log'), encoding='utf-8', errors='replace') as file:
                state['log'] = file.read()[-SETUP_LOG_TAIL:]
        except OSError:
            state['log'] = ''
    return state


def setup_log(path):
    """All the last setup printed, or None when there's none."""
    try:
        with open(_setup_file(path, 'log'), encoding='utf-8', errors='replace') as file:
            return file.read()
    except (TypeError, OSError):
        return None


def _write_state(path, **state):
    with open(_setup_file(path, 'json'), 'w', encoding='utf-8') as file:
        json.dump(state, file)


def start_setup(path, command, then=None):
    """Runs the setup command in the worktree in the background, in your login shell so it finds what your terminal
    finds. then() is called when it's over, whichever way it went."""
    command = (command or '').strip()
    if not command or not _git_dir(path):
        if then:
            then()
        return
    with _lock:
        _running.add(path)
    _write_state(path, state='running', command=command, at=int(time.time() * 1000))

    def run():
        state = 'failed'
        try:
            with open(_setup_file(path, 'log'), 'w', encoding='utf-8') as log:
                result = subprocess.run([os.environ.get('SHELL') or '/bin/zsh', '-l', '-i', '-c', command], cwd=path,
                                        stdin=subprocess.DEVNULL, stdout=log, stderr=subprocess.STDOUT,
                                        timeout=SETUP_TIMEOUT_SECONDS)
            state = 'done' if result.returncode == 0 else 'failed'
        except (OSError, subprocess.TimeoutExpired):
            pass
        finally:
            _write_state(path, state=state, command=command, at=int(time.time() * 1000))
            with _lock:
                _running.discard(path)
            if then:
                then()

    threading.Thread(target=run, daemon=True).start()
