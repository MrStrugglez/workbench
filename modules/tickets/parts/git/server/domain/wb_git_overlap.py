"""Whether what comes in would touch uncommitted work (rule 11). Paths are compared as a Mac's disk does: without case, and with é as one
letter or two the same."""

import unicodedata

from wb_git_files import names_of


def on_disk(path):
    return unicodedata.normalize('NFC', path).casefold()


def touching(mine, incoming):
    """The paths of `mine` that are also among `incoming`, or are a folder of one, or are inside one."""
    coming = {on_disk(path) for path in incoming}
    folders = {parent for path in coming for parent in parents(path)}
    return [path for path in mine if on_disk(path) in coming | folders or any(parent in coming for parent in parents(on_disk(path)))]


def parents(path):
    parts = path.split('/')[:-1]
    return ['/'.join(parts[:length + 1]) for length in range(len(parts))]


def overlap(changed, nested, incoming):
    """Your uncommitted files (and folders that are repositories of their own) that the incoming files touch."""
    return touching([*names_of(changed), *(folder.rstrip('/') for folder in nested)], names_of(incoming))


def arriving(incoming):
    """Paths that come in where the last commit has nothing: whatever is on disk there isn't git's."""
    gone = {on_disk(name) for each in incoming for name in ([each['path']] if each['status'] == 'D' else [each['old']] if each['old'] else [])}
    return [each['path'] for each in incoming if each['status'] in 'AR' and not gone.intersection([on_disk(each['path']), *parents(on_disk(each['path']))])]
