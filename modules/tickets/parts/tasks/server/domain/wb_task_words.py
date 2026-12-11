"""One plain line per step (docs/ticket-revamp/specs/tasks.md, rules 37 to 41): what a passed step did, from its command and its output; for a
failed one the tool's own error (found by wb_build_errors), where it is, and the code round it."""

import re

COLOURS = re.compile(r'\x1b\[[0-9;?]*[A-Za-z]')
PROGRESS = re.compile(r'^[\s\-=#>.\[\]|/\\%0-9:]*$|^\s*\S*\s*\d{1,3}%|[⠁-⣿]|^\s*(Running|Resolving|Downloading|Compiling)\b.*\.\.\.\s*$')
LONE = re.compile(r'^\s*(\S+[/\\]\S*|https?://\S+)\s*$')
LONGEST = 120
CODE_BEFORE, CODE_AFTER = 2, 1
DART_AT = re.compile(r'^(?P<file>\S.*?\.dart):(?P<line>\d+):(?P<col>\d+)$')
CSHARP_AT = re.compile(r'^(?P<file>\S.*?)\((?P<line>\d+),(?P<col>\d+)\)$')


def clean(line):
    return COLOURS.sub('', line).split('\r')[-1].rstrip()


def has(command, words):
    return words in ' '.join(str(command).split())


def _saved(lines, home):
    for line in lines:
        found = re.match(r'^\s*Saved (\S.*)$', line)
        if found:
            path = found.group(1).strip()
            folder = path.rsplit('/', 1)[0] if '/' in path else path
            if home and folder.startswith(home + '/'):
                folder = '~' + folder[len(home):]
            return f'Saved it in {folder}', path
    return None


RULES = (
    ('flutter clean', None, lambda m: 'Deleted the old build'),
    ('pub get', re.compile(r'(\d+) packages? ha(?:ve|s) newer versions'), lambda m: f'Got the packages. {m.group(1)} have newer versions'),
    ('build_runner build', re.compile(r'(?:wrote|with) (\d+) outputs'), lambda m: f'Wrote {m.group(1)} generated files'),
    ('flutter build', re.compile(r'✓ Built \S+ \(([\d.]+)\s*([KMG]B)\)'), lambda m: f'Built the app, {m.group(1)} {m.group(2)}'),
    ('dotnet build', re.compile(r'succeeded with (\d+) warning'), lambda m: f"Built, {m.group(1)} warning{'s' if m.group(1) != '1' else ''}"),
    ('dotnet test', re.compile(r'total:\s*(\d+).*?(?:skipped:\s*(\d+))?', re.I), None),
)


def _tests(lines):
    text = ' '.join(lines)
    total = re.search(r'total:\s*(\d+)', text, re.I)
    if not total:
        return None
    skipped = re.search(r'skipped:\s*(\d+)', text, re.I)
    passed = re.search(r'succeeded:\s*(\d+)|passed:\s*(\d+)', text, re.I)
    count = int(next(filter(None, passed.groups()))) if passed else int(total.group(1))
    return f"{count} tests passed" + (f", {skipped.group(1)} skipped" if skipped and int(skipped.group(1)) else '')


def passed_line(command, output, home=''):
    """(plain line, saved path or None) for a step that passed (rules 37, 38)."""
    lines = [clean(line) for line in output.splitlines()]
    for words, pattern, says in RULES:
        if not has(command, words):
            continue
        if words == 'dotnet test':
            found = _tests(lines)
            if found:
                return found, None
            continue
        if pattern is None:
            return says(None), None
        found = next((m for m in map(pattern.search, lines) if m), None)
        if found:
            return says(found), None
    saved = _saved(lines, home)
    if saved:
        return saved
    return last_words(lines) or 'Finished', None


def last_words(lines):
    """The last line with words in it: not a path or link alone, not a progress line, at most 120 characters."""
    for line in reversed(lines):
        text = line.strip()
        if not text or LONE.match(text) or PROGRESS.search(text) or not re.search(r'[A-Za-z]{2}', text):
            continue
        return text if len(text) <= LONGEST else text[:LONGEST - 1] + '…'
    return None


def failed_line(command, error, code):
    """The plain line of a failed step (rule 39), from wb_build_errors' answer."""
    if code == 127:
        tool = (str(command).split() or ['The command'])[0]
        return f"{tool} wasn't found by your login shell"
    return error['says']


def place_of(error):
    """(file as the tool wrote it, line) of a compiler's error, or None."""
    first = (error.get('lines') or [''])[0]
    for pattern in (DART_AT, CSHARP_AT):
        found = pattern.match(first)
        if found and error['kind'] in ('dart', 'csharp'):
            return found.group('file'), int(found.group('line'))
    return None


def code_round(lines, at):
    """Four lines round line `at` (counted from 1): [{ n, text, hit }]."""
    first = max(1, at - CODE_BEFORE)
    last = min(len(lines), at + CODE_AFTER)
    return [{'n': n, 'text': lines[n - 1].rstrip('\n'), 'hit': n == at} for n in range(first, last + 1)]
