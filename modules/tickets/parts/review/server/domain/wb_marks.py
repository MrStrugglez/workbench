"""Files marked reviewed on the ticket's page. A mark remembers the one it replaces, so taking it off brings back what you had
reviewed before. `approved` is {path: {version, at, base, before?}}; `files` are [{path, oldPath, version}]."""


def mark(approved, files, base, now):
    """The marks, with each of these files reviewed as it is."""
    marks = dict(approved)
    for file in files:
        was = take(marks, file)
        before = was if was and was['version'] != file.get('version') else (was or {}).get('before')
        marks[file['path']] = {'version': file.get('version'), 'at': now, 'base': base,
                               **({'before': {name: before.get(name) for name in ('version', 'at', 'base')}} if before else {})}
    return marks


def unmark(approved, files):
    """The marks, with these files as they were before their last one."""
    marks = dict(approved)
    for file in files:
        before = (take(marks, file) or {}).get('before')
        if before:
            marks[file['path']] = before
    return marks


def take(marks, file):
    """Takes a file's mark out, also the one it had under its old name."""
    found = [marks.pop(path, None) for path in (file['path'], file.get('oldPath')) if path]
    return next((each for each in found if each), None)
