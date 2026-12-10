"""What Claude is asked when you press ✍️ on a ticket, and what's taken from the answer (docs/ticket-revamp/specs/ticket.md): a section
again, several at once, Background and Solution from a pasted email, a comment, or a change to a draft. The testing steps have their own
prompt (wb_testing.py). A draft goes beside your text and only you put it on GitLab, so it never says who wrote it."""

import re

from wb_description import cut

CONTEXT_LIMIT = 8000
COMMENTS_SHOWN = 12
RULES = """\
Write plainly and briefly, in the language the ticket is in, for a developer and a tester who know the product. Keep every fact, name,
number, link, image and code block that matters, exactly as written. Never invent a fact, a cause, a screen or a decision: what isn't
known stays out. Don't mention that this is a draft or a rewrite, how it was written, or any assistant or AI. Use GitLab's Markdown;
inside a section use ### or bold for smaller headings, never # or ##."""
ANSWER_ONLY = 'Reply with {} only: nothing before or after it, and no code fence around it.'

FENCED = re.compile(r'^\s*```(?:markdown|md)?[ \t]*\n(.*)\n```\s*$', re.DOTALL)
CREDIT = re.compile(r'^\W*(?:co-authored-by:|(?:generated|written|drafted|created) (?:with|by) .*\b(?:claude|anthropic)\b).*$\n?', re.IGNORECASE | re.MULTILINE)
PART = re.compile(r'^=== (\d+) ===[ \t]*$', re.MULTILINE)
UPLOAD = re.compile(r'!?\[[^\]]*\]\([^)\s]*/uploads/[^)]*\)(?:\{[^}]*\})?')


# Asking

def about(ticket, description):
    """The ticket as every prompt gives it. `description`: as it's on the page now."""
    labels = ', '.join(ticket['labels']) or '(none)'
    text = description if len(description) <= CONTEXT_LIMIT else description[:CONTEXT_LIMIT] + '\n… (cut short)'
    return f"The ticket: #{ticket['iid']} {ticket['title']} ({ticket['project']})\nLabels: {labels}\nIts whole description:\n{text or '(none)'}\n\n"


def sections_prompt(ticket, description, sections):
    """Each of these sections again, numbered."""
    asked = '\n\n'.join(f"=== {n} ===\nHeading: {section['heading'] or '(none)'}\n{section['body'] or '(nothing yet: write it from the rest of the ticket)'}"
                        for n, section in enumerate(sections, 1))
    return (f'Rewrite {"this section" if len(sections) == 1 else "these sections"} of a GitLab ticket\'s description so they are clear and complete, each about what its '
            f'heading says.\n\n{RULES}\n\n{about(ticket, description)}Write again:\n\n{asked}\n\n'
            'Reply with each section\'s new text under its line "=== 1 ===", "=== 2 ===" and so on, without its heading, and with nothing else.')


def email_prompt(ticket, email):
    return ('This GitLab ticket is a pasted email. Write a clear description from it, with two sections:\n'
            '## Background\nWhat is wrong or wanted, for whom, why, and by when.\n## Solution\nWhat has to be done, as far as the email says or plainly follows from it; short bullets.\n\n'
            f'{RULES}\nLeave out greetings, signatures, disclaimers and tracking links. If pictures did not come through, say so in Background. '
            f'The only ## headings are those two.\n\n{about(ticket, "")}The email:\n{email}\n\n' + ANSWER_ONLY.format('the two sections'))


def change_prompt(ticket, description, heading, draft, wish):
    return (f'Change this draft of the section "{heading}" of a GitLab ticket as I ask. Change only what that needs, and keep its form.\n\n{RULES}\n\n'
            f'{about(ticket, description)}The draft:\n{draft}\n\nWhat I ask: {wish}\n\n' + ANSWER_ONLY.format("the section's new text, without its heading,"))


def comment_prompt(ticket, description, comments, commits):
    said = '\n\n'.join(f"{each['who']}{' (me)' if each['mine'] else ''}: {each['text']}" for each in comments[-COMMENTS_SHOWN:]) or '(none yet)'
    work = 'Commits on its branch:\n' + '\n'.join(f'- {subject}' for subject in commits) + '\n\n' if commits else ''
    return ('Write my next comment on this GitLab ticket, as me. If a colleague asked something nobody answered, answer it as far as the ticket and the commits do. '
            f'Otherwise say in a sentence or two where the work is. At most 80 words, no greeting, no heading.\n\n{RULES}\n\n'
            f'{about(ticket, description)}The comments so far, oldest first:\n{said}\n\n{work}' + ANSWER_ONLY.format('the comment'))


# Reading the answer

def words(reply):
    """The text of an answer, without a fence round it or a word on who wrote it."""
    fenced = FENCED.match(reply)
    return CREDIT.sub('', fenced.group(1) if fenced else reply).strip()


def sections_from(reply, sections):
    """{ key: new text } of the sections the answer has."""
    parts = PART.split(words(reply))
    if len(parts) == 1:
        texts = {1: parts[0]} if len(sections) == 1 else {}
    else:
        texts = {int(number): text for number, text in zip(parts[1::2], parts[2::2])}
    found = {section['key']: section_text(texts.get(n, ''), section) for n, section in enumerate(sections, 1)}
    return {key: text for key, text in found.items() if text}


def section_text(text, section):
    """A section's new text: without the heading, should the answer repeat it, and with every upload the old one had."""
    found = cut(text.strip())
    if len(found) == 1 and found[0]['heading'].lower() == section['heading'].lower():
        text = found[0]['body']
    return with_uploads(text.strip(), section['body'])


def with_uploads(text, before):
    """Pictures and files are links nobody can write again, so those the draft left out go under it."""
    missing = [link for link in dict.fromkeys(UPLOAD.findall(before)) if re.search(r'\(([^)\s]*)', link).group(1) not in text]
    return '\n\n'.join([text, *missing]) if text and missing else text


def email_sections(reply):
    """[(heading, text)] of the description written from an email, or [] when the answer isn't one."""
    found = [(section['heading'], section['body']) for section in cut(words(reply)) if section['heading'] and section['body']]
    return found if any(heading.lower() == 'background' for heading, _ in found) else []


def steps_body(steps):
    """The testing steps as a section's text: without their heading."""
    first, _, rest = words(steps).partition('\n')
    return rest.strip() if first.startswith('## ') else words(steps)
