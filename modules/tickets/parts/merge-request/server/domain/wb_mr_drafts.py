"""A merge request's title and description, written from its changes: what's asked, and the text of the answer. Nothing that goes to GitLab
says who wrote it."""

import re

FENCED = re.compile(r'^\s*```[a-z]*\n(.*)\n```\s*$', re.DOTALL | re.IGNORECASE)
MAKERS = r'(?:claude|anthropic|gloop|copilot|chatgpt|an ai|ai)'
CREDIT = re.compile(rf'^\W*(?:co-authored-by:.*\b{MAKERS}\b|(?:generated|written|drafted|created|made) (?:with|by) .*\b{MAKERS}\b).*$\n?', re.IGNORECASE | re.MULTILINE)
TITLE = re.compile(r'^\s*(?:\*\*)?title(?:\*\*)?:(?:\*\*)?\s*(.+?)\s*$', re.IGNORECASE)


def prompt(ticket, mr, changes):
    """`mr`: {title, description} as they are on the page now. `changes`: see MrDesk.changes."""
    return (
        'Write the title and the description of a GitLab merge request.\n\n'
        f"The project's format and rules for the description; follow them exactly:\n\n{changes['format']}\n\n"
        f"The ticket: #{ticket['iid']} {ticket['title']} ({ticket['project']}).\n\n"
        f"The title now: {mr['title']}\nThe description now:\n{mr['description'] or '(none)'}\n\n"
        'Keep what is right in them, and keep their links and images. Put right what the changes no longer bear out, and add what a reviewer should know.\n'
        'The title says in at most 72 characters what changes for a user of the project, without "Draft:" and without a full stop.\n\n'
        'Commits:\n' + '\n'.join(f'- {subject}' for subject in changes['commits']) + f"\n\nChanged files:\n{changes['files']}\n\nThe diff:\n{changes['patch']}\n\n"
        'Say nothing about who or what wrote the text or the code.\n'
        'Reply with exactly this and nothing else, without a code fence:\nTitle: <the title>\n\n<the description>')


def draft_from(reply, title):
    """{title, description} of the answer, the title as it was where the answer has none; None when it has no description."""
    fenced = FENCED.match(reply)
    text = uncredited(fenced.group(1) if fenced else reply).strip()
    first, _, rest = text.partition('\n')
    found = TITLE.match(first)
    description = (rest if found else text).strip()
    return {'title': found.group(1).strip('`"* ') if found else title, 'description': description} if description else None


def uncredited(text):
    """Without lines that credit a tool."""
    return CREDIT.sub('', text or '')
