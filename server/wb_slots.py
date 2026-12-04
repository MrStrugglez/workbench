"""Server slots: named places where the owner of a step lets others add to it. A fill is a function given under a
slot's name by a module (or a feature not yet moved into one); the owner calls them all. A fill that raises is logged
and skipped, so one broken module can't stop the step for the rest.

Slots core offers: chat.scopes (kinds of chat), chat.told (extra words for a scope's chats), chat.incoming (what a
message carries along), chat.replied (Claude's reply text), files.roots (folders a chat's file links may read)."""

import sys
import traceback


class Slots:
    def __init__(self):
        self.filled = {}

    def fill(self, name, function, owner):
        self.filled.setdefault(name, []).append((owner, function))

    def owners(self, name):
        return [owner for owner, _ in self.filled.get(name, [])]

    def call(self, name, *args):
        """Every fill's answer, in load order; a fill that raised is left out."""
        answers = []
        for owner, function in self.filled.get(name, []):
            try:
                answers.append(function(*args))
            except Exception:  # noqa: BLE001 - one fill's bug mustn't stop the others
                print(f'Workbench: {owner} failed in slot {name}:\n{traceback.format_exc()}', file=sys.stderr, flush=True)
        return answers

    def merged(self, name, *args):
        """Fills that answer dicts, merged into one (a later fill wins on a shared key)."""
        found = {}
        for answer in self.call(name, *args):
            found.update(answer or {})
        return found

    def flat(self, name, *args):
        """Fills that answer lists, joined into one."""
        return [item for answer in self.call(name, *args) for item in (answer or [])]
