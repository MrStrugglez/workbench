"""Git for the workbench: the working tree as a tree object, diffs parsed for the page, branches and local repos."""

import hashlib
import os
import re
import shutil
import subprocess
import tempfile
import threading

BLOB_ID = re.compile(r'^[0-9a-f]{40}$')
HUNK_HEADER = re.compile(r'^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@ ?(.*)$')
BOT_IDENTITY = {
    'GIT_AUTHOR_NAME': 'workbench',
    'GIT_AUTHOR_EMAIL': 'workbench@localhost',
    'GIT_COMMITTER_NAME': 'workbench',
    'GIT_COMMITTER_EMAIL': 'workbench@localhost',
}
NETWORK_TIMEOUT_SECONDS = 120
RENAMES = '--find-renames=30%'  # as GitLab does, so the page and the MR agree on which files were renamed
WHOLE_FILE_CONTEXT = '-U1000000'  # every unchanged line, so the page shows each changed file in full


class GitError(Exception):
    pass


class PushRejected(GitError):
    """origin's copy of the branch has commits this one doesn't, so a push would drop them."""


def git(repo, *args, env=None, check=True, timeout=60, input=None):
    full_env = dict(os.environ)
    full_env.update(env or {})
    full_env['GIT_OPTIONAL_LOCKS'] = '0'
    full_env['GIT_TERMINAL_PROMPT'] = '0'
    try:
        result = subprocess.run(
            ['git', '-c', 'core.quotePath=false', '-c', 'log.showSignature=false', *args],
            cwd=repo, env=full_env, capture_output=True, text=True, encoding='utf-8', errors='replace',
            timeout=timeout, **({'input': input} if input is not None else {'stdin': subprocess.DEVNULL}),
        )
    except subprocess.TimeoutExpired:
        raise GitError(f'git {args[0]} took too long')
    if check and result.returncode != 0:
        raise GitError(result.stderr.strip() or f'git {args[0]} failed')
    return result.stdout


def repo_root(path):
    return git(path, 'rev-parse', '--show-toplevel').strip()


def is_repo(path):
    return os.path.isdir(path) and git(path, 'rev-parse', '--show-toplevel', check=False).strip() == os.path.realpath(path)


def remote_project(repo, host):
    """The GitLab project path (group/name) the clone's origin points at on `host`, or None."""
    url = git(repo, 'remote', 'get-url', 'origin', check=False).strip()
    match = re.search(re.escape(host) + r'[:/](.+?)(?:\.git)?/?$', url)
    return match.group(1) if match else None


def worktree_list(clone):
    """The clone's linked worktrees (not the clone itself): [{path, branch (None when detached)}]."""
    out = git(clone, 'worktree', 'list', '--porcelain', check=False)
    found = []
    for block in out.strip().split('\n\n')[1:]:
        fields = dict((line.split(' ', 1) + [''])[:2] for line in block.splitlines())
        if 'worktree' in fields and 'prunable' not in fields:
            branch = fields.get('branch', '')
            found.append({'path': os.path.realpath(fields['worktree']),
                          'branch': branch[len('refs/heads/'):] if branch.startswith('refs/heads/') else None})
    return found


def current_branch(repo):
    return git(repo, 'branch', '--show-current', check=False).strip() or None


def ref_exists(repo, ref):
    return bool(git(repo, 'rev-parse', '--verify', '--quiet', f'{ref}^{{commit}}', check=False).strip())


def target_ref(repo, target):
    """The target branch to compare with: origin's copy when there is one, else the local branch."""
    return f'origin/{target}' if ref_exists(repo, f'origin/{target}') else target


def head_ref(workspace):
    """A ticket's branch as a ref: the local branch, else origin's, else None."""
    if workspace.get('localBranch'):
        return workspace['branch']
    if workspace.get('remoteBranch'):
        return f"origin/{workspace['branch']}"
    return None


def merge_base(repo, a, b):
    return git(repo, 'merge-base', a, b, check=False).strip() or None


def is_valid_branch_name(repo, name):
    return bool(name) and git(repo, 'check-ref-format', '--branch', name, check=False).strip() == name


def uncommitted_files(repo, untracked=True):
    """The changed files, and the untracked ones too unless untracked is False."""
    lines = git(repo, 'status', '--porcelain=v1', f"--untracked-files={'all' if untracked else 'no'}").splitlines()
    return [line[3:] for line in lines if len(line) > 3]


def count_between(repo, base, head):
    """How many commits head has that base doesn't."""
    out = git(repo, 'rev-list', '--count', f'{base}..{head}', check=False).strip()
    return int(out) if out.isdigit() else 0


def commit_all(repo, message):
    """Stages everything (new files too, .gitignore respected) and commits it with the message."""
    git(repo, 'add', '-A')
    git(repo, 'commit', '--quiet', '-m', message, timeout=120)
    return git(repo, 'log', '-1', '--format=%h%x09%s').strip().split('\t', 1)


def commits_between(repo, base, head):
    out = git(repo, 'log', '--format=%h%x09%s', f'{base}..{head}', check=False)
    return [dict(zip(('hash', 'subject'), line.split('\t', 1))) for line in out.splitlines() if '\t' in line]


def commits_not_in(repo, head, *refs):
    """The commits head has that none of refs do, newest first: [{hash, subject}]."""
    out = git(repo, 'log', '--format=%h%x09%s', head, '--not', *refs, check=False)
    return [dict(zip(('hash', 'subject'), line.split('\t', 1))) for line in out.splitlines() if '\t' in line]


def own_commit_at(repo, head, *refs):
    """When (seconds) head's newest commit was made that isn't a merge and that none of refs have; 0 for none."""
    out = git(repo, 'log', '-1', '--no-merges', '--format=%ct', head, '--not', *refs, check=False).strip()
    return int(out) if out.isdigit() else 0


def fetch(repo, *branches):
    git(repo, 'fetch', '--quiet', 'origin', *branches, timeout=NETWORK_TIMEOUT_SECONDS)


def fetch_quietly(repo, *branches):
    try:
        fetch(repo, *branches)
        return None
    except GitError as error:
        return str(error)


def fetch_for_branch(repo, branch, base):
    """Fetches what starting on the branch needs: the base it starts from, and the branch itself when it isn't here.
    Returns whether there's something to start from (the branch, here or on origin, or the base)."""
    target_branch = base[len('origin/'):] if base.startswith('origin/') else None
    fetch_quietly(repo, *([target_branch] if target_branch else []))
    if not ref_exists(repo, f'refs/heads/{branch}'):
        fetch_quietly(repo, branch)
    return ref_exists(repo, f'refs/heads/{branch}') or ref_exists(repo, f'refs/remotes/origin/{branch}') \
        or ref_exists(repo, base)


def switch_branch(repo, branch, base):
    """Checks the branch out in the folder: the local branch, else one tracking origin's, else a new one from base."""
    if ref_exists(repo, f'refs/heads/{branch}'):
        git(repo, 'switch', branch)
    elif ref_exists(repo, f'refs/remotes/origin/{branch}'):
        git(repo, 'switch', '--track', '-c', branch, f'origin/{branch}')
    else:
        git(repo, 'switch', '--no-track', '-c', branch, base)


def push(repo, branch):
    try:
        git(repo, 'push', '--quiet', '-u', 'origin', f'{branch}:{branch}', timeout=NETWORK_TIMEOUT_SECONDS)
    except GitError as error:
        if '[rejected]' in str(error) and ('fetch first' in str(error) or 'non-fast-forward' in str(error)):
            raise PushRejected(f"GitLab has commits on {branch} that aren't here yet. Pull them in, then push.")
        raise


def slug(title):
    return re.sub(r'[^a-z0-9]+', '-', title.lower()).strip('-')


_SHADOWS = {}
_SHADOWS_LOCK = threading.Lock()


def working_tree(repo, biggest=None, name='workbench-snapshot'):
    """The working tree (tracked, staged and untracked files, .gitignore respected) as a tree object, the real index
    never touched. It's built in a shadow index of ours in the git folder, kept between calls so git re-reads only what
    changed (a copy made afresh would hash every untracked file again each time), and seeded again from the real index
    when that changes. `biggest`: untracked files larger than that many bytes are left out. Unreadable files are skipped."""
    git_dir = git(repo, 'rev-parse', '--absolute-git-dir').strip()
    shadow = os.path.join(git_dir, f'{name}.index')
    with _SHADOWS_LOCK:
        lock = _SHADOWS.setdefault(shadow, threading.Lock())
    with lock:
        real_index = os.path.join(git_dir, 'index')
        seed = str(os.stat(real_index).st_mtime_ns) if os.path.exists(real_index) else ''
        seeded = shadow + '.seed'
        if not os.path.exists(shadow) or _read(seeded) != seed:
            if seed:
                shutil.copyfile(real_index, shadow)
            elif os.path.exists(shadow):
                os.remove(shadow)
            with open(seeded, 'w', encoding='utf-8') as file:
                file.write(seed)
        env = {'GIT_INDEX_FILE': shadow}
        big = _big_untracked(repo, biggest) if biggest else []
        spec = '\0'.join(['.', *(f':(exclude,literal){path}' for path in big)]) + '\0'
        git(repo, 'add', '-A', '--ignore-errors', '--pathspec-from-file=-', '--pathspec-file-nul', env=env, timeout=120, input=spec, check=False)
        if big:
            git(repo, 'rm', '--cached', '-q', '--ignore-unmatch', '--pathspec-from-file=-', '--pathspec-file-nul', env=env,
                input=''.join(f':(literal){path}\0' for path in big), check=False)
        return git(repo, 'write-tree', env=env).strip()


def _read(path):
    try:
        with open(path, encoding='utf-8') as file:
            return file.read()
    except OSError:
        return None


def _big_untracked(repo, biggest):
    """Untracked, not ignored files over `biggest` bytes (a dev database, a build), as paths in the repo."""
    names = git(repo, 'ls-files', '--others', '--exclude-standard', '-z', timeout=120).split('\0')
    big = []
    for name in filter(None, names):
        try:
            if os.lstat(os.path.join(repo, name)).st_size > biggest:
                big.append(name)
        except OSError:
            continue
    return big


def keep_tree(repo, tree, ref, message):
    """Stores a tree as a commit under a ref of ours, so git never prunes it."""
    commit = git(repo, 'commit-tree', tree, '-m', message, env=BOT_IDENTITY).strip()
    git(repo, 'update-ref', ref, commit)
    return commit


def diff(repo, base, target):
    text = git(repo, 'diff', '--no-color', '--no-ext-diff', '--no-textconv', RENAMES, '--full-index', WHOLE_FILE_CONTEXT,
               '--src-prefix=a/', '--dst-prefix=b/', base, target, timeout=120)
    return parse_diff(text)


def diff_versions(repo, old_blob, new_blob):
    """The whole-file diff between two versions of one file (blob ids, as a diff's file['version']), parsed like diff():
    its hunks and counts. None when either version can't be compared."""
    if not (BLOB_ID.match(old_blob or '') and BLOB_ID.match(new_blob or '')):
        return None
    try:
        text = git(repo, 'diff', '--no-color', '--no-ext-diff', '--no-textconv', WHOLE_FILE_CONTEXT, old_blob, new_blob)
    except GitError:
        return None
    files = parse_diff(text)
    found = files[0] if files else {'hunks': [], 'additions': 0, 'deletions': 0, 'binary': False}
    return {name: found[name] for name in ('hunks', 'additions', 'deletions', 'binary')}


def merge_blob(repo, ours, base, theirs):
    """One file's version `ours` with the change from `base` to `theirs` applied (blob ids), as a new blob id; None when
    the two touch the same lines."""
    try:
        out = git(repo, 'merge-file', '--object-id', ours, base, theirs).strip()
    except GitError:
        return None
    return out if BLOB_ID.match(out) else None


def empty_blob(repo):
    return git(repo, 'hash-object', '-w', '--stdin').strip()


def commit_before(repo, ref, at_ms):
    """The last commit on ref's first-parent line from before a moment (milliseconds), or None."""
    return git(repo, 'rev-list', '-1', '--first-parent', f'--before=@{int(at_ms) // 1000}', ref, check=False).strip() or None


def changed_names(repo, old, new):
    """The files that differ between two commits or trees: [(status letter, path in old, path in new)], a new or deleted
    file with the same path twice."""
    fields = iter(git(repo, 'diff', '--no-ext-diff', '--name-status', '-z', RENAMES, old, new, timeout=120).split('\0'))
    found = []
    for status in fields:
        if status:
            path = next(fields)
            found.append((status[0], path, next(fields) if status[0] in 'RC' else path))
    return found


def changed_lines(repo, old, new):
    """For each file that differs between two commits or trees: the line numbers in `new` that are new or changed
    (an empty list for a file that was only deleted or has no text lines)."""
    text = git(repo, 'diff', '--no-color', '--no-ext-diff', '--no-textconv', RENAMES, '-U0', '--src-prefix=a/',
               '--dst-prefix=b/', old, new, check=False, timeout=120)
    found = {}
    old_path = path = None
    for line in text.split('\n'):
        if line.startswith('diff --git '):
            old_path = path = None
        elif line.startswith('rename to '):
            # A rename with no edits has no ---/+++ lines: this is all that names its new path.
            path = line[len('rename to '):]
            found.setdefault(path, [])
        elif line.startswith('--- '):
            name = line[4:].rstrip('\t')
            old_path = None if name == '/dev/null' else name[2:]
        elif line.startswith('+++ '):
            name = line[4:].rstrip('\t')
            path = old_path if name == '/dev/null' else name[2:]
            found.setdefault(path, [])
        elif path:
            header = HUNK_HEADER.match(line)
            if header:
                start, count = int(header.group(3)), int(header.group(4) if header.group(4) is not None else 1)
                found[path].extend(range(start, start + count))
    return found


def blob_ids(repo, tree, paths):
    """path -> blob id in a commit or tree, for the paths that are in it."""
    if not paths:
        return {}
    out = git(repo, 'ls-tree', '-r', '-z', '--full-tree', tree, '--', *paths, check=False)
    found = {}
    for entry in out.split('\0'):
        meta, _, path = entry.partition('\t')
        parts = meta.split()
        if len(parts) == 3 and parts[1] == 'blob':
            found[path] = parts[2]
    return found


def pin(repo, ref, object_id):
    """Keeps any object (a blob too) under a ref of ours, so git never prunes it."""
    git(repo, 'update-ref', ref, object_id)


def unpin(repo, ref):
    git(repo, 'update-ref', '-d', ref, check=False)


def rev(repo, ref):
    """The object id a ref or id names, or None."""
    return git(repo, 'rev-parse', '--verify', '--quiet', f'{ref}^{{commit}}', check=False).strip() or None


def parse_diff(text):
    files = []
    file = None
    hunk = None
    old_line = new_line = 0

    for line in text.split('\n'):
        if line.startswith('diff --git '):
            file = {'oldPath': None, 'newPath': None, 'status': 'M', 'binary': False,
                    'additions': 0, 'deletions': 0, 'hunks': [], 'version': None, 'raw': [line]}
            files.append(file)
            hunk = None
            paths = re.match(r'^diff --git a/(.*) b/(.*)$', line)
            if paths:
                file['oldPath'], file['newPath'] = paths.group(1), paths.group(2)
            continue
        if file is None:
            continue
        file['raw'].append(line)

        header = HUNK_HEADER.match(line)
        if header:
            old_line, new_line = int(header.group(1)), int(header.group(3))
            hunk = {'header': line, 'oldStart': old_line, 'newStart': new_line, 'lines': []}
            file['hunks'].append(hunk)
            continue

        if hunk is None:
            read_file_header(file, line)
            continue

        if line.startswith('+'):
            hunk['lines'].append({'type': 'add', 'old': None, 'new': new_line, 'text': line[1:]})
            file['additions'] += 1
            new_line += 1
        elif line.startswith('-'):
            hunk['lines'].append({'type': 'del', 'old': old_line, 'new': None, 'text': line[1:]})
            file['deletions'] += 1
            old_line += 1
        elif line.startswith(' '):
            hunk['lines'].append({'type': 'context', 'old': old_line, 'new': new_line, 'text': line[1:]})
            old_line += 1
            new_line += 1
        elif line.startswith('\\') and hunk['lines']:
            hunk['lines'][-1]['noNewline'] = True

    for file in files:
        raw = '\n'.join(file.pop('raw'))
        file['version'] = file['version'] or hashlib.sha1(raw.encode('utf-8', 'replace')).hexdigest()
        file['path'] = file['newPath'] or file['oldPath']
    return files


def read_file_header(file, line):
    if line.startswith('new file mode'):
        file['status'] = 'A'
    elif line.startswith('deleted file mode'):
        file['status'] = 'D'
    elif line.startswith('index '):
        blobs = re.match(r'^index [0-9a-f]+\.\.([0-9a-f]+)', line)
        if blobs and blobs.group(1).strip('0'):
            file['version'] = blobs.group(1)
    elif line.startswith('rename from '):
        file['oldPath'] = line[len('rename from '):]
        file['status'] = 'R'
    elif line.startswith('rename to '):
        file['newPath'] = line[len('rename to '):]
    elif line.startswith('--- '):
        path = line[4:].rstrip('\t')
        if path == '/dev/null':
            file['oldPath'] = None
            file['status'] = 'A'
        else:
            file['oldPath'] = path[2:]
    elif line.startswith('+++ '):
        path = line[4:].rstrip('\t')
        if path == '/dev/null':
            file['newPath'] = None
            file['status'] = 'D'
        else:
            file['newPath'] = path[2:]
    elif line.startswith('Binary files'):
        file['binary'] = True


def worktree_signature(repo):
    """Changes whenever the checked-out work changes (a commit, a staged or edited file, a new file), from git status
    and each changed file's size and time: far cheaper than building the working tree, so it can be asked often."""
    head = git(repo, 'rev-parse', '--verify', '--quiet', 'HEAD', check=False).strip()
    status = git(repo, 'status', '--porcelain=v1', '-z', '--untracked-files=all')
    stats = []
    for entry in status.split('\0'):
        path = entry[3:] if len(entry) > 3 else ''
        try:
            info = os.stat(os.path.join(repo, path)) if path else None
            stats.append(f'{entry}|{info.st_size}|{info.st_mtime_ns}' if info else entry)
        except OSError:
            stats.append(entry)
    return hashlib.sha1((f'{head}\n' + '\n'.join(stats)).encode('utf-8', 'replace')).hexdigest()


def file_line(repo, ref, path, number):
    """Line `number` (1-based) of a file at a ref, or None when there's no such line."""
    try:
        lines = git(repo, 'show', f'{ref}:{path}').split('\n')
    except GitError:
        return None
    return lines[number - 1] if 0 < number <= len(lines) else None
