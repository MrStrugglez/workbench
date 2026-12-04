"""The skills you can run in a ticket's chat: the repo's own (.claude/skills/<name>/SKILL.md) and your personal ones
(~/.claude/skills). Read fresh each time, so a skill added to the repo shows up without changing Workbench.
A skill whose frontmatter says `user-invocable: false` is left out: only Claude can use it."""

import os
import re

PERSONAL = os.path.expanduser('~/.claude/skills')
FRONTMATTER = re.compile(r'^---\s*\n(.*?)\n---', re.DOTALL)
FIELD = re.compile(r'^([A-Za-z][\w-]*)\s*:\s*(.*)$')


def _unquote(value):
    value = value.strip()
    if len(value) >= 2 and value[0] == value[-1] and value[0] in '\'"':
        value = value[1:-1]
        value = value.replace("''", "'") if value and '\'' in value else value
    return value


def parse(path):
    try:
        with open(path, encoding='utf-8', errors='replace') as file:
            text = file.read(20000)
    except OSError:
        return None
    match = FRONTMATTER.match(text)
    if not match:
        return None
    fields = {}
    for line in match.group(1).splitlines():
        field = FIELD.match(line)
        if field:
            fields[field.group(1).lower()] = _unquote(field.group(2))
    name = fields.get('name') or os.path.basename(os.path.dirname(path))
    if fields.get('user-invocable', '').lower() == 'false' or not re.match(r'^[\w:-]+$', name):
        return None
    return {'name': name, 'description': fields.get('description', ''), 'argumentHint': fields.get('argument-hint', '')}


def skills_for(repo):
    found = {}
    for folder, source in ((os.path.join(repo, '.claude', 'skills'), 'repo'), (PERSONAL, 'personal')):
        try:
            names = sorted(os.listdir(folder))
        except OSError:
            continue
        for name in names:
            skill = parse(os.path.join(folder, name, 'SKILL.md'))
            if skill and skill['name'] not in found:
                found[skill['name']] = {**skill, 'source': source}
    return sorted(found.values(), key=lambda s: (s['source'] != 'repo', s['name']))
