"""Shared test helpers: throwaway git repos and fixture log files."""

import json
import os
import subprocess

GIT_ENV = {
    'GIT_AUTHOR_NAME': 'test', 'GIT_AUTHOR_EMAIL': 'test@localhost',
    'GIT_COMMITTER_NAME': 'test', 'GIT_COMMITTER_EMAIL': 'test@localhost',
    'GIT_CONFIG_NOSYSTEM': '1', 'GIT_CONFIG_GLOBAL': os.devnull,
}


def run_git(repo, *args):
    env = dict(os.environ, **GIT_ENV)
    return subprocess.run(['git', '-c', 'commit.gpgsign=false', '-c', 'init.defaultBranch=main', *args], cwd=repo,
                          env=env, capture_output=True, text=True, check=True).stdout.strip()


def make_repo(folder):
    """An empty git repo in `folder`."""
    os.makedirs(folder, exist_ok=True)
    run_git(folder, 'init', '-q')
    return folder


def write(folder, path, text):
    full = os.path.join(folder, path)
    os.makedirs(os.path.dirname(full), exist_ok=True)
    with open(full, 'w', encoding='utf-8') as file:
        file.write(text)


def commit(repo, message='change'):
    run_git(repo, 'add', '-A')
    run_git(repo, 'commit', '-q', '-m', message)
    return run_git(repo, 'rev-parse', 'HEAD')


def write_jsonl(path, entries):
    """A Claude Code-like log: one JSON object per line."""
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, 'w', encoding='utf-8') as file:
        for entry in entries:
            file.write(json.dumps(entry, separators=(',', ':')) + '\n')
