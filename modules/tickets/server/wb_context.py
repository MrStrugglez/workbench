"""Ticket context for Claude: a short "Related context" block added to what a ticket's chat is told when it starts. It
lists the ticket's linked issues and merge requests (GitLab) and earlier merges into the target branch that touched the
files the ticket's branch changes (local git history), one line each with a link.

Looking it up must not hold up a chat: a chat waits a few seconds at most, and what isn't ready by then is left out.
Each ticket's block is kept for ten minutes, so a slow lookup is there for the next chat. It fills tickets' ticket.context
slot."""

import re
import threading
import time
from concurrent.futures import ThreadPoolExecutor, TimeoutError as Timeout

import wb_git
import wb_gitlab

CACHE_SECONDS = 600
WAIT_SECONDS = 6
GIT_TIMEOUT_SECONDS = 10
MAX_FILES = 60
MAX_COMMITS = 40
MAX_LINES = 6
TITLE_LIMIT = 110
BLOCK_LIMIT = 3000
MERGE_REQUEST_REF = re.compile(r'See merge request ([\w./-]+)?!(\d+)')
MERGE_SUBJECT = re.compile(r"^Merge (branch|remote-tracking branch) ")

_pool = ThreadPoolExecutor(max_workers=4)
_lock = threading.Lock()
_lookups = {}  # ticket key -> (when it started, its future)


def fills(app):
    return {'ticket.context': for_chat}


def for_chat(ticket, workspace):
    """The block for a ticket's chat ('' when there's nothing, or it isn't ready in time)."""
    key = f"{ticket['projectId']}-{ticket['iid']}"
    with _lock:
        started, future = _lookups.get(key, (0, None))
        if time.time() - started > CACHE_SECONDS:
            future = _pool.submit(build, ticket, dict(workspace))
            _lookups[key] = (time.time(), future)
    try:
        return future.result(timeout=WAIT_SECONDS)
    except Timeout:
        return ''
    except Exception:  # noqa: BLE001 — a chat starts without this block rather than not at all
        return ''


def build(ticket, workspace):
    sections = [
        ('Linked tickets', _quietly(linked_issues, ticket)),
        ('Merge requests for this ticket', [_mr_line(mr) for mr in ticket.get('mergeRequests') or []]),
        ('Earlier merges that changed the same files', _quietly(earlier_merges, ticket, workspace)),
    ]
    lines = []
    for title, items in sections:
        if items:
            lines += [f'{title}:'] + [f'- {item}' for item in items[:MAX_LINES]]
    if not lines:
        return ''
    block = '\n'.join(['## Related context', 'Looked up when this chat started; open a link for more.'] + lines)
    return block if len(block) <= BLOCK_LIMIT else block[:BLOCK_LIMIT].rsplit('\n', 1)[0] + '\n- …'


def _quietly(work, *args):
    try:
        return work(*args)
    except (wb_gitlab.GitLabError, wb_git.GitError, ValueError, KeyError, TypeError):
        return []


def _short(text):
    text = ' '.join(str(text or '').split())
    return text if len(text) <= TITLE_LIMIT else text[:TITLE_LIMIT - 1] + '…'


def linked_issues(ticket):
    found = []
    for issue in wb_gitlab.api(f"projects/{ticket['projectId']}/issues/{ticket['iid']}/links") or []:
        kind = (issue.get('link_type') or 'relates_to').replace('_', ' ')
        reference = (issue.get('references') or {}).get('full') or f"#{issue.get('iid')}"
        if reference.split('#')[0] == ticket['project']:
            reference = f"#{issue.get('iid')}"
        found.append(f"{reference} {_short(issue.get('title'))} ({kind}, {issue.get('state')}) {issue.get('web_url')}")
    return found


def _mr_line(mr):
    """One of the ticket's related MRs, as loaded with the ticket (GitLab counts the ones set to close it)."""
    return f"!{mr.get('iid')} {_short(mr.get('title'))} ({mr.get('state')}) {mr.get('webUrl')}"


# The clone: earlier merges into the target that touched the branch's files

def earlier_merges(ticket, workspace):
    repo, branch = workspace.get('repo'), workspace.get('branch')
    if not repo or not branch:
        return []
    head = next((ref for ref in (f'refs/heads/{branch}', f'refs/remotes/origin/{branch}') if wb_git.ref_exists(repo, ref)), None)
    if not head:
        return []
    target = wb_git.target_ref(repo, workspace.get('target') or _target(ticket, repo))
    base = wb_git.git(repo, 'merge-base', target, head, timeout=GIT_TIMEOUT_SECONDS).strip()
    files = [f for f in wb_git.git(repo, 'diff', '--name-only', base, head, timeout=GIT_TIMEOUT_SECONDS).splitlines() if f]
    if not files:
        return []
    log = wb_git.git(repo, 'log', '--first-parent', '--diff-merges=first-parent', f'-n{MAX_COMMITS}', '--name-only',
                     '--format=%x1e%h%x1f%cs%x1f%s%x1f%b%x1d', target, '--', *files[:MAX_FILES], timeout=GIT_TIMEOUT_SECONDS)
    own = {m.get('iid') for m in ticket.get('mergeRequests') or [] if m.get('projectId') == ticket['projectId']}
    found, seen = [], set()
    for entry in log.split('\x1e')[1:]:
        header, _, names = entry.partition('\x1d')
        sha, day, subject, body = (header.split('\x1f') + ['', '', '', ''])[:4]
        line = _merge_line(ticket, sha, day, subject, body, [n for n in names.split('\n') if n.strip()], own, seen)
        if line:
            found.append(line)
        if len(found) >= MAX_LINES:
            break
    return found


def _merge_line(ticket, sha, day, subject, body, names, own, seen):
    reference = MERGE_REQUEST_REF.search(body)
    paragraphs = [p.strip() for p in body.split('\n\n') if p.strip() and not MERGE_REQUEST_REF.match(p.strip())]
    title = paragraphs[0].split('\n')[0] if MERGE_SUBJECT.match(subject) and paragraphs else subject
    touched = ', '.join(names[:3]) + (f' and {len(names) - 3} more' if len(names) > 3 else '')
    if reference:
        project, iid = reference.group(1) or ticket['project'], int(reference.group(2))
        if (project == ticket['project'] and iid in own) or (project, iid) in seen:
            return None
        seen.add((project, iid))
        return f"!{iid} {_short(title)} ({day}; {touched}) https://{wb_gitlab.host()}/{project}/-/merge_requests/{iid}"
    if MERGE_SUBJECT.match(subject):
        return None  # a merge made locally (a pull, say), not a change of its own
    return f"commit {sha} {_short(title)} ({day}; {touched})"


def _target(ticket, repo):
    """Where the branch goes when the workspace didn't say: its open MR's target, else the clone's default branch."""
    mr = next((m for m in ticket.get('mergeRequests') or [] if m.get('state') == 'opened'), None)
    if mr and mr.get('targetBranch'):
        return mr['targetBranch']
    head = wb_git.git(repo, 'symbolic-ref', '--short', 'refs/remotes/origin/HEAD', check=False).strip()
    return head[len('origin/'):] if head.startswith('origin/') else 'main'
