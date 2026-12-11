"""Commit messages never name an assistant as their author (rule 19). A person who happens to be called Claude may."""

import re

AUTHOR_LINE = re.compile(r'^\s*(?:co-authored-by|co-author|assisted-by|generated-by)\s*:\s*(.*)$', re.IGNORECASE)
MADE_WITH = re.compile(r'\b(?:generated|made|written|created)\s+(?:with|by)\s+\W*(claude code|claude|gloop|ai)\b(?!\s+[A-Z][a-z])', re.IGNORECASE)
NOT_A_PERSON = re.compile(r'^(?:(claude)(?:\s+(?:code|ai|agent|(?:(?:opus|sonnet|haiku|fable)\b.*)|[\d.]+.*))?|(gloop)|(ai)(?:\s+(?:assistant|agent))?)$', re.IGNORECASE)
NAMES = {'claude': 'Claude', 'gloop': 'Gloop', 'ai': 'AI'}


def named_in(text):
    """'Claude', 'Gloop' or 'AI' when a "Name <address>" is one, else None."""
    name, _, address = text.partition('<')
    if address.strip().rstrip('>').lower().endswith('@anthropic.com'):
        return 'Claude'
    found = NOT_A_PERSON.match(name.strip().strip('"'))
    return NAMES[next(filter(None, found.groups())).lower()] if found else None


def assistant_in(message):
    """Who a message names as an author who isn't a person, or None."""
    for line in message.splitlines():
        author = AUTHOR_LINE.match(line)
        found = named_in(author.group(1)) if author else None
        if found:
            return found
        made = MADE_WITH.search(line)
        if made and (line.lstrip()[:1] in '🤖' or re.match(r'^\W*(generated|made|written|created)\b', line, re.IGNORECASE)):
            return NAMES[made.group(1).split()[0].lower()]
    return None


def refusal(commits):
    """Why these commits ([{id, author, message}]) can't go to GitLab, or None."""
    for commit in commits:
        found = named_in(commit['author']) or assistant_in(commit['message'])
        if found:
            return f"{commit['id'][:7]} names {found} as an author. Ask for it to be reworded."
    return None


def without_assistant(message):
    """A drafted message without such lines."""
    return '\n'.join(line for line in message.splitlines() if not assistant_in(line)).strip()
