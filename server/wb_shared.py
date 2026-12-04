"""What workbench.py and the feature files beside it share: the errors the API answers with, a non-JSON answer (Raw),
Workbench's own folder (ROOT), reading a ticket's ids from a request, comparing folders, and Claude Code's CLI (finding it, and one-shot drafts).
workbench.py runs as the main script, so feature files can't import it; they import these from here."""

import os
import re
import shutil
import subprocess

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
CLAUDE_CANDIDATES = ('~/.local/bin/claude', '~/.claude/local/claude', '/opt/homebrew/bin/claude', '/usr/local/bin/claude')
NUMBER = re.compile(r'^\d{1,12}$')
DRAFT_TIMEOUT_SECONDS = 240


class Conflict(Exception):
    def __init__(self, message, details=None):
        super().__init__(message)
        self.details = details


class NotFound(Exception):
    pass


def ticket_ids(values):
    project_id, iid = str(values.get('projectId', '')), str(values.get('iid', ''))
    if not NUMBER.match(project_id) or not NUMBER.match(iid):
        raise Conflict('Bad ticket.')
    return int(project_id), int(iid)


def find_claude():
    """The Claude Code CLI. Looked up each time, so installing or updating it needs no restart."""
    for candidate in [shutil.which('claude')] + [os.path.expanduser(c) for c in CLAUDE_CANDIDATES]:
        if candidate and os.access(candidate, os.X_OK):
            return candidate
    raise Conflict('Claude Code isn\'t installed. In Terminal, run: curl -fsSL https://claude.ai/install.sh | bash')


def one_shot(prompt, repo, model, what):
    """One answer from Claude with no tools and no saved session: the cheapest way to have it write something."""
    env = {k: v for k, v in os.environ.items() if not k.startswith(('CLAUDE_CODE_', 'CLAUDE_PLUGIN_', 'CLAUDECODE'))}
    try:
        result = subprocess.run([find_claude(), '-p', '--tools', '', '--model', model, '--no-session-persistence'],
                                input=prompt, cwd=repo, env=env, capture_output=True, text=True, encoding='utf-8',
                                errors='replace', timeout=DRAFT_TIMEOUT_SECONDS)
    except subprocess.TimeoutExpired:
        raise Conflict(f'Claude took too long to draft {what}.')
    if result.returncode != 0 or not result.stdout.strip():
        raise Conflict(f'Claude could not draft {what}: {(result.stderr or result.stdout).strip()[:500]}')
    return result.stdout.strip()


def same_folder(a, b):
    return os.path.realpath(a) == os.path.realpath(b)


class Raw:
    """A route's answer that isn't JSON: bytes and their content type."""

    def __init__(self, body, content_type):
        self.body, self.content_type = body, content_type
