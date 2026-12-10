"""wb_ticket_save: one press saves everything that can be, and names what's left."""

import unittest

from wb_description import cut
from wb_ticket_save import KEEPS_CHANGING, NO_ANSWER, NOT_TAKEN, Saving

TEXT = '## A\na\n\n## B\nb\n'
LENA, TOM, ME = ({'id': n, 'name': name} for n, name in ((2, 'Lena'), (3, 'Tom'), (1, 'Me')))


class FakeGitLab:
    """before(change): runs just before a write arrives, as a colleague would. refuses: {field: answer}; ignores: fields it doesn't take."""

    def __init__(self, locks=False, refuses=None, ignores=(), before=None, labels=('App', 'Bug', 'New'), columns=('Doing', 'Testing'), **ticket):
        self.ticket = {'title': 'Old', 'description': TEXT, 'lockVersion': 1 if locks else None, 'assignee': ME, 'labels': ['App'], 'milestone': None, 'due': None, 'column': 'Doing', **ticket}
        self.refuses, self.ignores, self.before = refuses or {}, ignores, before
        self.labels, self.columns, self.writes = labels, columns, []

    def write(self, change, lock):
        if self.before:
            self.before(self)
        (name, value), = change.items()
        if name in self.refuses:
            return self.refuses[name]
        if lock is not None and lock != self.ticket['lockVersion'] and name in ('title', 'description'):
            return {'stale': True}
        self.writes.append(name)
        if name == 'labels':
            value = sorted((set(self.ticket['labels']) | set(value['on'])) - set(value['off']))
        if name not in self.ignores:
            self.edit(**{name: value})
        return {'ticket': dict(self.ticket)}

    def edit(self, **change):
        self.ticket = {**self.ticket, **change}
        if self.ticket['lockVersion'] and {'title', 'description'} & set(change):
            self.ticket['lockVersion'] += 1

    def save(self, sections=None, base=TEXT, **fields):
        saving = Saving(lambda: dict(self.ticket), self.write, lambda: self.labels, lambda: self.columns)
        return saving.run({'base': base, 'sections': sections} if sections else None, {name: {'was': was, 'now': now} for name, (was, now) in fields.items()})


def yours(**bodies):
    return [{**section, 'body': bodies.get(section['heading'], section['body'])} for section in cut(TEXT)]


class SavingTest(unittest.TestCase):
    def test_spaces_around_a_title_arent_a_refusal(self):
        gitlab = FakeGitLab()
        result = gitlab.save(title=('Old', ' New '))
        self.assertEqual((result['saved'], gitlab.ticket['title']), (['title'], 'New'))

    def test_everything_at_once(self):
        gitlab = FakeGitLab()
        result = gitlab.save(yours(A='mine'), title=('Old', 'New'), assignee=(ME, LENA), labels=(['App'], ['Bug']), milestone=(None, {'id': 5, 'title': '2026.5'}), due=(None, '2026-12-24'),
                             column=('Doing', 'Testing'))
        self.assertEqual(sorted(result['saved']), ['assignee', 'column', 'description', 'due', 'labels', 'milestone', 'title'])
        self.assertEqual((result['left'], result['clashes'], result['sections']), ([], {}, None))
        self.assertEqual(gitlab.ticket, {'title': 'New', 'description': TEXT.replace('\na\n', '\nmine\n'), 'lockVersion': None, 'assignee': LENA, 'labels': ['Bug'],
                                         'milestone': {'id': 5, 'title': '2026.5'}, 'due': '2026-12-24', 'column': 'Testing'})
        self.assertEqual(gitlab.writes[0], 'description')

    def test_nothing_is_written_twice(self):
        gitlab = FakeGitLab(title='New', description=TEXT.replace('\na\n', '\nmine\n'), assignee=None)
        gitlab.edit(labels=['Bug'])
        result = gitlab.save(yours(A='mine'), title=('Old', 'New'), labels=(['App'], ['Bug']), assignee=(ME, None))
        self.assertEqual((sorted(result['saved']), gitlab.writes), (['assignee', 'description', 'labels', 'title'], []))

    def test_one_refused_names_only_that(self):
        gitlab = FakeGitLab(refuses={'labels': {'why': '403 Forbidden'}, 'title': {'why': 'Title is too long'}})
        result = gitlab.save(yours(A='mine'), title=('Old', 'New'), labels=(['App'], ['Bug']), due=(None, '2026-12-24'))
        self.assertEqual(result['saved'], ['description', 'due'])
        self.assertEqual(result['left'], [{'name': 'title', 'why': 'Title is too long'}, {'name': 'labels', 'why': '403 Forbidden'}])

    def test_the_text_refused_doesnt_hold_up_the_rest(self):
        result = FakeGitLab(refuses={'description': {'why': 'No'}}).save(yours(A='mine'), title=('Old', 'New'))
        self.assertEqual((result['saved'], result['left']), (['title'], [{'name': 'description', 'why': 'No'}]))

    def test_gitlab_gone_halfway(self):
        gitlab = FakeGitLab(refuses={'title': {'why': "Can't reach it", 'unreached': True}})
        result = gitlab.save(yours(A='mine'), title=('Old', 'New'), due=(None, '2026-12-24'), labels=(['App'], []))
        self.assertEqual((result['saved'], [each['name'] for each in result['left']], gitlab.writes), (['description'], ['title', 'due', 'labels'], ['description']))

    def test_what_gitlab_quietly_ignores_is_left(self):
        result = FakeGitLab(ignores=('milestone', 'labels')).save(milestone=(None, {'id': 5}), labels=(['App'], ['App', 'Bug']))
        self.assertEqual(result['left'], [{'name': 'milestone', 'why': NOT_TAKEN}, {'name': 'labels', 'why': NOT_TAKEN}])

    def test_someone_else_changed_the_same_field(self):
        gitlab = FakeGitLab(title='Theirs', assignee=TOM)
        result = gitlab.save(title=('Old', 'New'), assignee=(ME, LENA), due=(None, '2026-12-24'))
        self.assertEqual((result['clashes'], result['saved'], gitlab.ticket['title']), ({'title': 'Theirs', 'assignee': TOM}, ['due'], 'Theirs'))

    def test_labels_others_changed_stay(self):
        gitlab = FakeGitLab(labels=('App', 'Bug', 'New', 'Theirs'))
        gitlab.edit(labels=['App', 'Theirs'])
        gitlab.save(labels=(['App', 'Gone'], ['Bug']))
        self.assertEqual(gitlab.ticket['labels'], ['Bug', 'Theirs'])

    def test_a_label_or_column_that_is_gone_is_never_made(self):
        gitlab = FakeGitLab(columns=('Doing',))
        result = gitlab.save(labels=([], ['Renamed']), column=('Doing', 'Testing'))
        self.assertEqual([each['name'] for each in result['left']], ['column', 'labels'])
        self.assertEqual(gitlab.writes, [])
        gitlab = FakeGitLab(columns=None, labels=['App'])
        gitlab.labels = None
        self.assertEqual({each['why'] for each in gitlab.save(labels=([], ['Bug']), column=('Doing', 'Testing'))['left']}, {NO_ANSWER})

    def test_a_card_can_leave_the_board(self):
        gitlab = FakeGitLab()
        self.assertEqual((gitlab.save(column=('Doing', None))['saved'], gitlab.ticket['column']), (['column'], None))


class SomeoneElseTest(unittest.TestCase):
    """The text changes between reading and writing, on a GitLab that can refuse that (19.7 and later)."""

    def once(self, **change):
        def before(gitlab):
            gitlab.before = None
            gitlab.edit(**change)
        return before

    def test_their_section_is_taken_over(self):
        theirs = TEXT.replace('\nb\n', '\ntheirs\n')
        gitlab = FakeGitLab(locks=True, before=self.once(description=theirs))
        result = gitlab.save(yours(A='mine'))
        self.assertEqual((gitlab.ticket['description'], result['tookOver'], result['saved']), (theirs.replace('\na\n', '\nmine\n'), ['B'], ['description']))

    def test_the_same_section_waits_for_you(self):
        theirs = TEXT.replace('\na\n', '\ntheirs\n')
        gitlab = FakeGitLab(locks=True, before=self.once(description=theirs))
        result = gitlab.save(yours(A='mine', B='mine too'))
        self.assertEqual(gitlab.ticket['description'], theirs.replace('\nb\n', '\nmine too\n'))
        self.assertEqual([section.get('clash') for section in result['sections']], [{'yours': 'mine', 'theirs': 'theirs'}, None])

    def test_their_title(self):
        gitlab = FakeGitLab(locks=True, before=self.once(title='Theirs'))
        self.assertEqual((gitlab.save(title=('Old', 'New'))['clashes'], gitlab.ticket['title']), ({'title': 'Theirs'}, 'Theirs'))

    def test_it_gives_up_when_it_keeps_changing(self):
        gitlab = FakeGitLab(locks=True, before=lambda gitlab: gitlab.edit(description=gitlab.ticket['description'] + '\n## More\nx\n'))
        self.assertEqual((gitlab.save(yours(A='mine'))['left'], gitlab.writes), ([{'name': 'description', 'why': KEEPS_CHANGING}], []))


if __name__ == '__main__':
    unittest.main()
