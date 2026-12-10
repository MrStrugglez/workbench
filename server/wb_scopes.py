"""Chat scopes: the kinds of chat Workbench runs. Each says what its chats are for and what they may change; a chat
keeps its scope's name, so the page can show any chat's scope. Core has the Workbench chat; other kinds come from
the chat.scopes slot, set here at start-up with register().

What a chat is told on top of Claude Code's own prompt comes in parts: what every chat is told, what its scope's chats
are told, and the facts filled in for that one chat (its ticket, the clones). The first two can be rewritten from
Settings or a chat's scope card; rewrites are kept in config.json as `scopeTexts` and used whenever a chat starts."""

import wb_control

EVERY = 'every'
EVERY_TOLD = """You are running inside Workbench, a local app where the user works through their GitLab tickets with Claude.
The user reads your replies on its page and answers your permission prompts and questions there; they can't see a
terminal. Keep replies short. When you need a decision, use AskUserQuestion. Write file references in backticks, as
`path/to/file:line`: the page makes them links."""

# What Settings and a chat's scope card show of a scope. A scope may also have `folder()` (where its new chats start),
# `check_send(chat)` (raises when its chat can't take a message now), `gitlab`: 'kept' (no glab at all), 'asks'
# (each glab call asks you) or 'mrs' (reads and MR work go through, the rest asks; wb_chats), `claimsFolder`: agents started outside Workbench in its folder count as its chats, and `plugins`: Claude Code
# plugin folders its chats load, for what only those chats can run.
SHOWN = ('label', 'purpose', 'access', 'accessNote', 'runsIn', 'told', 'facts')
CORE = {
    'workbench': {'label': 'Workbench', 'purpose': 'Changes Workbench itself.',
                  'access': 'edits', 'accessNote': "Changes Workbench's files, asking as the permission mode says.",
                  'runsIn': 'The Workbench folder', 'told': wb_control.CONTEXT, 'facts': '',
                  'folder': lambda: wb_control.ROOT},
}
# The kinds of chat: core's, then those the chat.scopes slot brings (register), each with what chat.told adds to it.
SCOPES = dict(CORE)
# Chats from before scopes were saved have none: those were all ticket chats.
UNSCOPED = 'ticket'


def register(scopes, told):
    """Sets the kinds of chat to core's plus `scopes` ({name: spec}), with `told` ({name: [more words]}) added to
    what each one's chats are told."""
    SCOPES.clear()
    SCOPES.update(CORE)
    SCOPES.update(scopes)
    for name, more in told.items():
        if name in SCOPES:
            SCOPES[name] = {**SCOPES[name], 'told': '\n\n'.join([SCOPES[name]['told'], *more])}


def spec(name):
    """A scope's spec; a chat of a kind that's gone (its module is off) gets a stand-in, so it can still be shown."""
    return SCOPES.get(name) or {'label': name.capitalize(), 'purpose': 'From a module that is off.', 'access': 'off',
                                'accessNote': "Its module is off, so this chat can't carry on.", 'runsIn': '',
                                'told': '', 'facts': ''}


def shown(name):
    return {key: spec(name).get(key, '') for key in SHOWN}


def claimed_folders():
    """{folder: scope name} for the kinds of chat that claim the agents started in their folder."""
    return {scope['folder']().rstrip('/'): name for name, scope in SCOPES.items() if scope.get('claimsFolder') and 'folder' in scope}


def is_known(name):
    return name in SCOPES


def is_editable(part):
    return part == EVERY or part in SCOPES


def name_of(meta):
    return meta.get('scope') or UNSCOPED


def default_text(part):
    return EVERY_TOLD if part == EVERY else spec(part)['told']


def text(part, edits):
    return edits[part] if part in edits else default_text(part)


def label(part):
    return 'Every chat' if part == EVERY else f"{spec(part)['label']} chats"


def parts(meta, edits):
    """What one chat is told, part by part. A chat from before the parts were kept apart was given its scope's part and
    its facts together (`context`), as they were when it started."""
    name = name_of(meta)
    found = [{'part': EVERY, 'label': label(EVERY), 'text': text(EVERY, edits), 'edited': EVERY in edits}]
    if 'facts' not in meta and name == UNSCOPED:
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
    return {'scope': name, **shown(name), 'folder': meta['cwd'], 'ticket': meta.get('ticket'),
            'mode': meta.get('mode', 'default'), 'parts': parts(meta, edits)}


def catalogue(edits, counts):
    """Every scope for Settings, with what its chats are told now, where they run and how many there are."""
    every = {'part': EVERY, 'label': label(EVERY), 'purpose': "Told to every chat, before its scope's part.",
             'told': text(EVERY, edits), 'edited': EVERY in edits}
    scopes = [{'scope': name, **shown(name), 'told': text(name, edits), 'edited': name in edits,
               'folder': scope['folder']() if 'folder' in scope else None, 'chats': counts.get(name, 0)}
              for name, scope in SCOPES.items()]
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
        scope = spec(part)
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
