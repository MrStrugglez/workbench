"""Rule 7, which line of a failed job's log is the error: in the last section that has one, its first line that says error outright
("Error:", an exception, a failing test); else the same for one that only sounds wrong ("could not", "denied"); else the script's last
line. The runner's own sections, its clean-up and "Job failed" never count. The same words as the page's log (job-log.js)."""

import re

SETUP = re.compile(r'^(prepare_executor|prepare_script|get_sources|restore_cache|download_artifacts|archive_cache|upload_artifacts|cleanup_|resolve_secrets)')
ERROR = re.compile(r'(^|[\s:\[(])(error|fatal|failed|failure|exception|panic|traceback|denied|not found|cannot|could not|unable to)\b|ERR!|✕|✖|\bFAIL\b|exit (code|status) [1-9]', re.I)
NOT_ERROR = re.compile(r'^(ERROR: )?Job failed|\b0 (failed|errors?|failures?)\b|--fail|Cleaning up|Uploading artifacts', re.I)
STRONG = re.compile(r'(^|[\s:\[(])(error|fatal|exception|panic|traceback)\b|ERR!|✕|✖|\bFAIL\b', re.I)
WARNING = re.compile(r'\bwarn(ing)?\b', re.I)
WORD_ERROR = re.compile(r'\berror\b', re.I)
LONGEST = 300


def error_line(lines):
    """lines: [(section name, plain text)] in order. Answers (index, text) of the error line, or None for an empty log."""
    found = {'strong': None, 'weak': None}
    last = None
    for index, (section, text) in enumerate(lines):
        plain = text.strip()
        if not plain or SETUP.match(section or ''):
            continue
        if not NOT_ERROR.search(plain):
            last = index
        if not ERROR.search(plain) or NOT_ERROR.search(plain) or (WARNING.search(plain) and not WORD_ERROR.search(plain)):
            continue
        kind = 'strong' if STRONG.search(plain) else 'weak'
        if not found[kind] or found[kind][0] != section:
            found[kind] = (section, index)
    at = (found['strong'] or found['weak'] or (None, last))[1]
    return None if at is None else (at, lines[at][1].strip()[:LONGEST])
