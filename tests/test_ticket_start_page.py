"""Starting a ticket in a real WebKit page (tests/start_page.py), with the real mouse button and keys: handing it over, only the branch and merge request,
your own words, a name that's taken, GitLab refusing, Workbench stopping halfway, and the old page's Start work as before. Git is real, GitLab and Claude
are stand-ins."""

import os
import shutil
import signal
import subprocess
import unittest

from tests.start_page import COLUMNS, NAME, StartServer
from tests.test_page import build_page_check
from tests.test_ticket_page import SIZES, probe
from tests.ticket_page import look

TICKET = '#t/101/361'
REFUSED = {'mr': 'glab: 403 Forbidden (HTTP 403)'}
# click(element) presses where it is on screen, if nothing covers it. begin('all'): that button. card(): what's said about the start.
HANDS = """
const hand = (what) => webkit.messageHandlers.hand.postMessage(what);
const click = async (element, times = 1) => {
  if (!element) throw new Error('nothing to press');
  element.scrollIntoView({ block: 'nearest' }); await wait(80);
  const at = element.getBoundingClientRect(), x = at.left + at.width / 2, y = at.top + at.height / 2, there = document.elementFromPoint(x, y);
  if (!element.contains(there)) throw new Error(`covered: ${element.outerHTML.slice(0, 90)} by ${there?.outerHTML.slice(0, 90)}`);
  for (let n = 0; n < times; n += 1) for (const mouse of ['move', 'down', 'up']) await hand({ mouse, x, y });
  await wait(100);
};
const type = async (text) => { document.execCommand('insertText', false, text); await wait(60); };
const button = (id) => $(`[data-start=${id}]`), log = () => $('#chat-log').innerText, card = () => $('.st-card')?.innerText.replace(/\\s*\\n\\s*/g, ' | ') ?? null;
const phase = (name) => until(() => $('.st-card')?.dataset.phase === name, name), hero = () => $('.st-hero h2')?.textContent ?? null;
const bubbles = () => [...document.querySelectorAll('#chat-log .msg.user .msg-text')].map((each) => each.textContent);
const line = async (element) => { element.dispatchEvent(new PointerEvent('pointerover', { bubbles: true })); await wait(60); return $('.line-tip')?.hidden === false ? $('.line-tip').textContent : null; };
const own = async (text) => { await click($('#chat-input')); await type(text); await hand({ key: 'Enter' }); };
const conflicts = () => /conflict/i.test(document.body.innerText);
const answered = () => until(() => /Done/.test($('#chat-log .turn-end')?.textContent), 'Claude');
"""


@unittest.skipUnless(shutil.which('xcrun'), 'needs Xcode command line tools to build tools/page-check.swift')
class TicketStartPageTest(unittest.TestCase):
    maxDiff = None

    @classmethod
    def setUpClass(cls):
        build_page_check()

    def serve(self, config=None, **gitlab):
        self.server = StartServer(config, **gitlab).__enter__()
        self.addCleanup(self.server.__exit__)
        return self.server

    def see(self, body, address=TICKET, size=SIZES[0], refused=(), new_page=True):
        ready = "await until(() => $('.st-hero, .st-card, #chat-log .msg'), 'the chat');" if new_page else ''
        report = look(self.server, address, probe(HANDS + ready + body), size, seconds='1', frames=True, new_page=new_page)
        self.assertEqual(report['errors'], [], report)
        ignored = ('/api/ticket/activity', *refused)
        self.assertEqual([r for r in report['requests'] if r['status'] not in (200, 304) and not any(each in r['url'] for each in ignored)], [], report)
        self.assertNotIsInstance(report['probe'], (str, type(None)), report)
        return report['probe']

    def writes(self):
        return [each['what'] for each in self.server.gitlab()['writes']]

    def assert_nothing_made(self):
        self.assertEqual((self.server.branches(), self.server.branches(self.server.origin), self.server.worktree(), self.writes(), self.server.told()), ([], [], None, [], []))

    # Job 14: start a ticket that has no branch yet

    def test_hand_it_over(self):
        for size in SIZES:
            with self.subTest(size=size):
                self.serve()
                found = self.see("""
                  const before = [hero(), $('.st-name').value, $('#chat-input').placeholder, $('#chat-blocker').hidden, await line(button('all')), await line($('#chat-form .send'))];
                  await click(button('all'), 2);
                  await phase('ready'); await answered(); await wait(1500);
                  return { before, card: card(), bubbles: bubbles(), state: $('.mt-tab-next').closest('.tf-cell').innerText, conflicts: conflicts(), dialog: !!$('dialog[open]'),
                    wide: document.documentElement.scrollWidth <= innerWidth };""", size=size)
                self.assertEqual(found['before'], [
                    'Let Gloop handle this one', NAME, 'Or start with your own words', True,
                    'Makes the branch, its worktree and an open merge request on GitLab, and moves the card to Development: In Progress. Then Gloop does the ticket, and you review '
                    'and commit. No reviewer is asked yet.',
                    'Your own words start it too. They make the branch and worktree on this Mac, and nothing on GitLab. The card stays.'])
                self.assertEqual((found['card'], found['bubbles']), ('Branch, worktree and !88 are ready. The card is in In Progress.', ['Handle this ticket.']))
                self.assertIn('In progress', found['state'])
                self.assertEqual((found['conflicts'], found['dialog'], found['wide']), (False, False, True))
                self.assertEqual((self.writes(), self.server.told()), (['mr', 'card'], ['/handle-ticket']))
                self.assertEqual((self.server.branches(), self.server.branches(self.server.origin)), ([NAME], [NAME]))
                made = self.server.gitlab()['writes'][0]
                self.assertEqual((made['title'], made['description'], made['target_branch'], 'reviewer_ids' in made), ('Remember the last opened chapter', 'Related to #361', 'develop', False))

    def test_nothing_says_conflicts_on_any_screen_before_the_first_commit(self):
        self.serve()
        found = self.see("""
          await click(button('only')); await phase('ready'); await wait(1500);
          const seen = [];
          for (const id of ['mr', 'git', 'ticket']) { WB.tickets.frame.show(id); await wait(1200); seen.push([id, conflicts()]); }
          return seen;""")
        self.assertEqual(found, [['mr', False], ['git', False], ['ticket', False]])
        old = self.see("await until(() => $('.ticket-list, .ticket, [data-key]'), 'the list'); await wait(2000); return { conflicts: conflicts(), says: /No commits yet/.test(document.body.innerText) };", new_page=False)
        self.assertEqual(old, {'conflicts': False, 'says': True})

    def test_your_own_words_stay_on_this_mac_until_the_purple_button(self):
        self.serve()
        found = self.see("""
          await own('Find out where it is kept first.');
          await phase('own'); await answered();
          return { card: card(), bubbles: bubbles(), input: $('#chat-input').value, purple: button('share').matches('.public') };""")
        self.assertEqual(found, {'card': 'Branch and worktree made on this Mac. Nothing is on GitLab. | Push it, make the merge request, card to In Progress',
                                 'bubbles': ['Find out where it is kept first.'], 'input': '', 'purple': True})
        self.assertEqual((self.writes(), self.server.branches(self.server.origin), self.server.told()), ([], [], ['Find out where it is kept first.']))
        found = self.see("await click(button('share')); await phase('ready'); return { card: card(), bubbles: bubbles() };")
        self.assertEqual(found, {'card': 'Branch, worktree and !88 are ready. The card is in In Progress.', 'bubbles': ['Find out where it is kept first.']})
        self.assertEqual((self.writes(), len(self.server.told())), (['mr', 'card'], 1))

    def test_a_taken_name_is_selected_and_changed_or_used(self):
        self.serve().take_name()
        found = self.see("""
          await click(button('all')); const red = await until(() => $('.st-refused'), 'why');
          const name = $('.st-name'), said = red.innerText, selected = [document.activeElement === name, name.selectionStart, name.selectionEnd === name.value.length];
          await type('361 last chapter'); const cleared = !$('.st-refused');
          await click(button('only')); await phase('ready');
          return { said, selected, cleared, card: card() };""", refused=('/api/starting/begin',))
        self.assertIn('That branch already exists on GitLab. Nothing was made. Change the name and start again.', found['said'])
        self.assertEqual((found['selected'], found['cleared']), ([True, 0, True], True))
        self.assertEqual(self.server.branches(), ['361-last-chapter'])

    def test_the_tickets_own_branch_is_used(self):
        self.serve().take_name()
        self.see("await click(button('only')); await click(await until(() => $('[data-use]'), 'use it')); await phase('ready'); return [card()];", refused=('/api/starting/begin',))
        self.assertEqual((self.server.branches(), self.writes()), ([NAME], ['mr', 'card']))

    def test_my_clone_is_refused_with_why_and_your_words_stay(self):
        self.serve()
        found = self.see("""
          const where = $('[aria-label="Where to work"]'); await click(where.nextElementSibling);
          await click([...document.querySelectorAll('.dd-panel [role=option]')].find((each) => /my clone/.test(each.textContent)));
          const leaves = $('.st-clone').textContent;
          await own('Look first.'); await until(() => $('.st-refused'), 'why'); await wait(200);
          return { leaves, said: $('.st-refused').innerText.trim(), input: $('#chat-input').value, hero: hero() };""", refused=('/api/starting/begin',))
        self.assertEqual(found, {'leaves': 'Your clone leaves 355-fall-back-to-the-artifact-service and switches to this branch.',
                                 'said': 'Your clone has uncommitted changes. Commit or stash them first.', 'input': 'Look first.', 'hero': 'Let Gloop handle this one'})
        self.assert_nothing_made()

    # Job 18: start a ticket with only its branch and merge request

    def test_only_the_branch_and_merge_request_then_handed_over(self):
        for size in SIZES:
            with self.subTest(size=size):
                self.serve()
                found = self.see("""
                  await click(button('only')); await phase('ready'); await until(() => hero() === 'Ready when you are', 'ready'); const ready = [card(), bubbles(), $('#chat-input').placeholder];
                  await wait(800); return ready;""", size=size)
                self.assertEqual(found, ['Branch, worktree and !88 are ready. The card is in In Progress.', [], 'Message Claude about #361'])
                self.assertEqual((self.writes(), self.server.told(), self.server.gitlab()['labels']), (['mr', 'card'], [], {'361': [COLUMNS[0]]}))
                self.assertTrue(self.server.worktree())
        found = self.see("await click($('.st-hero [data-handoff]')); await answered(); return bubbles();")
        self.assertEqual((found, self.server.told(), self.writes()), (['Handle this ticket.'], ['/handle-ticket'], ['mr', 'card']))

    # When it goes wrong

    def test_a_refused_merge_request_while_claude_works_on(self):
        self.serve(refuse=REFUSED)
        found = self.see("await click(button('all')); await phase('failed'); await answered(); return [card(), bubbles()];")
        self.assertEqual(found, ['Started, but there is no merge request | Merge request: refused | 4 of 6 | GitLab said: “403 Forbidden”. Claude works on; it doesn’t need the MR. | '
                                 'Try again | Leave it for now', ['Handle this ticket.']])
        self.server.gitlab(refuse={})
        self.assertEqual(self.see("await click(button('again')); await phase('ready'); return [card()];"), ['Branch, worktree and !88 are ready. The card is in In Progress.'])
        self.assertEqual((self.writes(), len(self.server.told())), (['mr', 'card'], 1))

    def test_left_for_now_then_made(self):
        self.serve(refuse=REFUSED)
        found = self.see("await click(button('only')); await phase('failed'); await click(button('leave')); await phase('left'); await wait(400); return [card(), hero()];")
        self.assertEqual(found, ['Started without a merge request | No merge request | 3 of 5 | Make the merge request', 'Ready when you are'])
        self.server.gitlab(refuse={})
        self.see("await click(button('again')); await phase('ready'); return [1];")
        self.assertEqual(self.writes(), ['mr', 'card'])

    def test_undo_it_all_and_not_with_a_file_of_yours_in_it(self):
        self.serve(refuse=REFUSED)
        self.see("await click(button('only')); await phase('failed'); return [1];")
        mine = os.path.join(self.server.worktree(), 'mine.txt')
        with open(mine, 'w', encoding='utf-8') as file:
            file.write('mine')
        found = self.see("await click(button('undo')); await until(() => $('.toast'), 'why'); return [$('.toast').innerText, $('.st-card').dataset.phase];", refused=('/api/starting/undo',))
        self.assertIn('Nothing was undone. mine.txt changed in its folder.', found[0])
        self.assertEqual((found[1], os.path.exists(mine), self.server.branches(self.server.origin)), ('failed', True, [NAME]))
        os.remove(mine)
        found = self.see("await click(button('undo')); await until(() => hero() === 'Let Gloop handle this one', 'the start'); await wait(500); return [card(), $('.st-name').value];")
        self.assertEqual(found, [None, NAME])
        self.assert_nothing_made()

    def test_workbench_stops_halfway_and_the_rest_is_offered(self):
        self.serve(slow=30)
        self.see("await click(button('only')); await until(() => /3 of 5/.test(card()), 'the merge request being made'); return [card()];")
        self.restart()
        self.server.gitlab(slow=0)
        found = self.see("await phase('halfway'); await wait(500); return [card()];")
        self.assertEqual(found, ['#361 is started halfway | Not yet: Merge request | 3 of 5 | Workbench closed before it was done. | Finish it | Leave it for now | Undo it all'])
        self.see("await phase('halfway'); await click(button('again')); await phase('ready'); return [1];")
        self.assertEqual(self.writes(), ['mr', 'card'])

    def restart(self):
        """The server killed as it is and started again over the same data."""
        # What it had asked of the stand-in for glab dies with it, as it would when the Mac goes down.
        asking = subprocess.run(['pgrep', '-P', str(self.server.process.pid)], capture_output=True, text=True, check=False).stdout.split()
        self.server.process.kill()
        self.server.process.wait()
        for pid in asking:
            try:
                os.kill(int(pid), signal.SIGKILL)
            except ProcessLookupError:
                pass  # it had ended by itself
        env = dict(os.environ, HOME=os.path.join(self.server.folder.name, 'home'), WORKBENCH_OFFLINE='1', PYTHONDONTWRITEBYTECODE='1', **self.server.env)
        self.server.process = subprocess.Popen(self.server.process.args, env=env,
                                               stdin=subprocess.DEVNULL, stdout=self.server.log, stderr=subprocess.STDOUT)
        self.server.wait_until_up()

    # Another ticket meanwhile, merged tickets, and the old page

    def test_what_arrives_after_you_left_the_ticket_stays_with_it(self):
        self.serve(slow=1)
        found = self.see("""
          await click(button('all')); location.hash = '#t/101/355'; await until(() => WB.state.workspace?.key === '101-355', '355'); await wait(3500);
          const there = [card(), bubbles(), hero()];
          location.hash = '#t/101/361'; await phase('ready'); await until(() => bubbles().length, 'its chat');
          return { there, back: [card(), bubbles()] };""")
        self.assertEqual(found['there'][:2], [None, []])
        self.assertEqual(found['back'], ['Branch, worktree and !88 are ready. The card is in In Progress.', ['Handle this ticket.']])

    def test_a_message_never_goes_to_another_ticket(self):
        """The second one waits for the first, and one waits for its image; you go elsewhere meanwhile. Both are back in their box, image and all."""
        self.serve()
        found = self.see("""
          const api = WB.api, sent = []; let slow = true;
          WB.api = async (path, body, ...more) => {
            if (/starting\\/begin|chat\\/(new|send)/.test(path)) sent.push([path, body.iid ?? null, body.text]);
            if (path === '/api/starting/begin' && slow) { await wait(1800); throw new Error('made up'); }
            if (path === '/api/images') await wait(900);
            return api(path, body, ...more);
          };
          const go = async (iid) => { location.hash = `#t/101/${iid}`; await until(() => WB.state.workspace?.key === `101-${iid}`, iid); await wait(300); };
          await own('First'); await own('Second'); await go(355); await wait(2200);
          const there = $('#chat-input').value; await go(361); const back = $('#chat-input').value;
          $('#chat-input').select(); await type('With a picture'); const before = sent.length;
          const canvas = Object.assign(document.createElement('canvas'), { width: 40, height: 40 }), blob = await new Promise((done) => canvas.toBlob(done)), data = new DataTransfer();
          data.items.add(new File([blob], 'a.png', { type: 'image/png' }));
          $('#chat-input').dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true })); await hand({ key: 'Enter' });
          await go(355); await wait(1200); const shots = () => WB.images.count($('#chat-input')), away = [$('#chat-input').value, shots()];
          await go(361); return { sent, there, back, after: sent.length - before, away, picture: [$('#chat-input').value, shots()] };""")
        self.assertEqual(found['sent'], [['/api/starting/begin', 361, 'First']])
        self.assertEqual((found['there'], sorted(found['back'].split('\n\n'))), ('', ['First', 'Second']))
        self.assertEqual((found['after'], found['away'], found['picture']), (0, ['', 0], ['With a picture', 1]))
        self.assert_nothing_made()

    def test_a_merged_ticket_isnt_told_to_start_work(self):
        self.serve()
        found = self.see("return { hero: hero(), blocked: !$('#chat-blocker').hidden, old: /Start work/.test(document.body.innerText), oldChat: WB.chatPlace('ticket').blocker('an-old-chat') };", '#t/101/348')
        self.assertEqual(found, {'hero': 'Merged. Is there more to do?', 'blocked': False, 'old': False,
                                 'oldChat': {'text': '#348 is merged, and its branch isn’t checked out any more.', 'action': 'new-chat', 'label': 'Start more work'}})

    def test_the_old_pages_start_work_is_as_before(self):
        self.serve()
        found = self.see("""
          const start = await until(() => $('[data-blocker=start]'), 'the blocker'); const text = $('#chat-blocker').innerText;
          await click($('[data-handoff]')); const dialog = await until(() => $('#start-branch'), 'the dialog');
          const asked = [dialog.value, $('[name=prompt]').value];
          await wait(800); await click($('.start-composer .send')); await answered();
          return { text, asked, card: card() };""", new_page=False)
        self.assertIn('Start work first, so Claude has a branch to work on.', found['text'])
        self.assertEqual((found['asked'], found['card']), ([NAME, '/handle-ticket'], None))
        self.assertEqual((self.writes(), self.server.told(), self.server.branches(), self.server.branches(self.server.origin)), ([], ['/handle-ticket'], [NAME], []))


if __name__ == '__main__':
    unittest.main()
