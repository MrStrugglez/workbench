"""A folder's .vscode/launch.json read the way VS Code reads it (comments and trailing commas allowed), its Dart
configurations, and one of them turned into the arguments of `flutter run`, as the Dart extension would give them.
A worktree lacks the clone's gitignored files (the env files a config reads), so those are read from the clone."""

import json
import os
import re

MODE_FLAGS = ('--debug', '--profile', '--release')
DEFINES_FILE = '--dart-define-from-file='
# What VS Code allows that JSON doesn't: comments, and a comma before a closing bracket. Strings are matched first so
# that a "//" inside one is left alone.
JSONC = re.compile(r'("(?:\\.|[^"\\])*")|//[^\n]*|/\*.*?\*/|,(\s*[\]}])', re.S)


def read_jsonc(text):
    return json.loads(JSONC.sub(lambda m: m.group(1) or m.group(2) or '', text))


def launch_file(folder):
    return os.path.join(folder, '.vscode', 'launch.json')


def configs(folder):
    """The Dart launch configurations in the folder's launch.json, in its order; [] without one."""
    try:
        with open(launch_file(folder), encoding='utf-8') as file:
            found = read_jsonc(file.read()).get('configurations') or []
    except OSError:
        return []
    except ValueError as error:
        raise ValueError(f"{launch_file(folder)} can't be read: {error}") from error
    return [c for c in found if isinstance(c, dict) and c.get('type') == 'dart' and c.get('request', 'launch') == 'launch'
            and c.get('name')]


def find(folder, name):
    config = next((c for c in configs(folder) if c['name'] == name), None)
    if not config:
        raise LookupError(f'No launch configuration called "{name}" in {launch_file(folder)}.')
    return config


def mode(config):
    """debug, profile or release: a mode flag in its args wins over flutterMode, as it comes last."""
    flags = [a[2:] for a in config_args(config) if a in MODE_FLAGS]
    return flags[-1] if flags else config.get('flutterMode') or 'debug'


def config_args(config):
    return [str(a) for a in (config.get('toolArgs') or []) + (config.get('args') or [])]


def run_args(config, folder, clone):
    """(where to run it, the arguments after `flutter run`, the files read from the clone instead)."""
    expand = lambda value: str(value).replace('${workspaceFolder}', folder)
    cwd = os.path.join(folder, expand(config['cwd'])) if config.get('cwd') else folder
    args, borrowed = [], []
    for arg in map(expand, config_args(config)):
        if arg.startswith(DEFINES_FILE):
            arg, from_clone = clone_path(arg[len(DEFINES_FILE):], cwd, folder, clone)
            arg = DEFINES_FILE + arg
            borrowed += [from_clone] if from_clone else []
        if arg not in MODE_FLAGS:
            args.append(arg)
    program = expand(config.get('program') or 'lib/main.dart')
    return cwd, ['--' + mode(config), '--target', program, *args], borrowed


def clone_path(path, cwd, folder, clone):
    """The path as given while it's there; else the same file in the clone, when the clone has it."""
    if os.path.isabs(path) or os.path.exists(os.path.join(cwd, path)) or not clone or clone == folder:
        return path, None
    inside = os.path.relpath(os.path.join(cwd, path), folder)
    theirs = os.path.join(clone, inside)
    return (theirs, theirs) if os.path.exists(theirs) else (path, None)

