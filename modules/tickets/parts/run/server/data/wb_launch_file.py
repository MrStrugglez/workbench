"""A folder's .vscode/launch.json as VS Code reads it (comments, trailing commas, `osx` laid over each configuration), .NET's
Properties/launchSettings.json, the platform folders an app builds for, and an env file the worktree lacks read from the clone."""

import os

import wb_run_configs as configs
import wb_tasks_json


def launch_path(folder):
    return os.path.join(folder, '.vscode', 'launch.json')


def read(folder):
    """(the file is there, its configurations with osx laid over them); ValueError naming the file when it can't be read."""
    path = launch_path(folder)
    try:
        with open(path, encoding='utf-8') as file:
            whole = wb_tasks_json.read_jsonc(file.read())
    except FileNotFoundError:
        return False, []
    except OSError as error:
        raise ValueError(f"{path} can't be read: {error}") from error
    except ValueError as error:
        raise ValueError(f"{path} can't be read: {error}") from error
    found = whole.get('configurations') if isinstance(whole, dict) else None
    return True, [configs.overlay(each, mac=True) for each in found or [] if isinstance(each, dict)]


def platforms(folder):
    return [name for name in configs.PLATFORM_FOLDERS if os.path.isdir(os.path.join(folder, name))]


def settings(cwd, path=None):
    """launchSettings.json: the one named, else <cwd>/Properties/launchSettings.json; {} without one."""
    path = path if path and os.path.isabs(path) else os.path.join(cwd, path or os.path.join('Properties', 'launchSettings.json'))
    try:
        with open(path, encoding='utf-8-sig') as file:
            return wb_tasks_json.read_jsonc(file.read())
    except (OSError, ValueError):
        return {}


def from_clone(args, cwd, folder, clone):
    """args with each --dart-define-from-file the folder lacks read from the clone instead (rule 8); and the files read from the clone."""
    out, borrowed = [], []
    for arg in args:
        if arg.startswith(configs.DEFINES_FILE):
            path = arg[len(configs.DEFINES_FILE):]
            mine = path if os.path.isabs(path) else os.path.join(cwd, path)
            if not os.path.exists(mine) and clone and os.path.realpath(clone) != os.path.realpath(folder):
                theirs = os.path.join(clone, os.path.relpath(mine, folder))
                if os.path.exists(theirs):
                    arg = configs.DEFINES_FILE + theirs
                    borrowed.append(theirs)
        out.append(arg)
    return out, borrowed
