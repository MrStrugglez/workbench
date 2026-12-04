"""Chat scopes: the kinds of chat Workbench runs. Each says what its chats are for and what they may change; a chat
keeps its scope's name, so the page can show any chat's scope. A new kind of chat starts as a new entry here.

What a chat is told on top of Claude Code's own prompt comes in parts: what every chat is told, what its scope's chats
are told, and the facts filled in for that one chat (its ticket, the clones). The first two can be rewritten from
Settings or a chat's scope card; rewrites are kept in config.json as `scopeTexts` and used whenever a chat starts."""

import wb_control
import wb_general
import wb_reviews

EVERY = 'every'
EVERY_TOLD = """You are running inside Workbench, a local app where the user works through their GitLab tickets with Claude.
The user reads your replies on its page and answers your permission prompts and questions there; they can't see a
terminal. Keep replies short. When you need a decision, use AskUserQuestion. Write file references in backticks, as
`path/to/file:line`: the page makes them links."""

TICKET_TOLD = """Work on the branch that's checked out and stay on it. Don't commit or push unless asked: the user commits,
pushes and opens the merge request from Workbench.

""" + wb_reviews.HOW_TO_ANSWER

SCOPES = {
    'ticket': {'label': 'Ticket', 'purpose': "Works on one ticket, on the ticket's branch in its own worktree (or in your clone).",
               'access': 'edits', 'accessNote': "Changes files in the ticket's worktree (or your clone), asking as the permission mode says.",
               'runsIn': "The ticket's worktree, or your clone", 'told': TICKET_TOLD,
               'facts': "the ticket's number, title, link, branch and description, and its related tickets and merge requests"},
    'workbench': {'label': 'Workbench', 'purpose': 'Changes Workbench itself.',
                  'access': 'edits', 'accessNote': "Changes Workbench's files, asking as the permission mode says.",
                  'runsIn': 'The Workbench folder', 'told': wb_control.CONTEXT, 'facts': ''},
    'general': {'label': 'Chat', 'purpose': 'Questions and lookups across all your repos, or about anything else.',
                'access': 'asks first', 'accessNote': 'Reads every clone; told to ask you before changing any repo. Each glab call asks you.',
                'runsIn': 'The general chat folder', 'told': wb_general.GUIDANCE,
                'facts': 'the list of local clones and their folders'},
}


def is_known(name):
    return name in SCOPES


def is_editable(part):
    return part == EVERY or part in SCOPES


def name_of(meta):
    """Chats from before scopes were saved have none: those were all ticket chats."""
    return meta.get('scope') or 'ticket'


def default_text(part):
    return EVERY_TOLD if part == EVERY else SCOPES[part]['told']


def text(part, edits):
    return edits[part] if part in edits else default_text(part)


def label(part):
    return 'Every chat' if part == EVERY else f"{SCOPES[part]['label']} chats"


def parts(meta, edits):
    """What one chat is told, part by part. A chat from before the parts were kept apart was given its scope's part and
    its facts together (`context`), as they were when it started."""
    name = name_of(meta)
    found = [{'part': EVERY, 'label': label(EVERY), 'text': text(EVERY, edits), 'edited': EVERY in edits}]
    if 'facts' not in meta and name == 'ticket':
        meta = {**meta, 'facts': meta.get('context') or ''}  # a ticket chat's context was only ever its facts
    if 'facts' in meta:
        found.append({'part': name, 'label': label(name), 'text': text(name, edits), 'edited': name in edits})
        found.append({'part': 'facts', 'label': 'Filled in for this chat', 'text': meta['facts']})
    else:
        found.append({'part': 'started', 'label': 'Given when this chat started', 'text': meta.get('context') or ''})
    return found


def instructions(meta, edits):
    return '\n\n'.join(part['text'] for part in parts(meta, edits) if part['text'])


def describe(meta, edits):
    """One chat's scope as it really is: its kind, the folder it runs in and everything it's told, part by part."""
    name = name_of(meta)
    return {'scope': name, **SCOPES[name], 'folder': meta['cwd'], 'ticket': meta.get('ticket'),
            'mode': meta.get('mode', 'default'), 'parts': parts(meta, edits)}


def catalogue(edits, folders, counts):
    """Every scope for Settings, with what its chats are told now, where they run and how many there are."""
    every = {'part': EVERY, 'label': label(EVERY), 'purpose': "Told to every chat, before its scope's part.",
             'told': text(EVERY, edits), 'edited': EVERY in edits}
    scopes = [{'scope': name, **scope, 'told': text(name, edits), 'edited': name in edits, 'folder': folders.get(name),
               'chats': counts.get(name, 0)} for name, scope in SCOPES.items()]
    return {'every': every, 'scopes': scopes}


def edited(edits, changes):
    """`edits` with `changes` ({part: new text, or None to go back to the default}) made."""
    result = dict(edits)
    for part, new in changes.items():
        if not is_editable(part):
            raise ValueError(f'No such chat scope: {part}')
        if not isinstance(new, str) or new.strip() == default_text(part).strip():
            result.pop(part, None)
        else:
            result[part] = new.strip()
    return result


def redraft_prompt(part, current, note, edits):
    """What Claude is asked, to rewrite one part of what chats are told."""
    if part == EVERY:
        about = "This part is told to every chat, whatever it's for. Each chat's own scope adds its part after it."
        shared = ''
    else:
        scope = SCOPES[part]
        about = f"This part is told to every chat of one kind, {scope['label']}: {scope['purpose']}"
        if scope['facts']:
            about += f" Facts ({scope['facts']}) are added after it for each chat, so leave them out."
        shared = f"\n\nWhat every chat is already told before this part (don't repeat it):\n<shared>\n{text(EVERY, edits)}\n</shared>"
    asked = f"\n\nWhat the user wants changed: {note.strip()}" if note and note.strip() else ''
    return f"""You are improving instructions that Workbench, a local app for working through GitLab tickets with Claude Code,
adds to its chats' system prompt. {about}
Rewrite them to be clear, specific and short: keep every rule that still matters, drop repetition, and keep the
user's wording where it already works. If there are none yet, write a few useful lines for this kind of chat.{asked}{shared}

The current instructions:
<current>
{current.strip() or '(none yet)'}
</current>

Reply with only the new instructions as plain text: no preamble, no explanation, no code fence."""
