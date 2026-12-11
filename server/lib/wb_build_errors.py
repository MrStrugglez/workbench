"""Finding why a build or a step failed in its output, in the tool's own words (docs/ticket-revamp/specs/tasks.md, rules 39 to 41; run.md,
rule 22): a compiler's error wins over Gradle's or Xcode's, which only say that the compiler failed. Used by Run and by Tasks."""

import re

COLOURS = re.compile(r'\x1b\[[0-9;?]*[A-Za-z]')
DART = re.compile(r'^(?P<file>\S.*?\.dart):(?P<line>\d+):(?P<col>\d+): Error: (?P<text>.*)$')
CSHARP = re.compile(r'^(?P<file>\S.*?)\((?P<line>\d+),(?P<col>\d+)\): error (?P<code>CS\d+): (?P<text>.*?)(?: \[[^\]]*\])?$')
TESTS_FAILED = re.compile(r'\bFailed!\s+-\s+Failed:\s+(\d+)|\bfailed:\s*(\d+)\b', re.I)
TEST_NAME = re.compile(r'^\s*Failed (\S+) \[')
SOLVING = re.compile(r'version solving failed', re.I)
GRADLE = '* What went wrong:'
XCODE = re.compile(r'^(?:Error \(Xcode\): |\S*: )?error: (?P<text>.+)$')
NOT_ERROR = re.compile(r'\b0 (errors?|failures?)\b', re.I)
SAD = re.compile(r'error|failed', re.I)
SHOWN = 3


def plain(line):
    return COLOURS.sub('', line).split('\r')[-1].rstrip()


def found(text, exit_code=None):
    """{ kind, says (the plain line), lines (at most three of the tool's own), more (how many more errors) } for a failed build's output."""
    lines = [plain(line) for line in text.splitlines()]
    if exit_code == 127:
        return {'kind': 'missing', 'says': "It wasn't found by your login shell", 'lines': [], 'more': 0}
    for look in (_dart, _csharp, _tests, _solving, _gradle, _xcode):
        answer = look(lines)
        if answer:
            return answer
    return _last(lines, exit_code)


def _many(kind, says, matches, shown):
    return {'kind': kind, 'says': says, 'lines': shown(matches[0])[:SHOWN], 'more': len(matches) - 1}


def _dart(lines):
    matches = [m for m in map(DART.match, lines) if m]
    return matches and _many('dart', "The Dart code doesn't compile", matches,
                             lambda m: [f"{m['file']}:{m['line']}:{m['col']}", f"Error: {m['text']}"])


def _csharp(lines):
    matches, seen = [], set()
    for m in filter(None, map(CSHARP.match, lines)):
        if m.group(0) not in seen:
            seen.add(m.group(0))
            matches.append(m)
    return matches and _many('csharp', "The C# code doesn't compile", matches,
                             lambda m: [f"{m['file']}({m['line']},{m['col']})", f"error {m['code']}: {m['text']}"])


def _tests(lines):
    count = next((int(m.group(1) or m.group(2)) for m in map(TESTS_FAILED.search, lines) if m and int(m.group(1) or m.group(2) or 0)), 0)
    if not count:
        return None
    at = next((n for n, line in enumerate(lines) if TEST_NAME.match(line)), None)
    shown = [] if at is None else [TEST_NAME.match(lines[at]).group(1), *[line.strip() for line in lines[at + 1:at + 3] if line.strip()]]
    return {'kind': 'tests', 'says': f"{count} test{'s' if count > 1 else ''} failed", 'lines': shown[:SHOWN], 'more': 0}


def _solving(lines):
    at = next((n for n, line in enumerate(lines) if SOLVING.search(line)), None)
    if at is None:
        return None
    before = [line for line in lines[max(0, at - 3):at] if line.strip()]
    return {'kind': 'versions', 'says': "The packages don't fit together", 'lines': [*before[-2:], lines[at].strip()][:SHOWN], 'more': 0}


def _gradle(lines):
    at = next((n for n, line in enumerate(lines) if line.strip() == GRADLE), None)
    if at is None:
        return None
    under = []
    for line in lines[at + 1:]:
        if not line.strip() or line.startswith('* '):
            break
        under.append(line.strip())
    return {'kind': 'gradle', 'says': 'The Android build failed', 'lines': under[:SHOWN], 'more': 0}


def _xcode(lines):
    matches = [m for m in map(XCODE.match, (line.strip() for line in lines)) if m and not NOT_ERROR.search(m.group(0))]
    return matches and _many('xcode', 'The iOS build failed', matches, lambda m: [m.group(0)])


def _last(lines, exit_code):
    said = [line.strip() for line in lines if line.strip()]
    sad = [line for line in said if SAD.search(line) and not NOT_ERROR.search(line)]
    last = (sad or said or [''])[-1]
    return {'kind': 'other', 'says': f'Failed (exit {exit_code})' if exit_code is not None else 'Failed', 'lines': [last] if last else [], 'more': 0}
