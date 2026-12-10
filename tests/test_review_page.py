"""The ticket's diff in a real WebKit page, over a made-up review (tests/review_page.py), pressing the real controls: five files
read and marked in a row, what's left opened from the tree, marks taken back, and your place kept whatever changes around it."""

import shutil
import threading
import unittest

from tests.review_page import SCROLL, ReviewServer
from tests.test_page import build_page_check
from tests.test_ticket_page import SIZES, probe
from tests.ticket_page import look

# at(): the file at the top; line(): the first line under the header, [file, its text, how far from the top]; same(place): whether that
# line is still there, to a pixel, or what is there now.
HELPERS = """
const D = () => WB.reviewPage.openDesk(), name = (path) => path.split('/').pop().replace('.dart', '');
const paper = () => $('.cr-paper'), from = (element) => Math.round(element.getBoundingClientRect().top - paper().getBoundingClientRect().top);
const section = (file) => [...document.querySelectorAll('.cr-file')].find((each) => name(each.dataset.path) === file);
const row = (file) => [...document.querySelectorAll('.cr-tree [data-file]')].find((each) => name(each.dataset.file) === file);
const folder = (path) => $(`.cr-tree .cr-go[title="${path}"]`).parentElement;
const at = () => name(D().current.peek());
const lines = () => [...document.querySelectorAll('.cr-line')].map((each) => [name(each.closest('.cr-file').dataset.path), each.querySelector('.cr-c:last-child')?.textContent.trim(), from(each)]);
const line = () => lines().find((each) => each[2] >= 37);
const same = (place) => lines().some((each) => each[0] === place[0] && each[1] === place[1] && Math.abs(each[2] - place[2]) <= 1) || [place, line()];
const scroll = async (to) => { paper().scrollTop = to; await wait(); };
const progress = () => $('.cr-progress').textContent.trim();
const level = (which) => $(`[data-level=${which}]`);
const go = async (which) => { level(which).click(); await until(() => D().shown.peek().level === which, which); await wait(); };
await until(() => $('.cr-line'), 'the diff'); await wait(400);
"""


@unittest.skipUnless(shutil.which('xcrun'), 'needs Xcode command line tools to build tools/page-check.swift')
class ReviewPageTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        build_page_check()

    maxDiff = None

    def see(self, server, address, body, size=SIZES[0], helpers=HELPERS):
        report = look(server, address, probe(helpers + body), size, seconds='1', frames=True)
        self.assertEqual(report['errors'], [], report)
        self.assertEqual([r for r in report['requests'] if r['status'] in (0, 500)], [], report)
        self.assertNotIsInstance(report['probe'], (str, type(None)), report)
        return report['probe']

    def test_five_files_in_a_row_by_pointer(self):
        """Job 3: the pointer stays where it is; each press marks the file and brings the next one's button under it."""
        for size in SIZES:
            with self.subTest(size=size), ReviewServer(review=False) as server:
                found = self.see(server, '#t/101/355', """
                  const at0 = $('.cr-mark').getBoundingClientRect(), x = at0.left + at0.width / 2, y = at0.top + at0.height / 2, seen = [];
                  for (let n = 0; n < 5; n += 1) {
                    await scroll(paper().scrollTop + 150); // reading it
                    const button = document.elementFromPoint(x, y).closest('.cr-mark');
                    const file = name(button.closest('.cr-file').dataset.path);
                    button.click(); await wait(600);
                    const next = document.elementFromPoint(x, y).closest('.cr-mark');
                    seen.push([file, next.textContent.trim(), next.closest('.cr-file') === section(at()), Math.abs(from(section(at()))) <= 1, line()[2] < 80]);
                  }
                  return [seen, at(), progress(), $('.cr-c').offsetWidth];""", size)
                names = ['network_file_0', 'network_file_1', 'network_file_2', 'new_interceptor', 'datasources_file_0']
                self.assertEqual(found[0], [[one, 'Mark reviewed', True, True, True] for one in names])
                self.assertEqual(found[1:3], ['datasources_file_1', '5 of 19 reviewed'])
                self.assertGreaterEqual(found[3], 680 if size == SIZES[0] else 520, 'room for code')
                self.assertEqual(len(server.review_data()['approved']), 5)

    def test_five_files_in_a_row_by_keyboard(self):
        with ReviewServer(review=False) as server:
            self.assertEqual(self.see(server, '#t/101/355', """
              const seen = [];
              for (let n = 0; n < 5; n += 1) { await press('x'); await wait(300); seen.push([at(), from(section(at()))]); }
              await press('j'); seen.push(at()); await press('k'); seen.push(at());
              $('[data-panel=git] .tf-tab').click(); await wait(400); await press('x'); await press('j'); await press('Escape');
              seen.push(at(), progress());
              section(at()).querySelector('.cr-mark').focus(); document.activeElement.click(); await wait(500);
              return [...seen, at(), document.activeElement.closest('.cr-file') === section(at())];"""),
                             [['network_file_1', 0], ['network_file_2', 0], ['new_interceptor', 0], ['datasources_file_0', 0], ['datasources_file_1', 0],
                              'datasources_file_2', 'datasources_file_1', 'datasources_file_1', '5 of 19 reviewed', 'datasources_file_2', True])

    def test_whats_left_is_seen_in_the_tree_and_opened(self):
        """Job 16, by pointer and from the keyboard, at each level."""
        with ReviewServer() as server:
            self.assertEqual(self.see(server, '#t/101/355', """
              const left = () => document.querySelectorAll('.cr-tree .cr-left').length, seen = [progress(), left()];
              const open = async (file, button = row(file).querySelector('.cr-go')) => { button.click(); await wait(500); seen.push([at(), from(section(file)) <= 1, D().level.peek()]); };
              await open('usecases_file_1');
              await press('2'); await wait(400); seen.push(D().level.peek(), left(), !!section('network_file_0'));
              const keyed = row('widgets_file_2').querySelector('.cr-go'); keyed.focus(); seen.push(document.activeElement === keyed); await open('widgets_file_2', keyed);
              await press('3'); await until(() => D().shown.peek().level === 'uncommitted', 'uncommitted'); await wait(); seen.push(left());
              await open('network_file_2');   // not uncommitted: opens All changes
              await open('network_file_0');   // reviewed: unfolds
              return [...seen, !!section('network_file_0').querySelector('.cr-line')];"""),
                             ['3 of 19 reviewed', 16, ['usecases_file_1', True, 'all'], 'since', 16, False, True, ['widgets_file_2', True, 'since'], 3,
                              ['network_file_2', True, 'all'], ['network_file_0', True, 'all'], True])

    def test_marks_are_taken_back(self):
        """Undo, the button itself, and a folder's box; a file reviewed before goes back to that review."""
        with ReviewServer() as server:
            before = server.review_data()['approved']
            self.assertEqual(self.see(server, '#t/101/355', """
              const seen = [], changed = 'datasources_file_2', says = () => section(changed).querySelector('.cr-since')?.textContent || null;
              const undo = async () => { [...document.querySelectorAll('.toast-undo')].pop().click(); await wait(900); };
              row(changed).querySelector('.cr-go').click(); await wait(400); await scroll(paper().scrollTop + 200);
              const place = line(); seen.push(says());
              section(changed).querySelector('.cr-mark').click(); await wait(900); seen.push(at(), progress());
              await undo(); seen.push(progress(), says(), same(place));
              section(changed).querySelector('.cr-mark').click(); await wait(900);
              row(changed).querySelector('.cr-box').click(); await wait(900); seen.push(progress(), says());
              const box = () => folder('lib/core/network').querySelector('.cr-box');
              seen.push(box().ariaChecked); box().click(); await wait(900); seen.push(box().ariaChecked, progress());
              await undo(); return [...seen, box().ariaChecked, progress()];"""),
                             ['Changed since you reviewed it.Only what changed since', 'repositories_file_0', '4 of 19 reviewed',
                              '3 of 19 reviewed', 'Changed since you reviewed it.Only what changed since', True,
                              '3 of 19 reviewed', 'Changed since you reviewed it.Only what changed since',
                              'mixed', 'true', '5 of 19 reviewed', 'mixed', '3 of 19 reviewed'])
            self.assertEqual(server.review_data()['approved'], before)

    def test_reviewed_means_the_whole_file(self):
        with ReviewServer() as server:
            self.assertEqual(self.see(server, '#t/101/355/uncommitted', """
              const seen = [], button = (file) => section(file).querySelector('.cr-mark');
              seen.push(/^See the rest \\(\\d+ lines\\)$/.test(button('datasources_file_1').textContent.trim()));
              row('datasources_file_1').querySelector('.cr-go').click(); await wait(400); await press('x'); await until(() => D().shown.peek().level === 'all', 'all'); await wait();
              seen.push(at(), button('datasources_file_1').textContent.trim(), progress());
              const link = (file) => section(file).querySelector('.cr-since .link-button');
              row('datasources_file_2').querySelector('.cr-go').click(); await wait(400);
              for (let n = 0; n < 2; n += 1) { link('datasources_file_2').click(); await wait(600); seen.push(D().level.peek(), at(), section('datasources_file_2').querySelector('.cr-stat').textContent); }
              return seen;"""),
                             [True, 'datasources_file_1', 'Mark reviewed', '3 of 19 reviewed', 'since', 'datasources_file_2', '+1 −0', 'all', 'datasources_file_2', self.stat(server, 5)])

    @staticmethod
    def stat(server, index):
        file = next(file for file in server.changes()['files'] if file['path'] == server.paths[index])
        return f"+{file['additions']} −{file['deletions']}"

    def test_the_place_is_kept(self):
        """The same line at the same height: across levels, side by side, a screen, another ticket and a reload."""
        for size in SIZES:
            with self.subTest(size=size), ReviewServer() as server:
                found = self.see(server, '#t/101/355', """
                  row('usecases_file_0').querySelector('.cr-go').click(); await wait(400); await scroll(paper().scrollTop + 330);
                  const place = line(), seen = {}, check = (what) => { seen[what] = same(place); };
                  await go('since'); check('since'); await go('uncommitted'); await go('all'); check('back from a level without it');
                  await press('s'); await wait(500); seen.split = [$('.cr-two') !== null, line()[0] === place[0]];
                  await press('s'); await wait(500); check('one column again');
                  $('[data-panel=git] .tf-tab').click(); await wait(500); seen.back = $('.tf-back').textContent; await press('Escape'); check('a screen');
                  location.hash = '#t/101/361'; await wait(900); seen.other = !!$('.cr-paper'); location.hash = '#t/101/355'; await until(() => $('.cr-line'), 'the diff'); await wait(900); check('another ticket');
                  const again = Object.assign(document.createElement('iframe'), { src: location.href }); again.style.cssText = 'position:fixed;inset:0;border:0;width:100vw;height:100vh';
                  document.body.append(again); await until(() => again.contentDocument?.querySelector('.cr-line'), 'the page again'); await wait(1500);
                  const top = again.contentDocument.querySelector('.cr-paper').getBoundingClientRect().top;
                  const there = [...again.contentDocument.querySelectorAll('.cr-line')].map((each) => [each.querySelector('.cr-c').textContent.trim(), each.getBoundingClientRect().top - top]);
                  seen.reload = there.some((each) => each[0] === place[1] && Math.abs(each[1] - place[2]) < 2) || [place, there.find((each) => each[1] >= 37)];
                  return seen;""", size)
                self.assertRegex(found.pop('back'), r'^Back to the changesusecases_file_0\.dart:\d+$')
                self.assertEqual(found, {'since': True, 'back from a level without it': True, 'split': [True, True], 'one column again': True, 'a screen': True,
                                         'other': False, 'another ticket': True, 'reload': True})

    def test_the_place_is_kept_while_files_change(self):
        """Lines come in above the one you read, in its own file and in one before it."""
        with ReviewServer() as server:
            def change():
                for index in (2, 9):
                    server.edit(server.paths[index], lambda text: '// more\n' * 25 + text)
            threading.Timer(7, change).start()
            self.assertEqual(self.see(server, '#t/101/355', """
              row('usecases_file_0').querySelector('.cr-go').click(); await wait(400); await scroll(paper().scrollTop + 330);
              const place = line(), changed = () => D().files.peek().filter((file) => file.hunks.some((hunk) => hunk.lines.some((each) => each.text === '// more'))).length;
              for (let n = 0; n < 40 && changed() < 2; n += 1) { WB.emit('chat-tool-done', {}); await wait(400); }
              await wait(600); return [changed(), same(place)];"""), [2, True])

    def test_the_end_stays_and_offers_a_second_pair_of_eyes(self):
        with ReviewServer() as server:
            self.assertEqual(self.see(server, '#t/101/355', """
              for (let n = 0; n < 3; n += 1) await scroll(1e7);
              const end = [paper().scrollTop >= paper().scrollHeight - paper().clientHeight - 1, at()], real = window.fetch, sent = [];
              // The button after the last file: what it asks for, without asking.
              window.fetch = (url, options) => (String(url).includes('/api/review/self') ? (sent.push(JSON.parse(options.body)), Promise.reject(new Error('not in a test'))) : real(url, options));
              $('.cr-after .arm').click(); await wait(400);
              return [...end, sent.map((body) => [body.projectId, body.iid, body.level])];"""), [True, 'data_file_2', [[101, 355, 'all']]])

    def test_merged_is_read_only(self):
        with ReviewServer() as server:
            server.merge_348()
            self.assertEqual(self.see(server, '#t/101/348', """
              const home = location.hash, seen = [$('.cr-merged').textContent, document.querySelectorAll('.cr-mark, .cr-box, .cr-levels, .arm.cr-after').length, !!$('.cr-line')];
              row('network_file_1').querySelector('.cr-go').click(); await wait(500); seen.push(at(), !!section('network_file_1').querySelector('.cr-line'));
              await press('x'); await press('2'); return [...seen, location.hash === home, D().level.peek()];""", helpers=HELPERS.replace("$('.cr-line'), 'the diff'", "$('.cr-file'), 'the diff'")),
                             ['What was merged', 0, False, 'network_file_1', True, True, 'all'])
            self.assertEqual(server.review_data('101-348').get('approved', {}), {})

    def test_merged_commits_that_come_late(self):
        with ReviewServer() as server:
            threading.Timer(6, server.merge_348).start()
            self.assertEqual(self.see(server, '#t/101/348', """
              const says = $('.cr-end p').textContent;
              for (let n = 0; n < 30 && !$('.cr-file'); n += 1) { $('.cr-end .button')?.click(); await wait(500); }
              return [says, document.querySelectorAll('.cr-file').length > 10];""", helpers=HELPERS.replace("$('.cr-line'), 'the diff'", "$('.cr-end p'), 'the note'")),
                             ["!170's commits couldn't be fetched from GitLab: see its changes there.", True])

    def test_nothing_left(self):
        with ReviewServer() as server:
            server.mark(server.changes()['files'])
            self.assertEqual(self.see(server, '#t/101/355/since', """
              const seen = [$('.cr-end h2').textContent, $('.cr-end').textContent.includes('Open Git'), progress()];
              [...document.querySelectorAll('.cr-end .button')][0].click(); await wait(400); return [...seen, D().level.peek()];""",
                                      helpers=HELPERS.replace("$('.cr-line'), 'the diff'", "$('.cr-end'), 'the end'")),
                             ['You have reviewed everything', True, '19 of 19 reviewed', 'all'])

    def test_a_hundred_files_scroll_smoothly(self):
        """Every frame's lines are there, none is thrown back, and hardly any frame is late (measured: none over 25 ms)."""
        with ReviewServer(files=20, review=False) as server:
            found = look(server, '#t/101/355', SCROLL, seconds='0.5', frames=True)['probe']
            self.assertGreater(found['files'], 100)
            for name in ('reading', 'fast', 'back', 'flung'):
                with self.subTest(name):
                    self.assertEqual((found[name]['empty'], found[name]['jumps']), (0, []))
                    self.assertLess(found[name]['over50ms'], 6, found[name])


if __name__ == '__main__':
    unittest.main()
