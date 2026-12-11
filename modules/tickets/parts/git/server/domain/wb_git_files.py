"""Reading what git lists, and which of the changed files go into a commit. A changed file is {path, old (its name before a rename, else
None), status (A, M, D or R), mode, blob, oldMode, oldBlob}; a mode of 000000 is no file."""

NO_FILE = '000000'
LINK, SUBMODULE, EXECUTABLE = '120000', '160000', '100755'


class NotPossible(ValueError):
    """What was asked can't be done, in words for the user."""


def read_status(text):
    """`git status --porcelain=v2 -z --no-renames --untracked-files=all`: (paths that may differ from the last commit, folders that are a git
    repository of their own and not this one's). Those are never part of this one's files."""
    paths, nested, out = sorted_status(text)
    return list(dict.fromkeys(paths + out)), nested


def sorted_status(text):
    """(paths to take from the disk, folders that are a repository of their own, paths taken out of git): a path deleted in the index stays
    out, whatever is on disk there now, unless git also lists it as new (then it's a new file)."""
    paths, nested, out = [], [], []
    for entry in text.split('\0'):
        kind = entry[:1]
        if kind == '?':
            (nested if entry.endswith('/') else paths).append(entry[2:])
        elif kind == '1' and entry[2] == 'D':
            out.append(entry.split(' ', 8)[-1])
        elif kind in ('1', 'u'):
            paths.append(entry.split(' ', 8 if kind == '1' else 10)[-1])
    return paths, nested, out


def read_changes(text):
    """`git diff-tree -r -z --raw`: the changed files."""
    fields = iter(text.split('\0'))
    found = []
    for head in fields:
        if not head.startswith(':'):
            continue
        old_mode, mode, old_blob, blob, letter = head[1:].split(' ')
        first = next(fields)
        renamed = letter[0] in 'RC'
        status = {'T': 'M', 'C': 'A'}.get(letter[0], letter[0])
        found.append({'path': next(fields) if renamed else first, 'old': first if letter[0] == 'R' else None, 'status': status,
                      'mode': mode, 'blob': blob, 'oldMode': old_mode, 'oldBlob': old_blob})
    return found


def names_of(files):
    """Every path these files have or had."""
    return list(dict.fromkeys(name for each in files for name in (each['old'], each['path']) if name))


def chosen(files, ticked):
    """The ticked ones of the files that were shown."""
    known = {each['path']: each for each in files}
    if not ticked:
        raise NotPossible('Tick a file first.')
    if set(ticked) - set(known):
        raise NotPossible('The files changed since you looked. Look again.')
    picked = [each for each in files if each['path'] in set(ticked)]
    require_whole(files, picked)
    return picked


def require_whole(files, picked):
    """A file that became a folder (or a folder that became a file) only goes as a whole: git can't have both."""
    gone = {name for each in files for name in ([each['path']] if each['status'] == 'D' else [each['old']] if each['old'] else [])}
    going = set(names_of(picked))
    for path in (each['path'] for each in picked if each['status'] != 'D'):
        blocked = next((name for name in gone - going if path.startswith(f'{name}/') or name.startswith(f'{path}/')), None)
        if blocked:
            raise NotPossible(f'{path} takes the place of {blocked}. Tick both, or neither.')


def index_lines(files):
    """What makes an index hold these files as shown, for `git update-index -z --index-info`: what goes first, then what comes."""
    none = '0' * 40
    gone = [each['path'] for each in files if each['status'] == 'D'] + [each['old'] for each in files if each['old']]
    return [f'0 {none}\t{path}' for path in gone] + [f"{each['mode']} {each['blob']}\t{each['path']}" for each in files if each['status'] != 'D']


def as_it_is(files):
    """{path: (mode, blob), or None when it's gone}: to tell whether uncommitted files are still the same."""
    now = {each['old']: None for each in files if each['old']}
    return {**now, **{each['path']: None if each['status'] == 'D' else (each['mode'], each['blob']) for each in files}}
