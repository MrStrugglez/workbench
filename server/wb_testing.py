"""Testing steps for a ticket: the prompt Claude drafts them from (a short checklist a tester can follow without
reading code), and the Testing section they live in at the end of the ticket's description. Saving again replaces
that section, so a ticket only ever has one checklist."""

import re

START = '<!-- workbench:testing -->'
END = '<!-- /workbench:testing -->'
MARKED = re.compile(re.escape(START) + r'.*?' + re.escape(END) + r'\s*', re.DOTALL)
# A Testing section written by hand before Workbench marked its own: from its heading to the next heading at its level
# or above, skipping lines inside code fences.
UNMARKED_HEADING = re.compile(r'## Testing(?: steps)?[ \t]*$', re.IGNORECASE)
SECTION_END = re.compile(r'#{1,2} ')
FENCE = re.compile(r'[ \t]*(```|~~~)')

PATCH_LIMIT = 150000
# Files whose changes a tester can't see, which would crowd the real ones out of the diff Claude drafts from.
NOISE = re.compile(r'(^|/)(AGENTS\.md|CLAUDE\.md|PICKS\.md|\.claude/|[^/]*\.lock$|package-lock\.json$|[^/]*\.g\.dart$|'
                   r'[^/]*\.freezed\.dart$|[^/]*\.postman_collection\.json$)')
# Files that help less than the code itself, so they go last and are the first left out.
LATER = re.compile(r'(^|/)(test|tests|docs)/|_test\.\w+$|Tests?\.cs$|\.md$')

FORMAT = """\
## Testing
**Needs:** <accounts or test data a check depends on; leave this line out if none>

### <platforms these checks are for, e.g. Android, iOS and Windows>
- [ ] <action> → <what the tester should see>
- [ ] …

**Edge cases**
- [ ] <action> → <what should happen>

### <another platform group, only if some checks apply to fewer platforms, e.g. Windows>
- [ ] <action> → <what the tester should see>"""

RULES = """\
Who it's for: a tester who uses the product and never reads code. Name screens, buttons and messages as the user \
sees them, never files, functions, classes or other code terms. For an API-only change, the tester calls the API \
with the tool the ticket names; then endpoints, request bodies and status codes are fine.

Platforms: group the checks under one heading per set of platforms they apply to. Decide each check's platforms \
from where its code changed: code every platform shares (most screens and logic) means all of the ticket's \
platform labels (Android, iOS, Windows); code for one platform (a Windows runner, an iOS-only branch) means just \
that one. A check that needs a wide window (a dialog or side panel shown from medium width up), a physical \
keyboard (shortcuts, Enter, Esc) or a mouse (right-click, hover) goes under Windows, even when the screen's code \
is shared; a check of the narrow layout goes under Android and iOS. Shared \
checks come first. Use as few groups as the checks need: one heading when every check applies everywhere. An \
API-only change, or one for a single platform, has one heading naming it ("API", "Android"). Headings name \
platforms and nothing else. Each group has its own **Edge cases** label after its checks when it has any; never \
tag a check with a platform in brackets.

Where to test is the ticket's business, not the checklist's: never name an environment (staging, live, a build) \
or a device in a check, and don't repeat the platform inside a check its heading already gives. Checks say what \
to do and what to see.

What to test: every behaviour this change makes different for a user, and nothing else.
- Work out what changed from the diff and the merge request; the ticket says why. Include one check of the exact \
situation a fix is for.
- If the ticket already has testing notes ("How to test" or similar), keep each of their checks that tests this \
change, in this format, then add what the changes do that they miss. Drop their checks of things the diff \
didn't change, and anything only a developer does (pipelines, builds, local runs).
- Quote labels, messages and numbers only when the diff or ticket shows them. Otherwise describe the control \
("the search button"). Never invent screens, accounts, books or behaviour.
- Never name a specific book, in a check or in Needs: say what kind it is when that matters ("an EPUB book", "a \
PDF book with notes"), else just "a book". Name one only when the ticket is about that book.

Each box:
- One action and one result a tester can see at normal speed and call pass or fail: exact text, what appears or \
disappears, a count. Never "works", "looks right", "as before" or "smooth": say what the tester should see. \
Never a result the tester can't observe ("no email is sent", a value only the code knows). When \
the old behaviour helps, say it: "opens at normal size (it used to open zoomed out)".
- Fold getting there into the action: "In Settings → Display, turn on Dark mode → …", not a box for opening \
Settings. When one box's result is what the next box acts on (the email arrives, then you open its link), make \
them one box.
- When several kinds or controls share one change (underline, strikethrough and squiggle; Alt+F4 and the X \
button), test one and leave the others out, unless one could break on its own; then it gets its own box. Never mention \
them in passing, as in "(the X button works the same way)".
- Each box starts where the box before it left off: don't use a screen or dialog an earlier box closed.
- Main behaviour goes in the steps, in the order a tester would do them. Edge cases are only cases a tester can \
set up that this change could get wrong (bad input, no connection, a narrow window): never core behaviour, never \
a repeat of a step, never generic stress like "tap it quickly many times". At most 3; leave Edge cases out if \
there are none.
- Put setup in the Needs line: the accounts and test data a check uses (an account of a certain kind, a book, an \
annotation saved before this change). Every account and item a box uses must be there. No devices, installs, \
environments or other tickets: the ticket says where and when to test. Nothing the tester can't arrange, nothing \
that isn't needed to test, and don't point to the ticket itself. Leave the line out if there's nothing.

As short as the change allows: a one-line fix may need 1 or 2 boxes, a big feature 10 to 15. Never pad."""

CHECK = """\
Before you answer, check every box against these, and cut or merge any box that:
1. is implied by another box (opening a screen another box uses, a result the next box acts on);
2. checks something that happens by itself, or that the tester did anyway to reach another box;
3. repeats another box's check with a trivial variation (again, another book, a sibling control, a third time);
4. checks something this change didn't touch (code that only moved, behaviour that was already so), even if \
the ticket's own notes list it;
5. a tester can't do, can't see at normal speed, or can't call pass or fail;
6. isn't supported by the diff, the merge request or the ticket.
Then look for any changed behaviour no box covers, and add it. Then check no box has two actions or two arrows."""


def prompt(ticket, mr_description, commits, patch):
    """What Claude is asked, from the ticket, its MR's description and the branch's changes (see `trimmed_patch`)."""
    return (
        'Write the testing steps for this GitLab ticket: the checklist testers follow to check the work. Format:'
        f'\n\n{FORMAT}\n\n{RULES}\n\n{CHECK}\n\n'
        f"The ticket: #{ticket['iid']} {ticket['title']} ({ticket['project']})\n"
        f"Its labels: {', '.join(_label_names(ticket)) or '(none)'}\n"
        f"Its description:\n{ticket['description'] or '(none)'}\n\n"
        + (f'The merge request description:\n{mr_description}\n\n' if mr_description else '')
        + ('Commits:\n' + '\n'.join(f'- {subject}' for subject in commits) + '\n\n' if commits else '')
        + (f'The changes:\n{patch}\n\n' if patch else 'There are no code changes yet: go by the ticket alone.\n\n')
        + 'Reply with the section only, starting with "## Testing": no preamble, no notes on your checks and no code '
          'fence around it.'
    )


def _label_names(ticket):
    return [label['name'] if isinstance(label, dict) else label for label in ticket.get('labels') or []]


def trimmed_patch(patch, limit=PATCH_LIMIT):
    """The branch's diff for drafting from: no files a tester can't see the effect of, code before tests and docs,
    and only whole files up to the limit, naming the ones left out."""
    files = [part for part in re.split(r'(?m)^(?=diff --git )', patch) if part.strip()]
    kept = sorted((f for f in files if not NOISE.search(_path(f))), key=lambda f: bool(LATER.search(_path(f))))
    shown, left, size = [], [], 0
    for file in kept:
        if size + len(file) <= limit:
            shown.append(file)
            size += len(file)
        else:
            left.append(_path(file))
    return ''.join(shown) + (f"\n… left out to save space: {', '.join(left)}\n" if left else '')


def _path(file_diff):
    return file_diff.split('\n', 1)[0].rsplit(' b/', 1)[-1]


def section(reply):
    """The Testing section from Claude's reply, or None when the reply isn't one (an error, a refusal)."""
    start = reply.find('## Testing')
    return reply[start:].strip() if start >= 0 and '- [ ]' in reply[start:] else None


def _normalised(description):
    return (description or '').replace('\r\n', '\n')


def _unmarked_span(description):
    """(start, end) of a hand-written Testing section in the description, or None."""
    lines = description.splitlines(keepends=True)
    offset, start, fenced = 0, None, False
    for line in lines:
        if FENCE.match(line):
            fenced = not fenced
        elif not fenced and start is None and UNMARKED_HEADING.match(line.rstrip('\n')):
            start = offset
        elif not fenced and start is not None and SECTION_END.match(line):
            return start, offset
        offset += len(line)
    return (start, offset) if start is not None else None


def _section_span(description):
    """(start, end) of the description's Testing section, marked or hand-written, or None."""
    found = MARKED.search(description)
    return found.span() if found else _unmarked_span(description)


def current(description):
    """The Testing section the description has now, without its markers, or ''."""
    description = _normalised(description)
    span = _section_span(description)
    return description[span[0]:span[1]].replace(START, '').replace(END, '').strip() if span else ''


def without_steps(description):
    """The description with no Testing section, for drafting new steps from."""
    description = _normalised(description)
    span = _section_span(description)
    return (description[:span[0]] + description[span[1]:] if span else description).strip()


def with_steps(description, steps):
    """The description with its Testing section replaced by `steps`, or `steps` added at the end."""
    section = f'{START}\n{_normalised(steps).strip()}\n{END}'
    description = _normalised(description)
    span = _section_span(description)
    if span:
        return (description[:span[0]] + section + '\n\n' + description[span[1]:]).rstrip() + '\n'
    return (description.rstrip() + '\n\n' if description.strip() else '') + section + '\n'
