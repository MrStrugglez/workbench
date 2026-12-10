"""wb_description: cutting a description into sections and joining it to the very same text; changed sections put back."""

import random
import unittest

import wb_testing
from wb_description import END, START, cut, folded, is_email, joined, new_section, newline_of, put_together

STEPS = '## Testing\n- [ ] Open a book → it opens'
TEXTS = {
    'nothing': '',
    'blank': ' \n\n',
    'no headings': 'Just a line.\n\nAnd another.',
    'before the first heading': 'Intro\n\n## A\ntext\n',
    'tight and loose': '## A\ntext\n## B\n\n\n\ntext  \n\n\n## C',
    'code with headings': '## A\n```sh\n## not one\n```\n~~~~\n```\n## nor this\n~~~\n~~~~\n## B\nx',
    'code never closed': '## A\n```\n## not one\n',
    'comment with headings': '## A\n<!-- a\n## not one\n-->\n<!-- one line -->\n## B\n',
    'comment never closed': '## A\n<!--\n## not one',
    'folded part': '## A\n<details><summary>More</summary>\n\n## inside\n\n</details>\n\n## B\nx',
    'fold never closed': '## A\n<details>\n\n## B\nx',
    'uploads': '## A\n![shot](/uploads/0123456789abcdef0123456789abcdef/a%20b.png){width=600 height=400}\n\n## B\n[log.txt](/uploads/0123456789abcdef/log.txt)\n',
    'windows lines': 'Hi\r\n\r\n## A\r\ntext  \r\n\r\n## B\r\n```\r\n## no\r\n```\r\n',
    'mixed lines': '## A\r\ntext\n\r\n## B\n\rmore\r',
    'odd spaces': '\t\n   ## A  ##  \n  text ## no\x0c## no\n    ## code\n##no\n## \n###\n### C\n',
    'marked testing': f'Intro\n\n{START}\n{STEPS}\n{END}\n\n## Links\n- one\n',
    'marked testing in a line': f'Intro {START}{STEPS}{END} tail',
    'marked testing with more headings': f'{START}\n{STEPS}\n\n## Also\nx\n{END}',
    'marked testing without a heading': f'{START}\n- [ ] x\n{END}\n',
    'marked testing, empty': f'a\n{START}\n{END}\n',
    'testing by hand': f'## A\nx\n\n{STEPS}\n\n# Big\ny\n',
    'the same heading twice': '## Notes\na\n## Notes\nb\n',
    'an email under its description': joined([new_section('section', 'Background', 'x'), folded('From: a\n\n## b')]),
}


def headings(text):
    return [section['heading'] for section in cut(text)]


class CuttingTest(unittest.TestCase):
    def test_joining_gives_back_the_same_text(self):
        for name, text in TEXTS.items():
            with self.subTest(name):
                sections = cut(text)
                self.assertEqual(joined(sections), text)
                self.assertEqual(put_together(sections, sections, newline_of(text)), text)
                self.assertEqual(len({section['key'] for section in sections}), len(sections))

    def test_any_text_comes_back(self):
        dice = random.Random(355)
        bits = ['## A', '## B', '# C', '### d', 'text', '```', '~~~', '````', '<!--', '-->', '<details>', '</details>', '<summary>s</summary>', START, END, '## Testing',
                '\n', '\n', '\n', '\n\n', '\r\n', '\r', ' ', '\t', '  ', '- [ ] x', ' ', '\x0b', '', '## ']
        for _ in range(4000):
            text = ''.join(dice.choice(bits) for _ in range(dice.randrange(30)))
            sections = cut(text)
            self.assertEqual(joined(sections), text, repr(text))
            self.assertEqual(put_together(sections, sections, '\n'), text, repr(text))

    def test_where_it_cuts(self):
        wanted = {'no headings': [''], 'before the first heading': ['', 'A'], 'tight and loose': ['A', 'B', 'C'], 'code with headings': ['A', 'B'], 'code never closed': ['A'],
                  'comment with headings': ['A', 'B'], 'folded part': ['A', 'B'], 'fold never closed': ['A', 'B'], 'windows lines': ['', 'A', 'B'],
                  'odd spaces': ['', 'A'], 'marked testing': ['', 'Testing', 'Links'], 'marked testing with more headings': ['Testing'],
                  'testing by hand': ['A', 'Testing', 'Big'], 'an email under its description': ['Background', 'Original email'], 'nothing': ['']}
        for name, found in wanted.items():
            with self.subTest(name):
                self.assertEqual(headings(TEXTS[name]), found)

    def test_a_section_shows_its_text_without_heading_or_blank_lines(self):
        a, b = cut('## A\n\n  first\n\nlast  \n\n## B ##\n')
        self.assertEqual((a['open'], a['body'], a['close']), ('## A\n\n', '  first\n\nlast', '  \n\n'))
        self.assertEqual((b['heading'], b['body']), ('B', ''))

    def test_the_markers_are_the_testing_steps_own(self):
        self.assertEqual((START, END), (wb_testing.START, wb_testing.END))
        for name in ('marked testing', 'testing by hand'):
            with self.subTest(name):
                testing, = [section for section in cut(TEXTS[name]) if section['kind'] == 'testing']
                self.assertEqual(f"## Testing\n{testing['body']}", wb_testing.current(TEXTS[name]))


class PuttingTogetherTest(unittest.TestCase):
    def change(self, text, **bodies):
        before = cut(text)
        return put_together([{**section, 'body': bodies.get(section['heading'], section['body'])} for section in before], before, newline_of(text))

    def test_only_the_changed_section_changes(self):
        self.assertEqual(self.change('Intro  \n## A\nold\n## B\n\n\nkeep  \n', A='new'), 'Intro  \n## A\nnew\n\n## B\n\n\nkeep  \n')
        self.assertEqual(self.change('## A\n\nold\n\n\n## B\nkeep', A='new'), '## A\n\nnew\n\n\n## B\nkeep')

    def test_writing_an_empty_section(self):
        self.assertEqual(self.change('## A\n## B', A='new', B='too'), '## A\nnew\n\n## B\ntoo\n')
        self.assertEqual(self.change('## A\n## B', B='new'), '## A\n## B\nnew\n')
        self.assertEqual(put_together([{**cut('')[0], 'body': 'First words'}], cut(''), '\n'), 'First words\n')

    def test_line_ends_stay_the_descriptions(self):
        self.assertEqual(self.change('## A\r\none\r\n\r\n## B\r\nkeep', A='one\ntwo'), '## A\r\none\r\ntwo\r\n\r\n## B\r\nkeep')
        # A box gives \n for what it was given with \r\n: that's no change.
        self.assertEqual(self.change('## A\r\none\r\ntwo\r\n', A='one\ntwo'), '## A\r\none\r\ntwo\r\n')

    def test_testing_is_added_and_replaced_as_the_old_page_does(self):
        for text in ('Fix it.\n', 'Fix it.', '## A\nx\n\n', f'## A\nx\n\n{START}\n{STEPS}\n{END}\n'):
            with self.subTest(text):
                before = cut(text)
                rest = [section for section in before if section['kind'] != 'testing']
                testing = next((section for section in before if section['kind'] == 'testing'), new_section('testing', 'Testing', ''))
                now = put_together([*rest, {**testing, 'body': '- [ ] New'}], before, '\n')
                self.assertEqual(now, wb_testing.with_steps(text, '## Testing\n- [ ] New'))
                self.assertEqual(now.count(START), 1)

    def test_testing_written_by_hand_gets_the_markers_once(self):
        now = self.change(f'## A\nx\n\n{STEPS}\n\n## B\ny\n', Testing='- [ ] New')
        self.assertEqual(now, f'## A\nx\n\n{START}\n## Testing\n- [ ] New\n{END}\n\n## B\ny\n')
        self.assertEqual(self.change(now, Testing='- [ ] Newer').count(START), 1)

    def test_emptied_testing_goes_with_its_markers(self):
        self.assertEqual(self.change(f'## A\nx\n\n{START}\n{STEPS}\n{END}\n', Testing=''), '## A\nx\n\n')
        self.assertEqual(put_together([*cut('## A\nx'), new_section('testing', 'Testing', ' ')], cut('## A\nx'), '\n'), '## A\nx')

    def test_an_email_is_kept_whole_under_the_new_text(self):
        email = 'From: Lena\r\n\r\nPlease   fix.\r\n'
        now = put_together([new_section('section', 'Background', 'b'), new_section('testing', 'Testing', '- [ ] t'), folded(email)], cut(email), '\n')
        self.assertEqual([(section['kind'], section['heading']) for section in cut(now)], [('section', 'Background'), ('testing', 'Testing'), ('fold', 'Original email')])
        self.assertIn('From: Lena\n\nPlease   fix.\n', now)

    def test_moved_sections_never_run_into_each_other(self):
        before = cut('## A\na\n## B\nb')
        self.assertEqual(put_together(before[::-1], before, '\n'), '## B\nb\n\n## A\na\n')


class EmailTest(unittest.TestCase):
    def test_what_counts_as_a_pasted_email(self):
        for title, text, wanted in (('Fw: Removal', 'Hi both', True), ('Removal', 'Hi\n\nFrom: Werner\nSent: Wednesday', True), ('x', '**From:** Lena <l@x.y>', True),
                                    ('x', 'See [cid:43-af] below', True), ('Reader crashes', 'It crashes on page 3.', False), ('Fw: x', '', False),
                                    ('Re: x', '## Background\nFrom: here', False), ('Remove it', 'To do: nothing', False)):
            with self.subTest(text):
                self.assertEqual(is_email(title, cut(text)), wanted)


if __name__ == '__main__':
    unittest.main()
