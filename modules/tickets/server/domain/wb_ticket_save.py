"""Saving a ticket: one press for everything you changed (docs/ticket-revamp/specs/ticket.md, rule 3 and "When it goes wrong"). GitLab is read
again just before writing. Each change is written by itself, so a refused one holds up nothing else, and what wasn't saved is named.

A ticket here is { title, description, lockVersion (None where GitLab has none), assignee, labels, milestone, due, column }; assignee
and milestone are { id, … } or None, labels are names without the board's columns."""

from wb_description_merge import merged, with_conflicts

TRIES = 3
KEEPS_CHANGING = 'Its text keeps changing on GitLab. Try again in a moment.'
NOT_TAKEN = "GitLab didn't take it. You may not be allowed to change it."
NO_ANSWER = "GitLab didn't answer."
SIMPLE = ('title', 'assignee', 'milestone', 'due', 'column')


class Saving:
    """read() → the ticket now. write(change, lock version) → { ticket }, { stale: True } when its text isn't the one of that version, or
    { why, unreached }. labels() and columns() → the names the project and its board have now, None when GitLab didn't say."""

    def __init__(self, read, write, labels, columns):
        self.read, self.write, self.labels, self.columns = read, write, labels, columns
        self.ticket = None
        self.unreached = None
        self.board = None
        self.result = {'saved': [], 'left': [], 'clashes': {}, 'tookOver': [], 'sections': None}

    def run(self, description, fields):
        """description: { base, sections } or None; fields: { name: { was, now } }, each only when you changed it."""
        self.ticket = self.read()
        if description:
            self.save_description(description)
        for name in SIMPLE:
            if name in fields:
                self.save_field(name, **fields[name])
        if 'labels' in fields:
            self.save_labels(**fields['labels'])
        return {**self.result, 'ticket': self.ticket}

    def save_description(self, yours):
        for _ in range(TRIES):
            found = merged(yours['base'], yours['sections'], self.ticket['description'])
            if found['text'] != self.ticket['description']:
                answer = self.send('description', {'description': found['text']})
                if answer.get('stale'):
                    self.ticket = self.read()
                    continue
                if 'ticket' not in answer:
                    return
            self.result['tookOver'] = found['tookOver']
            if found['conflicts']:
                self.result['sections'] = with_conflicts(self.ticket['description'], found['conflicts'])
            self.result['saved'].append('description')
            return
        self.leave('description', KEEPS_CHANGING)

    def save_field(self, name, was, now):
        if name == 'title':
            now = now.strip()  # as GitLab keeps it
        for _ in range(TRIES):
            there = self.ticket[name]
            if same(there, now):
                self.result['saved'].append(name)
            elif not same(there, was):
                self.result['clashes'][name] = there
            elif name == 'column' and now and self.no_column(now):
                self.leave(name, self.no_column(now))
            elif self.send(name, {name: now}).get('stale'):
                self.ticket = self.read()
                continue
            elif not self.left(name):
                if same(self.ticket[name], now):
                    self.result['saved'].append(name)
                else:
                    self.leave(name, NOT_TAKEN)
            return
        self.leave(name, KEEPS_CHANGING)

    def no_column(self, name):
        """Why a card can't go to that column, or None."""
        if self.board is None:
            self.board = {'columns': self.columns()}
        if self.board['columns'] is None:
            return NO_ANSWER
        return None if name in self.board['columns'] else f'The board changed: it has no column "{name}" now.'

    def save_labels(self, was, now):
        """Only what you put on and took off, so labels others changed meanwhile stay as they made them."""
        there = set(self.ticket['labels'])
        on, off = set(now) - set(was) - there, (set(was) - set(now)) & there
        known = self.labels() if on else []
        if known is None or on - set(known):
            # GitLab would make a new label of one it doesn't have.
            self.leave('labels', NO_ANSWER if known is None else f'The project has no label "{min(on - set(known))}" now.')
        elif not on and not off:
            self.result['saved'].append('labels')
        elif 'ticket' in self.send('labels', {'labels': {'on': sorted(on), 'off': sorted(off)}}):
            there = set(self.ticket['labels'])
            if on <= there and not off & there:
                self.result['saved'].append('labels')
            else:
                self.leave('labels', NOT_TAKEN)

    def send(self, name, change):
        """Writes it; a failure is noted. Once GitLab can't be reached nothing more is tried."""
        answer = {'why': self.unreached} if self.unreached else self.write(change, self.ticket['lockVersion'])
        if 'ticket' in answer:
            self.ticket = answer['ticket']
        elif not answer.get('stale'):
            self.unreached = answer['why'] if answer.get('unreached') else self.unreached
            self.leave(name, answer['why'])
        return answer

    def leave(self, name, why):
        self.result['left'].append({'name': name, 'why': why})

    def left(self, name):
        return any(each['name'] == name for each in self.result['left'])


def same(a, b):
    identity = lambda value: value['id'] if isinstance(value, dict) else value or None
    return identity(a) == identity(b)
