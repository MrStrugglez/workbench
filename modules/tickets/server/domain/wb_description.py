"""A ticket's description cut into the sections the page shows, and put together again (docs/ticket-revamp/specs/ticket.md, rules 4 to 6).

A section is { key, kind, heading, level, open, body, close }. `body` is what you read and edit; `open` (the heading's line) and `close`
(the blank lines after it) are kept as they came, so joined() gives back exactly the text that was cut. Kinds:
  section   starts at a # or ## heading; text before the first heading, or a description without any, has the heading ''
  testing   the testing steps, with their markers in open and close
  fold      a <details> block by itself, its summary as the heading (the email a description was written from)"""

import re

START, END = '<!-- workbench:testing -->', '<!-- /workbench:testing -->'
TESTING = 'Testing'
EMAIL = 'Original email'

LINE = re.compile(r'[^\n]*\n|[^\n]+')
HEADING = re.compile(r' {0,3}(#{1,2})[ \t]+(.*?)(?:[ \t]+#+)?[ \t\r]*\n?$')
FENCE = re.compile(r'[ \t]*(`{3,}(?=[^`]*$)|~{3,})')
DETAILS = re.compile(r'<(/?)details\b', re.IGNORECASE)
TESTING_HEADING = re.compile(r'testing(?: steps)?$', re.IGNORECASE)
MARKED = re.compile(re.escape(START) + r'.*?' + re.escape(END) + r'\s*', re.DOTALL)
FOLD = re.compile(r'\s*<details\b[^>]*>\s*<summary>(.*?)</summary>', re.DOTALL | re.IGNORECASE)
BLANK_LINES = re.compile(r'(?:[ \t\r]*\n)*')
MAIL = re.compile(r'^\W*(?:From|Sent|To|Subject)\W*:.*\S|^On .+ wrote:\s*$|^-+ ?(?:Forwarded|Original) message ?-+|\[cid:|safelinks\.', re.IGNORECASE | re.MULTILINE)
MAIL_TITLE = re.compile(r'(?:fwd?|re):', re.IGNORECASE)


# Cutting

def cut(text):
    """The sections of a description, at least one."""
    found = []
    marked = MARKED.search(text)
    if marked:
        before, after = text[:marked.start()], text[marked.end():]
        found = (pieces(before) if before else []) + [testing_section(marked.group())] + (pieces(after) if after else [])
    else:
        found = pieces(text)
    return with_keys(found)


def pieces(text):
    starts = [0, *(at for at in heading_places(text) if at)]
    return [piece(text[start:end]) for start, end in zip(starts, [*starts[1:], len(text)])]


def heading_places(text):
    """Where a section starts: at a heading's line, but not inside code, a comment or a <details> block."""
    places, offset, fence, comment, details = [], 0, None, False, 0
    for line in LINE.findall(text):
        mark = FENCE.match(line)
        if comment:
            comment = '-->' not in line
        elif fence:
            if mark and mark.group(1)[0] == fence[0] and len(mark.group(1)) >= len(fence) and not line[mark.end():].strip():
                fence = None
        elif mark:
            fence = mark.group(1)
        elif line.lstrip().startswith('<!--'):
            comment = '-->' not in line
        else:
            if not details and (is_heading(line) or is_kept_email(line, text, offset)):
                places.append(offset)
            details = depth(details, line, text[offset + len(line):])
        offset += len(line)
    return places


def is_heading(line):
    found = HEADING.match(line)
    return bool(found and found.group(2))


def is_kept_email(line, text, offset):
    """The email under the description it became, which isn't part of the section above it."""
    fold = FOLD.match(text, offset) if line.startswith('<details') else None
    return bool(fold) and fold.group(1).strip() == EMAIL


def depth(details, line, rest):
    """How many <details> are open after this line; one that's never closed isn't counted."""
    for closing in DETAILS.findall(line):
        if closing:
            details = max(0, details - 1)
        elif details or re.search(r'</details', line + rest, re.IGNORECASE):
            details += 1
    return details


def piece(text):
    first = LINE.match(text)
    heading = first and HEADING.match(first.group())
    if heading and heading.group(2):
        name = heading.group(2)
        kind = 'testing' if TESTING_HEADING.match(name) and len(heading.group(1)) == 2 else 'section'
        return parted(text, first.end(), kind, name, len(heading.group(1)))
    fold = FOLD.match(text)
    if fold and text.rstrip().lower().endswith('</details>'):
        return parted(text, 0, 'fold', ' '.join(fold.group(1).split()), 0)
    return parted(text, 0, 'section', '', 0)


def testing_section(text):
    inside = len(START) + BLANK_LINES.match(text[len(START):]).end()
    first = LINE.match(text[inside:])
    heading = first and HEADING.match(first.group())
    start = inside + first.end() if heading and heading.group(2) else inside
    found = parted(text[:text.rindex(END)], min(start, text.rindex(END)), 'testing', heading.group(2) if heading and heading.group(2) else TESTING, 2)
    return {**found, 'close': found['close'] + text[text.rindex(END):]}


def parted(text, start, kind, heading, level):
    start += BLANK_LINES.match(text[start:]).end()
    end = start + len(text[start:].rstrip())
    return {'kind': kind, 'heading': heading, 'level': level, 'open': text[:start], 'body': text[start:end], 'close': text[end:]}


def with_keys(sections):
    """Each with a key of its own: its kind and heading, counted where a heading comes twice."""
    seen, found = {}, []
    for section in sections:
        name = name_of(section)
        seen[name] = seen.get(name, 0) + 1
        found.append({'key': f'{name} {seen[name]}', **section})
    return found


def name_of(section):
    return 'testing' if section['kind'] == 'testing' else f"{section['kind']}:{' '.join(section['heading'].lower().split())}"


# Joining

def joined(sections):
    return ''.join(section['open'] + section['body'] + section['close'] for section in sections)


def plain(text):
    return text.replace('\r\n', '\n')


def put_together(sections, before, newline):
    """The description of sections some of which you changed. `before`: how it was cut. What's as it was keeps its exact text; a changed
    or new section gets this description's kind of line ends, and the blank lines it needs round it."""
    was = {section['key']: section for section in before}
    follows = {section['key']: before[n - 1]['key'] for n, section in enumerate(before) if n}
    text, last = '', None  # the section before this one, when its text is as it was
    for section in sections:
        old = was.get(section['key'])
        if is_empty_testing(section, old):
            continue
        in_place = last and follows.get(section['key']) == last
        same = is_same(section, old)
        text = (text if in_place else with_blank_line(text, newline)) + joined([old if same else fit(section, newline)])
        last = section['key'] if same else None
    return text


def is_same(section, was):
    return bool(was) and plain(section['open']) == plain(was['open']) and plain(section['body']) == plain(was['body'])


def is_empty_testing(section, was):
    """Testing steps you emptied, or never wrote, take their heading and markers with them."""
    return section['kind'] == 'testing' and not section['body'].strip() and not is_same(section, was)


def fit(section, newline):
    section = marked(section) if section['kind'] == 'testing' else section
    opened, body, close = (plain(section[part]) for part in ('open', 'body', 'close'))
    if opened.strip() and not opened.endswith('\n'):
        opened += '\n'
    if not close.startswith('\n'):
        close = '\n' + close.lstrip(' \t')
    return {**section, **{name: text.replace('\n', newline) for name, text in (('open', opened), ('body', body), ('close', close))}}


def marked(section):
    """The testing steps with their markers, also when they were written by hand before."""
    if START in section['open']:
        return section
    return {**section, 'open': f"{START}\n{section['open'].lstrip() or f'## {TESTING}'}", 'close': f'\n{END}\n' + section['close'].lstrip()}


def with_blank_line(text, newline):
    if not text.strip() or plain(text).endswith('\n\n'):
        return text
    return text + (newline if text.endswith('\n') else newline * 2)


def newline_of(text):
    """The line ends a description has: GitLab keeps what an email or an old form sent."""
    return '\r\n' if text.count('\r\n') * 2 > text.count('\n') else '\n'


# New sections, and what a description is

def new_section(kind, heading, body):
    return {'key': f'new {kind}:{heading}', 'kind': kind, 'heading': heading, 'level': 2, 'open': f'## {heading}\n', 'body': body, 'close': '\n'}


def folded(text):
    """The email a description was written from, whole, to unfold at the bottom."""
    body = f'<details>\n<summary>{EMAIL}</summary>\n\n{text}\n\n</details>'
    return {'key': f'new fold:{EMAIL}', 'kind': 'fold', 'heading': EMAIL, 'level': 0, 'open': '', 'body': body, 'close': '\n'}


def is_email(title, sections):
    """A description that's a pasted or forwarded email: one piece without headings, with an email's marks."""
    if len(sections) != 1 or sections[0]['heading'] or not sections[0]['body'].strip():
        return False
    return bool(MAIL.search(sections[0]['body']) or MAIL_TITLE.match(title.strip()))
