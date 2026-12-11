"""My tickets in a real WebKit page, over a usual day's tickets (tests/my_tickets_page.py): the square's strip, the dropdown, its
filter and pages, the large tab, and the keys."""

import shutil
import unittest

from tests.my_tickets_page import day
from tests.test_page import build_page_check
from tests.test_ticket_page import probe
from tests.ticket_page import TicketServer, look

READY = """const T = WB.tickets, d = T.drop, text = (q) => $(q)?.textContent.replace(/\\s+/g, ' ').trim() ?? null;
  const all = (q) => [...document.querySelectorAll(q)].map((e) => e.textContent.replace(/\\s+/g, ' ').trim());
  const toast = () => all('.toast').pop(), chosen = () => text('.mt-row.is-chosen em'), at = () => T.address.read(location.hash).iid;
  const type = async (words) => { const input = $('.mt-filter input'); input.value = words; input.dispatchEvent(new Event('input', { bubbles: true })); await wait(); };
  await until(() => T.mine.state.value.data?.at && $('.mt-tab-next .mt-says') && /\\+/.test(text('.mt-tab-next')), 'the next step');
"""


@unittest.skipUnless(shutil.which('xcrun'), 'needs Xcode command line tools to build tools/page-check.swift')
class MyTicketsPageTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        build_page_check()
        cls.server = TicketServer(extra=day()).__enter__()

    @classmethod
    def tearDownClass(cls):
        cls.server.__exit__()

    def see(self, body, size='1512x945', allowed=()):
        report = look(self.server, '#t/101/355', probe(READY + body), size, seconds='2', frames=True)
        self.assertEqual(report['errors'], [], report)
        bad = [r for r in report['requests'] if r['status'] in (0, 500) and not any(part in r['url'] for part in ('/api/changes', *allowed))]
        self.assertEqual(bad, [], report)
        return report['probe']

    def test_the_bar_says_the_state_the_next_step_and_who_else_is_stuck(self):
        self.assertEqual(self.see("""return [text('.mt-tab-state'), text('.mt-tab-next'), text('.mt-strip'), $('.mt-strip').dataset.line.split('\\n')[1],
          $('.tf-list').offsetWidth, $('.tf-list > .tf-tab').offsetHeight, $('.mt-strip').offsetHeight];"""),
                         ['In review', 'Answer Lena+4', '#352+1', 'Conflicts with develop', 76, 40, 24])

    def test_a_narrow_tab_keeps_the_next_step_under_a_title_on_one_line(self):
        body = """const top = (q) => Math.round($(q).getBoundingClientRect().top), tab = $('.tf-wide');
          const seen = []; for (const width of [256, 255, 177]) { tab.style.flex = `0 0 ${width + 1}px`; await wait();
            seen.push([top('.mt-tab-next') > top('.mt-tab-title'), $('.mt-tab-title').offsetHeight]); } return seen;"""
        self.assertEqual(self.see(body, '1280x800'), [[False, 34], [True, 17], [True, 17]])

    def test_the_groups_in_order_with_merged_folded(self):
        self.assertEqual(self.see("""await press('o'); const heads = all('.mt-heading'), rows = all('.mt-row em');
          const focused = document.activeElement.matches('.mt-filter input'); $('button.mt-fold').click(); await wait();
          return [heads, rows, focused, all('.mt-row em').length, chosen()];"""),
                         [['Your turn4', 'Waiting1', 'Assigned1', 'Merged5Hand 3 to testing…'], ['#352', '#14', '#355', '#351', '#353', '#1166'], True, 11, None])

    def test_o_then_return_goes_back_and_b_and_y_go_where_they_say(self):
        self.assertEqual(self.see("""const seen = [];
          await press('b'); seen.push(toast());
          await press('y'); await until(() => at() === 352, '352'); await wait(600); seen.push(at());
          await press('o'); seen.push($('.mt-filter input').placeholder, chosen()); await press('Enter'); await wait(600); seen.push(at(), !!$('.tf-drop'));
          await until(() => document.activeElement.matches('.tf-centre'), 'the focus on the diff');
          await press('b'); await wait(600); seen.push(at(), localStorage.getItem('workbench.tickets.previous'));
          return seen;"""), ['No other ticket was open yet', 352, 'Filter, or Return to go back to #355', '#355', 355, False, 352, '101-352 101-355'])

    def test_filtering_chooses_a_number_typed_and_arrows_go_round(self):
        self.assertEqual(self.see("""await press('o'); const seen = [];
          await type('app 14'); seen.push(chosen());
          await type('REMOV'); await until(() => $('.mt-free'), 'tickets nobody has'); seen.push(chosen(), all('.mt-row em'), all('.mt-free em'), text('.mt-row mark'));
          await press('ArrowUp'); seen.push(chosen()); await press('ArrowDown'); seen.push(chosen());
          await type('parental'); seen.push(text('.mt-row.is-chosen')); await press('Enter'); await wait(); seen.push(all('.menu .menu-label').length);
          return seen;"""), ['#14', '#14', ['#14', '#1166', '#354'], ['#349', '#330'], 'Remov', '#354', '#14', 'New ticket “parental”', 3])

    def test_escape_leaves_the_page_then_the_filter_then_the_dropdown(self):
        self.assertEqual(self.see("""await press('o'); await type('remov'); d.page.value = 'how'; await wait(); const seen = [];
          const now = () => [d.open.value, d.page.value, d.typed.value]; seen.push(now());
          for (let n = 0; n < 3; n += 1) { await press('Escape'); seen.push(now()); }
          return [...seen, document.activeElement.matches('.tf-list > .tf-tab')];"""),
                         [[True, 'how', 'remov'], [True, 'list', 'remov'], [True, 'list', ''], [False, 'list', ''], True])

    def test_nothing_moves_under_you(self):
        self.assertEqual(self.see("""await press('o'); await wait(600); T.askMine = async () => undefined;
          const now = T.mine.state.value.data, before = all('.mt-row em');
          $('.mt-strip').dispatchEvent(new PointerEvent('pointerenter')); await wait();
          const merged = { who: 'others', stuck: false, lines: [{ text: 'Waiting for Tom', kind: 'waiting', opens: 'mr' }] };
          const rows = now.tickets.map((row) => (row.iid === 352 ? { ...row, group: 'waiting', next: merged } : row)).reverse();
          T.mine.set({ ...now, tickets: rows }); await wait();
          const during = [all('.mt-row em').join() === before.join(), text('.mt-row .mt-next'), text('.mt-strip')];
          $('.mt-strip').dispatchEvent(new PointerEvent('pointerleave')); await wait(); during.push(text('.mt-strip'));
          d.hide(); await wait(); d.show(); await wait(); return [...during, all('.mt-row em').join() === before.join()];"""),
                         [True, 'Waiting for Tom', '#352+1', '#14', False])

    def test_cards_that_did_not_move_stay_and_can_be_tried_again(self):
        seen = self.see("""await press('o'); $('.mt-merged .link-button').click(); await wait(); const seen = [all('.mt-tick em'), text('.mt-footer .button')];
          $('.mt-footer .button').click(); await until(() => /again/.test(text('.mt-footer .button')), 'the answer');
          seen.push(all('.mt-tick em'), text('.mt-footer .button'), !!$('.mt-tick .error-text').textContent);
          $('.mt-tick input').click(); await wait(); seen.push($('.mt-footer .button').disabled); return seen;""")
        self.assertEqual(seen, [['#348', '#347', '#354'], 'Hand 3 to testing', ['#347'], 'Try 1 again', True, True])

    def test_when_every_card_moved_the_list_shows_merged(self):
        self.assertEqual(self.see("""await press('o'); $('.mt-merged .link-button').click(); await wait(); document.querySelectorAll('.mt-tick input')[1].click(); await wait();
          $('.mt-footer .button').click(); await until(() => $('button.mt-fold'), 'the list'); return [toast(), d.unfolded.value];"""), ['2 tickets handed to testing', True])

    def test_a_ticket_someone_else_took_says_so_under_its_row(self):
        self.assertEqual(self.see("""await press('o'); await type('349'); await until(() => $('.mt-take'), 'the ticket'); $('.mt-take').click();
          await until(() => $('.mt-free .act-error'), 'why not'); return text('.mt-free .act-error');"""), '#349 is already assigned to Tom Baker')

    def test_the_next_step_on_the_screen_opens_its_place(self):
        self.assertEqual(self.see("""await press('i'); await until(() => $('.mt-step'), 'the screen'); $('.mt-step').click(); await wait(); const seen = [location.hash];
          location.hash = '#t/101/352/ticket'; await until(() => text('.mt-step') === 'Conflicts with develop', '352'); $('.mt-step').click(); await wait(); seen.push(location.hash);
          location.hash = '#t/101/351/ticket'; await until(() => text('.mt-step') === 'Merge it', '351'); $('.mt-step').click(); await wait(); seen.push(location.hash);
          location.hash = '#t/101/354/ticket'; await until(() => $('[data-hand]') && WB.state.workspace?.key === '101-354', '354'); $('.mt-step').click(); await until(() => document.activeElement.matches('[data-hand]'), 'the focus'); seen.push(true);
          return seen;"""), ['#t/101/355/comments', '#t/101/352/git', '#t/101/351/merge-request', True])

    def test_start_it_goes_to_the_start_button(self):
        self.assertEqual(self.see("""location.hash = '#t/103/1166/ticket'; await until(() => text('.mt-step') === 'Start it', '1166'); $('.mt-step').click();
          await until(() => document.activeElement.matches('[data-handoff]'), 'the focus'); return screen();"""), None)

    def test_a_question_gets_the_focus_once_its_chat_shows_it(self):
        self.assertEqual(self.see("""T.askMine = async () => undefined; const asks = { who: 'you', stuck: true, lines: [{ text: 'Claude asks you something', kind: 'ask', opens: 'chat' }] };
          T.chats.value = [{ id: 'c1', ticket: '101-355', waiting: 1, state: 'waiting' }]; T.openNext({ ...T.mineRow('101-355'), next: asks });
          setTimeout(() => { const card = document.createElement('div'); card.className = 'permission'; card.append(Object.assign(document.createElement('button'), { className: 'q-option' })); $('#chat').append(card); }, 500);
          await wait(1200); return document.activeElement.className;"""), 'q-option')

    def test_a_ticket_closed_here_stays_open_on_the_page(self):
        self.assertEqual(self.see("""T.askMine = async () => undefined; const gone = (each) => each.iid !== 355, now = T.mine.state.value.data;
          T.mine.set({ ...now, tickets: now.tickets.filter(gone) }); T.list.set(T.list.state.value.data.filter(gone)); T.noteClosed('101-355'); await wait(500);
          return [at(), text('.mt-tab-next'), text('.mt-tab-title em'), WB.selectedTicket().iid];"""), [355, 'Closed', '#355', 355])


if __name__ == '__main__':
    unittest.main()
