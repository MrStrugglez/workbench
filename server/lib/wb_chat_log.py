"""What was said in a Workbench chat, read from its event log (<chat id>.events.jsonl): what you wrote and what Claude
replied, not tool calls or their output, as plain text without the markdown that would only clutter it."""

import json
import re

SAID_KINDS = ('user', 'assistant')
# Links (kept as their text), code ticks, bold, heading and quote marks.
MARKDOWN_LINK = re.compile(r'!?\[([^\]]*)\]\([^)\s]*\)')
MARKDOWN_MARKS = re.compile(r'```\w*|`|\*\*|^[ \t]*(?:#{1,6}|>)[ \t]+', re.MULTILINE)


def read_messages(path):
    """[(at, kind, nth of that kind, text)] in the order said. Raises OSError when the log can't be read."""
    messages, counts = [], dict.fromkeys(SAID_KINDS, 0)
    with open(path, 'rb') as file:
        for line in file:
            if b'"kind": "user"' not in line and b'"kind": "assistant"' not in line:
                continue
            try:
                event = json.loads(line)
            except ValueError:
                continue
            kind = event.get('kind')
            if kind in counts:
                messages.append((event.get('at') or 0, kind, counts[kind], plain(event.get('text') or '')))
                counts[kind] += 1
    return messages


def plain(text):
    return MARKDOWN_MARKS.sub('', MARKDOWN_LINK.sub(r'\1', text))
