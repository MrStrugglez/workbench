"""wb_description_merge: saving over a description someone else changed meanwhile never loses their words or yours."""

import random
import unittest

from wb_description import END, START, cut, new_section
from wb_description_merge import merged, with_conflicts

BASE = 'Intro\n\n## A\na\n\n## B\nb\n\n## C\nc\n'


def yours(text=BASE, order=None, without=(), add=(), **bodies):
    sections = [{**section, 'body': bodies.get(section['heading'] or 'Intro', section['body'])} for section in cut(text) if section['heading'] not in without]
    if order:
        sections.sort(key=lambda section: order.index(section['heading']))
    for at, section in add:
        sections.insert(at, section)
    return sections


class MergeTest(unittest.TestCase):
    maxDiff = None

    def save(self, theirs, mine, text, clashes=(), took=(), base=BASE):
        found = merged(base, mine, theirs)
        self.assertEqual(found['text'], text)
        body = lambda section: section and section['body']
        self.assertEqual([(each['heading'], body(each['yours']), body(each['theirs'])) for each in found['conflicts']], list(clashes))
        self.assertEqual(found['tookOver'], list(took))
        return found

    def test_nobody_else_changed_it(self):
        self.save(BASE, yours(B='mine'), BASE.replace('\nb\n', '\nmine\n'))
        self.save(BASE, yours(), BASE)
        self.save(BASE.replace('\n', '\r\n'), yours(B='x\ny'), BASE.replace('\nb\n', '\nx\ny\n').replace('\n', '\r\n'))

    def test_only_they_changed_it(self):
        theirs = BASE.replace('\nc\n', '\ntheirs  \n').replace('Intro', 'Intro two')
        self.save(theirs, yours(), theirs, took=['Description', 'C'])

    def test_each_changed_another_section(self):
        self.save(BASE.replace('\nc\n', '\ntheirs\n'), yours(A='mine'), BASE.replace('\nc\n', '\ntheirs\n').replace('\na\n', '\nmine\n'), took=['C'])

    def test_both_changed_one(self):
        theirs = BASE.replace('\nb\n', '\ntheirs\n')
        found = self.save(theirs, yours(A='mine too', B='mine'), theirs.replace('\na\n', '\nmine too\n'), [('B', 'mine', 'theirs')])
        sections = with_conflicts(found['text'], found['conflicts'])
        self.assertEqual([section.get('clash') for section in sections], [None, None, {'yours': 'mine', 'theirs': 'theirs'}, None])

    def test_both_made_the_same_change(self):
        theirs = BASE.replace('\nb\n', '\nsame\r\nwords\n')
        self.save(theirs, yours(B='same\nwords'), theirs)

    def test_they_added_a_section(self):
        theirs = BASE.replace('## C', '## New\nn\n\n## C')
        self.save(theirs, yours(C='mine'), theirs.replace('\nc\n', '\nmine\n'), took=['New'])

    def test_they_took_one_out(self):
        theirs = BASE.replace('## B\nb\n\n', '')
        self.save(theirs, yours(C='mine'), theirs.replace('\nc\n', '\nmine\n'), took=['B'])
        found = self.save(theirs, yours(B='mine'), theirs, [('B', 'mine', None)])
        back = with_conflicts(found['text'], found['conflicts'])[-1]
        self.assertEqual((back['heading'], back['clash'], back['added']), ('B', {'yours': 'mine', 'theirs': None}, True))

    def test_they_gave_one_another_heading(self):
        theirs = BASE.replace('## B', '## Better')
        self.save(theirs, yours(), theirs, took=['Better'])
        self.save(theirs, yours(B='mine'), theirs.replace('\nb\n', '\nmine\n'))

    def test_they_rewrote_one_under_another_heading(self):
        theirs = BASE.replace('## B\nb', '## Better\ntheirs')
        self.save(theirs, yours(B='mine'), theirs, [('B', 'mine', None)], took=['Better'])

    def test_you_gave_one_another_heading(self):
        renamed = [{**section, 'heading': 'Mine', 'open': '## Mine\n'} if section['heading'] == 'B' else section for section in cut(BASE)]
        self.save(BASE.replace('\nc\n', '\ntheirs\n'), renamed, BASE.replace('\nc\n', '\ntheirs\n').replace('## B', '## Mine'), took=['C'])

    def test_they_moved_sections(self):
        theirs = 'Intro\n\n## C\nc\n\n## A\na\n\n## B\nb\n'
        self.save(theirs, yours(A='mine'), theirs.replace('\na\n', '\nmine\n'))

    def test_you_moved_sections(self):
        mine = yours(order=['', 'B', 'A', 'C'])
        self.save(BASE.replace('\nc\n', '\ntheirs\n'), mine, 'Intro\n\n## B\nb\n\n## A\na\n\n## C\ntheirs\n', took=['C'])

    def test_you_added_one(self):
        new = new_section('section', 'New', 'n')
        theirs = BASE.replace('\nc\n', '\ntheirs\n')
        self.save(theirs, yours(add=[(2, new)]), theirs.replace('## B', '## New\nn\n\n## B'), took=['C'])
        more = BASE + '\n## Last\nl\n'
        self.save(more, yours(add=[(4, new)]), more + '\n## New\nn\n', took=['Last'])

    def test_you_took_one_out(self):
        theirs = BASE.replace('\nc\n', '\ntheirs\n')
        self.save(theirs, yours(without=['B']), theirs.replace('## B\nb\n\n', ''), took=['C'])
        self.save(theirs, yours(without=['C']), theirs, [('C', None, 'theirs')])
        self.save(BASE.replace('## B\nb\n\n', ''), yours(without=['B']), BASE.replace('## B\nb\n\n', ''))

    def test_both_wrote_testing_steps(self):
        steps = new_section('testing', 'Testing', '- [ ] mine')
        theirs = f'{BASE}\n{START}\n## Testing\n- [ ] theirs\n{END}\n'
        found = self.save(theirs, yours(add=[(4, steps)]), theirs, [('Testing', '- [ ] mine', '- [ ] theirs')])
        self.assertEqual(found['text'].count(START), 1)
        self.save(theirs.replace('theirs', 'mine'), yours(add=[(4, steps)]), theirs.replace('theirs', 'mine'))

    def test_a_tester_ticked_a_box_meanwhile(self):
        base = f'{START}\n## Testing\n- [ ] one\n- [ ] two\n{END}\n'
        ticked = base.replace('[ ] one', '[x] one')
        self.save(ticked, yours(base, Testing='- [ ] one\n- [ ] 2'), ticked, [('Testing', '- [ ] one\n- [ ] 2', '- [x] one\n- [ ] two')], base=base)

    def test_one_of_two_with_the_same_heading(self):
        base = '## Note\none\n\n## Note\ntwo\n'
        theirs = '## Note\nnew\n\n' + base
        mine = [{**section, 'body': 'mine'} if section['body'] == 'two' else section for section in cut(base)]
        self.save(theirs, mine, '## Note\nnew\n\n## Note\none\n\n## Note\nmine\n', took=['Note'], base=base)

    def test_an_email_they_changed_while_you_wrote_a_description_from_it(self):
        mine = [new_section('section', 'Background', 'b')]
        found = self.save('From: a\n\nHello again\n', mine, 'From: a\n\nHello again\n\n## Background\nb\n', [('Description', None, 'From: a\n\nHello again')], base='From: a\n\nHello\n')
        self.assertEqual(with_conflicts(found['text'], found['conflicts'])[0]['clash'], {'yours': None, 'theirs': 'From: a\n\nHello again'})

    def test_no_new_word_is_ever_lost(self):
        chance = random.Random(355)
        for turn in range(3000):
            names = [chance.choice('ABCD') for _ in range(chance.randint(0, 4))]
            base = chance.choice(['', 'Intro\n\n']) + '\n\n'.join(f'## {name}\nold{n}' for n, name in enumerate(names)) + '\n'
            mine, theirs = changed(chance, cut(base), 'mine'), changed(chance, cut(base), 'theirs')
            found = merged(base, mine, ''.join(each['open'] + each['body'] + '\n\n' for each in theirs))
            shown = with_conflicts(found['text'], found['conflicts'])
            seen = ' '.join([found['text'], *(text or '' for each in shown if 'clash' in each for text in each['clash'].values())]).split()
            for each in [*mine, *theirs]:
                if each['body'].startswith(('mine', 'theirs')):
                    self.assertIn(each['body'], seen, (turn, base, [m['body'] for m in mine], [t['body'] for t in theirs], found))
            for each in theirs:
                if each['body'].startswith('theirs'):
                    self.assertIn(each['body'], found['text'].split(), (turn, base, found))


def changed(chance, sections, who):
    """The sections with some written again, taken out, added or moved."""
    found = []
    for n, section in enumerate(sections):
        way = chance.randint(0, 5)
        if way:
            found.append({**section, 'body': f'{who}{n}'} if way == 1 else section)
    if chance.random() < 0.4:
        found.insert(chance.randint(1, len(found)) if found else 0, new_section('section', chance.choice('ABCDE'), f'{who}New'))
    if chance.random() < 0.2 and found and found[0]['heading']:
        chance.shuffle(found)
    return found


if __name__ == '__main__':
    unittest.main()
