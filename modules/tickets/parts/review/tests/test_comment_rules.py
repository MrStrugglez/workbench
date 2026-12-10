"""The comments' rules (docs/ticket-revamp/specs/comments.md): whose move each one is, the one order, where to go once one is dealt
with, where it shows at each level. Those of the page (web/domain/review-threads.js) run in macOS's own JavaScript; what the page
and the server both count, they count alike."""

import itertools
import json
import shutil
import unittest

import wb_next_step
from test_review_rules import run
from wb_private_comments import waits_for_you

HELPERS = """
const O = R.order;
const ids = (list) => list.map((thread) => thread.id);
const add = (n, text) => ({ type: 'add', old: null, new: n, text }), del = (n, text) => ({ type: 'del', old: n, new: null, text });
const file = (path, lines, more = {}) => ({ path, oldPath: path, status: 'M', hunks: [{ lines }], ...more });
const thread = (id, state, path = null, line = null, more = {}) => ({ id, state, path, side: 'new', line, endLine: line, text: null, code: [], ...more });
"""


def rules(body):
    return run(HELPERS + body)


def replies(*who):
    return [{'who': name.split()[0], 'body': 'x', 'at': n, **({'draft': True} if 'draft' in name else {})} for n, name in enumerate(who)]


@unittest.skipUnless(shutil.which('osascript'), 'needs macOS')
class WhoseMoveTest(unittest.TestCase):
    def test_private_comments_count_alike_on_the_page_and_the_server(self):
        words = [(), ('claude',), ('you draft',), ('you',), ('claude', 'you draft'), ('claude', 'you'), ('you draft', 'claude'), ('claude', 'you', 'claude')]
        saved = [{'id': f'c{n}', 'path': 'a', 'side': 'new', 'line': 1, 'endLine': 1, 'snippet': [], 'body': 'b', 'status': status, 'round': round_,
                  'replies': replies(*who), **({'by': 'claude'} if by else {})}
                 for n, (status, by, round_, who) in enumerate(itertools.product(('draft', 'open', 'resolved', 'suggested'), (False, True), (None, 2), words))]
        states = rules(f'return {json.dumps(saved)}.map((each) => O.fromPrivate(each).state);')
        self.assertEqual([state == 'back' for state in states], [waits_for_you(each) for each in saved])
        self.assertEqual(sum(state == 'back' for state in states), sum(map(waits_for_you, saved)))

    def test_private_states(self):
        base = {'id': 'c1', 'path': 'a', 'side': 'new', 'line': 1, 'body': 'b', 'round': 1}
        cases = [('draft', ()), ('open', ()), ('open', ('claude',)), ('open', ('claude', 'you draft')), ('open', ('claude', 'you')), ('resolved', ('claude',))]
        found = rules(f"return {json.dumps([{**base, 'status': status, 'replies': replies(*who)} for status, who in cases])}.map((each) => O.fromPrivate(each).state);")
        self.assertEqual(found, ['next', 'out', 'back', 'next', 'out', 'done'])

    GITLAB = """
      const gitlab = (more, about = {}) => O.fromGitLab({ id: 'd1', short: 'gd1', resolvable: true, resolved: false, waits: true, path: null, side: 'old', line: null, lineText: null,
        resolvedBy: null, notes: [{ author: 'Lena', mine: false, body: 'Why?', at: '2026-12-08T10:00:00Z' }], ...more }, { review: null, working: false, ...about });
      const round = (answers) => ({ rounds: [{ number: 3, comments: ['gd1'] }, { number: 4, comments: ['c2'] }], gitlab: { gd1: answers } });
      const late = { round: 3, body: 'It did.', at: Date.parse('2026-12-08T11:00:00Z') };"""

    def test_gitlab_states_follow_the_servers_word(self):
        self.assertEqual(rules(self.GITLAB + """
          return [gitlab({}), gitlab({ waits: false }), gitlab({ waits: false, resolved: true }), gitlab({ waits: true, resolvable: false }), gitlab({ waits: false, resolvable: false })]
            .map((each) => each.state);"""), ['answer', 'last', 'done', 'answer', 'done'])

    def test_handing_one_to_claude_answers_nobody(self):
        """With Claude while he works; once he stops, the colleague waits again, whatever he answered you (states.md, part 3, 5)."""
        self.assertEqual(rules(self.GITLAB + """
          const look = (each) => [each.state, each.canHand, each.answers.length];
          return [look(gitlab({}, { review: round([]), working: true })), look(gitlab({}, { review: round([]) })), look(gitlab({}, { review: round([late]), working: true })),
                  look(gitlab({}, { review: round([late]) })), look(gitlab({ notes: [{ author: 'Lena', mine: false, body: 'And now?', at: '2026-12-08T12:00:00Z' }] }, { review: round([late]) }))];"""),
                         [['out', False, 0], ['answer', True, 0], ['answer', False, 1], ['answer', False, 1], ['answer', True, 1]])

    def test_the_one_who_waits_longest_is_the_one_my_tickets_names(self):
        me, lena, tom = ({'username': name.lower(), 'name': name, 'bot': False} for name in ('Me', 'Lena Novak', 'Tom Baker'))
        mr = {'author': me, 'reviewers': [], 'approvedBy': [], 'threads': [
            {'id': str(n), 'resolvable': True, 'resolved': False, 'notes': [{'who': who, 'at': f'2026-12-08T{at}:00:00Z'}]} for n, (who, at) in enumerate([(tom, 12), (lena, 11), (tom, 10)])]}
        [first, *_] = wb_next_step.answer_lines(mr, 'me', True)
        self.assertEqual(first['text'], 'Answer Tom')
        waiting = [{'id': thread['id'], 'state': 'answer', 'lastAt': last['at']} for thread, last in wb_next_step.to_answer(mr['threads'], 'me', True)]
        self.assertEqual(rules(f'return [O.longest({json.dumps(waiting)}), O.longest([])];'), ['2', None])


@unittest.skipUnless(shutil.which('osascript'), 'needs macOS')
class OrderTest(unittest.TestCase):
    LIST = """
      const files = [file('lib/b.dart', [add(1, 'one'), add(2, 'two'), add(3, 'three')]), file('a.dart', [add(1, 'x'), add(2, 'y')])];
      const list = O.sorted([thread('done', 'done', 'a.dart', 1), thread('general', 'answer'), thread('a2', 'answer', 'a.dart', 2), thread('gone file', 'answer', 'old.dart', 1), thread('last', 'last', 'a.dart', 1),
        thread('b3', 'back', 'lib/b.dart', 3), thread('b1', 'back', 'lib/b.dart', 1), thread('out', 'out', 'a.dart', 1), thread('a1', 'answer', 'a.dart', 1), thread('next', 'next', 'lib/b.dart', 2)], files);"""

    def test_one_order(self):
        self.assertEqual(rules(self.LIST + 'return ids(list);'), ['a1', 'a2', 'gone file', 'general', 'b1', 'b3', 'next', 'out', 'last', 'done'])

    def test_the_counter(self):
        self.assertEqual(rules(self.LIST + """
          const calm = list.filter((each) => each.state !== 'answer');
          return [O.counter(list, null), O.counter(list, 'a2'), O.counter(list, 'done'), O.counter(calm, null), O.counter(list.slice(-1), null), O.counter([list[6]], null)]
            .map((each) => [each.text, each.stuck]);"""),
                         [['9 comments, 6 for you', True], ['2 of 9 comments', True], ['9 comments, 6 for you', True], ['5 comments, 2 for you', False], ['1 resolved', False], ['1 comment', False]])

    def test_next_and_previous_go_round_the_open_ones(self):
        self.assertEqual(rules(self.LIST + """
          return [O.step(list, null, 1), O.step(list, null, -1), O.step(list, 'a1', 1), O.step(list, 'last', 1), O.step(list, 'a1', -1), O.step(list, 'done', 1), O.step(list.slice(-1), null, 1)];"""),
                         ['a1', 'last', 'a2', 'a1', 'last', 'a1', None])

    def test_after_one_is_dealt_with(self):
        """The next for you, else the one before, else nothing left."""
        self.assertEqual(rules(self.LIST + """
          return [O.after(list, 'a1'), O.after(list, 'b3'), O.after(list, 'last'), O.after(list.filter((each) => each.state !== 'answer' && each.id !== 'b3'), 'b1'), O.after(list, 'not there')];"""),
                         ['a2', 'b1', 'b3', None, 'a1'])


@unittest.skipUnless(shutil.which('osascript'), 'needs macOS')
class PlacesTest(unittest.TestCase):
    FILE = """
      const lines = [...same(1, 5), del(6, 'was'), add(6, 'is'), add(7, 'more'), ...same(7, 3).map((line) => ({ ...line, new: line.new + 1 }))];
      const files = [file('a.dart', lines)];
      const on = (line, text, side = 'new') => thread('t', 'back', 'a.dart', line, { side, text, code: [text] });"""

    def test_where_a_thread_shows_at_each_level(self):
        self.assertEqual(rules(self.FILE + """
          const where = (each, level, shown) => { const found = O.whereIs(each, { files, level, shown }); return found && [found.level, found.line?.text ?? null]; };
          const uncommitted = [...same(1, 5), del(6, 'was'), ...same(6, 3)];
          return [where(on(6, 'is'), 'since', lines), where(on(6, 'is'), 'uncommitted', null), where(on(6, 'is'), 'uncommitted', uncommitted), where(on(6, 'gone now'), 'all', lines),
                  where(on(6, 'was', 'old'), 'uncommitted', uncommitted), where(on(3, 'line 3', 'old'), 'since', lines), where(thread('g', 'answer'), 'all', null),
                  where(thread('g', 'answer', 'other.dart', 2), 'all', null)];"""),
                         [['since', 'is'], ['all', 'is'], ['all', 'is'], ['all', None], ['uncommitted', 'was'], ['all', 'line 3'], None, None])

    def test_the_code_a_comment_is_about(self):
        self.assertEqual(rules(self.FILE + """
          const code = (each) => { const found = O.codeOf(lines, each); return [found.gone, found.number, found.lines.map((line) => line.text)]; };
          return [code(on(7, 'more')), code({ ...on(2, 'more'), endLine: 7 }), code(on(6, 'was', 'old')), code(on(7, 'as it was'))];"""),
                         [[False, 7, ['line 4', 'line 5', 'is', 'more']], [False, 7, ['line 2', 'line 3', 'line 4', 'line 5', 'is', 'more']],
                          [False, 6, ['line 3', 'line 4', 'line 5', 'was']], [True, None, ['line 5', 'is', 'as it was']]])

    def test_lines_picked_either_way_round(self):
        self.assertEqual(rules(self.FILE + """
          const pick = (a, b) => { const found = O.range(lines, lines[a], lines[b]); return [found.side, found.line, found.endLine, found.code]; };
          return [pick(6, 6), pick(7, 3), pick(4, 5), pick(5, 5)];"""),
                         [['new', 6, 6, ['is']], ['new', 4, 7, ['line 4', 'line 5', 'is', 'more']], ['old', 5, 6, ['line 5', 'was']], ['old', 6, 6, ['was']]])

    def test_a_line_not_pushed_takes_only_a_private_comment(self):
        self.assertEqual(rules("""
          const some = { layers: { uncommitted: [4], local: [7] } };
          return [[1, 'new', 'since'], [4, 'new', 'all'], [7, 'new', 'all'], [4, 'old', 'all'], [4, 'old', 'uncommitted']].map(([endLine, side, level]) => Boolean(O.whyPrivate(some, { side, endLine, level })))
            .concat(Boolean(O.whyPrivate(some, { side: 'new', endLine: 1, level: 'all', unsure: true })));"""),
                         [False, True, True, False, True, True])

    def test_the_box_follows_its_line_or_says_it_cant(self):
        """Lines above it, the same text elsewhere, a copy left where the line itself went, and a file that repeats itself."""
        self.assertEqual(rules("""
          const text = (words) => words.map((each, i) => ({ type: 'context', old: i + 1, new: i + 1, text: each }));
          const block = (n) => [`start ${n}`, `a ${n}`, `b ${n}`, 'same', `c ${n}`, `d ${n}`, `e ${n}`];
          const before = text([1, 2, 3].flatMap(block)), box = { path: 'a', version: 'v1', ...O.range(before, before[9], before[10]) };
          const to = (words) => { const found = O.follow(text(words), box, 'v2'); return [found.line, found.endLine, found.unsure, found.version]; };
          const again = text(Array(60).fill('x')), many = { path: 'a', version: 'v1', ...O.range(again, again[30], again[30]) };
          return [to([...block(0), ...[1, 2, 3].flatMap(block)]), to([...block(1), 'new', ...block(2), ...block(3)]), to([...block(1), ...block(3)]), to([1, 3, 2].flatMap(block)),
                  O.follow(again, many, 'v1').unsure, O.follow(again, many, 'v2').unsure];"""),
                         [[17, 18, False, 'v2'], [11, 12, False, 'v2'], [10, 11, True, 'v1'], [17, 18, False, 'v2'], False, True])

    def test_the_box_keeps_to_its_code_and_keeps_its_stretch_open(self):
        self.assertEqual(rules("""
          const lines = [...same(1, 30), add(31, 'new')], box = { side: 'new', line: 4, endLine: 5, text: 'line 8' };
          const found = R.rows.of(lines, { box }), gone = R.rows.of(lines, { box: { ...box, text: 'not there' } });
          const rows = flat(found);
          return [rows.filter((row) => row.box).map((row) => row.line.text), rows.some((row) => row.gap), found.moved, found.boxGone, found.gone.length, gone.moved, gone.boxGone,
                  rows.filter((row) => R.rows.isWithin(row, { ...box, line: 7, endLine: 8 })).length];"""),
                         [['line 8'], False, 3, False, 0, None, True, 2])


if __name__ == '__main__':
    unittest.main()
