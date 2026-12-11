"""Server slots: named places where the owner of a step lets others add to it. A fill is a function given under a
slot's name by a module; the owner (core, or the module offering the slot) calls them all. A fill that raises is logged
and skipped, so one broken module can't stop the step for the rest; except Conflict, which is a fill refusing what
the user asked (a folder that doesn't exist, say) and goes through to them.

Slots core offers: chat.scopes (kinds of chat), chat.told (extra words for a scope's chats), chat.incoming (what a
message carries along), chat.replied (Claude's reply text), chat.turn (a reply starts or ends; the end's answers
go out as a turn_changes event joined to its turn_end), files.roots (folders a chat's file links may read),
settings.values (what Settings shows besides config.json), settings.save (changes, config: puts the changes to its
own keys into config, may answer a function to run once it's written), folders.shown (folders Settings may show in
Finder), agents.hidden (ids of Claude's agents to leave out), folder.busy (what runs in a
folder, and what can't be done there meanwhile). docs/modules.md lists them all, with modules' own."""

import sys
import traceback

from wb_shared import Conflict


class Slots:
    def __init__(self):
        self.filled = {}

    def fill(self, name, function, owner):
        self.filled.setdefault(name, []).append((owner, function))

    def owners(self, name):
        return [owner for owner, _ in self.filled.get(name, [])]

    def fills(self, name):
        return [function for _, function in self.filled.get(name, [])]

    def call(self, name, *args):
        """Every fill's answer, in load order; a fill that raised is left out."""
        return [answer for _, answer, failed in self.each(name, *args) if not failed]

    def each(self, name, *args):
        """[(fill, its answer, whether it raised)], for an owner to whom a fill that failed isn't the same as none."""
        answers = []
        for owner, function in self.filled.get(name, []):
            try:
                answers.append((function, function(*args), False))
            except Conflict:
                raise
            except Exception:  # noqa: BLE001 - one fill's bug mustn't stop the others
                print(f'Workbench: {owner} failed in slot {name}:\n{traceback.format_exc()}', file=sys.stderr, flush=True)
                answers.append((function, None, True))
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
