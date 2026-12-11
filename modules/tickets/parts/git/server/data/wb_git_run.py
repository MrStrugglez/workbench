"""Running git for the Git screen. Names come back exactly as git has them, whatever characters are in them, and a path given is that path,
never a pattern. What changes something (`act`) runs on by itself if Workbench stops meanwhile, so git is never cut off halfway."""

import json
import os
import signal
import subprocess
import tempfile

import wb_git

READ_SECONDS = 60
ACT_SECONDS = 900  # a hook may run a project's tests
LITERAL = {'GIT_LITERAL_PATHSPECS': '1'}  # only for reading: a project's hook may well use patterns
ENV = {'GIT_OPTIONAL_LOCKS': '0', 'GIT_TERMINAL_PROMPT': '0', 'LANGUAGE': 'en', 'GIT_EDITOR': 'true', 'GIT_SEQUENCE_EDITOR': 'true',
       'GIT_MERGE_AUTOEDIT': 'no'}


class GitFailed(wb_git.GitError):
    """`said`: everything git and its hooks printed."""

    def __init__(self, said, command, timed_out=False):
        super().__init__(said or f'git {command} failed')
        self.said, self.timed_out = said, timed_out


class HookStopped(GitFailed):
    """One of the project's hooks said no. Nothing was committed."""

    def __init__(self, hook, said, command):
        super().__init__(said, command)
        self.hook = hook


def to_bytes(text):
    return text.encode('utf-8', 'surrogateescape')


def to_text(data):
    return data.decode('utf-8', 'surrogateescape')


def settings(env):
    return {**os.environ, **ENV, **(env or {})}


def command(args):
    # Settings of the user's that change what git prints are set back here, so what's read is what's meant.
    return ['git', '-c', 'core.quotePath=false', '-c', 'log.showSignature=false', *(to_bytes(arg) for arg in args)]


def read(folder, *args, stdin='', env=None, ok=(0,), timeout=READ_SECONDS):
    """What git prints. `ok`: exit codes that aren't a failure."""
    return to_text(read_bytes(folder, *args, stdin=to_bytes(stdin), env=env, ok=ok, timeout=timeout))


def read_bytes(folder, *args, stdin=b'', env=None, ok=(0,), timeout=READ_SECONDS):
    try:
        done = subprocess.run(command(args), cwd=folder, env=settings({**LITERAL, **(env or {})}), input=stdin, capture_output=True, timeout=timeout)
    except subprocess.TimeoutExpired:
        raise GitFailed(f'git {verb(args)} took too long', verb(args), timed_out=True)
    except (FileNotFoundError, NotADirectoryError):
        raise GitFailed('Its folder is gone.', verb(args))
    if done.returncode not in ok:
        raise GitFailed(shown(done.stderr), verb(args))
    return done.stdout


def asked(folder, *args, **how):
    """What git answers on one line, or None when it has no answer."""
    try:
        return read(folder, *args, **how).strip() or None
    except GitFailed:
        return None


def holds(folder, *args):
    """Whether git says yes: its exit code is 0."""
    return subprocess.run(command(args), cwd=folder, env=settings(None), capture_output=True, stdin=subprocess.DEVNULL, timeout=READ_SECONDS).returncode == 0


def act(folder, *args, stdin='', env=None, timeout=None):
    """Runs git where it changes something; raises GitFailed with all it said."""
    timeout = timeout or ACT_SECONDS
    with tempfile.TemporaryFile() as said, tempfile.TemporaryFile() as given:
        given.write(to_bytes(stdin))
        given.seek(0)
        process = subprocess.Popen(command(args), cwd=folder, env=settings(env), stdin=given, stdout=said, stderr=subprocess.STDOUT, start_new_session=True)
        timed_out = False
        try:
            process.wait(timeout)
        except subprocess.TimeoutExpired:
            timed_out = True
            os.killpg(process.pid, signal.SIGTERM)
            process.wait()
        said.seek(0)
        words = shown(said.read())
    if timed_out or process.returncode:
        raise GitFailed(words + ('\nIt took too long, so it was stopped.' if timed_out else ''), verb(args), timed_out)
    return words


def act_with_hooks(folder, *args, stdin='', env=None, timeout=None):
    """act(), telling a hook's refusal (HookStopped) from git's own, by git's account of what it ran. A hook that was still running when the
    time was up stopped it too."""
    with tempfile.TemporaryDirectory() as place:
        trace = os.path.join(place, 'trace')
        try:
            return act(folder, *args, stdin=stdin, env={**(env or {}), 'GIT_TRACE2_EVENT': trace}, timeout=timeout)
        except GitFailed as error:
            hook = failed_hook(trace, error.timed_out)
            if hook:
                raise HookStopped(hook, error.said, verb(args))
            raise


def failed_hook(trace, timed_out=False):
    """The hook that said no, or with timed_out the one still running."""
    hooks = {}
    try:
        with open(trace, encoding='utf-8', errors='replace') as file:
            lines = file.read().splitlines()
    except OSError:
        return None
    for line in lines:
        try:
            event = json.loads(line)
        except ValueError:
            continue
        if '/' in event.get('sid', ''):
            continue  # a git that a hook ran
        if event.get('event') == 'child_start' and event.get('child_class') == 'hook':
            hooks[event['child_id']] = event.get('hook_name') or 'hook'
        if event.get('event') == 'child_exit' and event.get('code') and event.get('child_id') in hooks:
            return hooks[event['child_id']]
        if event.get('event') == 'child_exit':
            hooks.pop(event.get('child_id'), None)
    return next(iter(hooks.values()), None) if timed_out else None


def verb(args):
    """The git command in args, after any settings given with -c."""
    rest = list(args)
    while rest[:1] == ['-c']:
        rest = rest[2:]
    return rest[0] if rest else 'git'


def shown(data):
    return data.decode('utf-8', 'replace').strip()


def zero_ended(values):
    return ''.join(f'{value}\0' for value in values)


def busy_index(folder):
    """Whether another git holds the folder's index. Its lock is never deleted here."""
    return os.path.exists(os.path.join(git_dir(folder), 'index.lock'))


def git_dir(folder):
    """The folder's own git files: a worktree's are apart from its clone's."""
    return read(folder, 'rev-parse', '--absolute-git-dir').rstrip('\n')


def read_unless_done(folder, done, *args, **how):
    """read(), for commands after which git runs a hook (post-checkout, also after `git restore`): one that fails doesn't make the work
    undone, so what counts is whether done() finds it done."""
    try:
        return read(folder, *args, **how)
    except GitFailed:
        if not done():
            raise
        return ''
