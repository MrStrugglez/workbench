"""A ticket's comments in a real WebKit page (tests/comments_page.py), with real keys and the real mouse button: written on lines and
sent to Claude, his answers resolved, colleagues answered on GitLab or handed over. GitLab and Claude are stand-ins."""

import shutil
import threading
import time
import unittest

from tests.comments_page import TOM, CommentServer
from tests.test_page import build_page_check
from tests.test_review_page import HELPERS as DIFF
from tests.test_ticket_page import SIZES, probe
from tests.ticket_page import LENA, look

# key('e'), key('Enter', { command: true }); click(element) where it is on screen, if nothing covers it; drag(from, to); type(text) where
# the focus is. posts: every POST that left the page.
HANDS = """
const posts = [], realFetch = window.fetch;
window.fetch = (...args) => { if (args[1]?.method === 'POST') posts.push(String(args[0])); return realFetch(...args); };
const hand = (what) => webkit.messageHandlers.hand.postMessage(what);
const key = async (key, more = {}) => { await hand({ key, ...more }); await wait(200); };
const middle = (element, dx = 0) => { const at = element.getBoundingClientRect(); return { x: at.left + at.width / 2 + dx, y: at.top + at.height / 2 }; };
const click = async (element) => {
  if (!element) throw new Error('nothing to press');
  const at = middle(element), there = document.elementFromPoint(at.x, at.y);
  if (!element.contains(there)) throw new Error(`covered: ${element.outerHTML.slice(0, 90)} by ${there?.outerHTML.slice(0, 90)}`);
  for (const mouse of ['move', 'down', 'up']) await hand({ mouse, ...at });
  await wait(300);
};
const drag = async (from, to) => { await hand({ mouse: 'down', ...middle(from) }); for (const each of to) { await hand({ mouse: 'drag', ...middle(each) }); await wait(40); } await hand({ mouse: 'up', ...middle(to[to.length - 1]) }); await wait(300); };
const type = async (text) => { document.execCommand('insertText', false, text); await wait(60); };
const here = () => (D().listing.peek() ? '.cr-cards' : '.cr-paper');
const card = (id) => $(`${here()} [data-thread="${id}"]`), on = () => document.activeElement.closest('[data-thread]')?.dataset.thread || null;
const button = (inside, words) => [...inside.querySelectorAll('button')].find((each) => each.textContent.trim() === words);
const count = () => $(D().listing.peek() ? '.cr-list .cr-counted' : '.cr-counted').textContent, box = () => $('.cr-paper [data-box=comment]');
const toasts = () => [...document.querySelectorAll('.toast')].map((each) => each.textContent.replace(/Undo$/, '').trim());
const undo = async () => { [...document.querySelectorAll('.toast-undo')].pop().click(); await wait(900); };
const toGitLab = () => posts.filter((path) => path.includes('/api/gitlab/'));
const added = (file) => [...section(file).querySelectorAll('.cr-add')];
const seen = (element) => { const at = element.getBoundingClientRect(), room = $(here()).getBoundingClientRect(); return at.top >= room.top && at.top < room.bottom - 20; };
await until(() => D()?.threads.state.peek().data && D().review.state.peek().data && D().shown.peek(), 'the comments'); await wait(300);
"""
NEW = """
const open = async (file) => { row(file).querySelector('.cr-go').click(); await wait(500); };
"""


@unittest.skipUnless(shutil.which('xcrun'), 'needs Xcode command line tools to build tools/page-check.swift')
class CommentsPageTest(unittest.TestCase):
    maxDiff = None

    @classmethod
    def setUpClass(cls):
        build_page_check()

    def see(self, server, body, address='#t/101/355', size=SIZES[0], fails=(), **more):
        report = look(server, address, probe(DIFF.replace("await until(() => $('.cr-line'), 'the diff'); await wait(400);", '') + HANDS + NEW + body), size, seconds='1', frames=True, **more)
        self.assertEqual(report['errors'], [], report)
        self.assertEqual([r for r in report['requests'] if not any(each in r['url'] for each in fails)], [], report)
        self.assertNotIsInstance(report['probe'], (str, type(None)), report)
        return report['probe']

    # Job 4: comment on a line, then send the review

    def test_comment_and_send_by_pointer(self):
        for size in SIZES:
            with self.subTest(size=size), CommentServer() as server:
                found = self.see(server, """
                  await open('network_file_2');
                  const [first, second, third] = added('network_file_2').slice(1, 4), place = line(), out = [];
                  await drag(first.querySelector('.cr-n'), [second.querySelector('.cr-n'), third.querySelector('.cr-c')]);
                  out.push(document.querySelectorAll('.cr-lit').length, box().querySelector('.cr-who').textContent.includes('3 lines'), document.activeElement.tagName, same(place));
                  await type('Skip the second try.'); await click(button(box(), 'Add to review'));
                  await until(() => !box(), 'it added'); await wait();
                  out.push($('.cr-send b').textContent, count(), same(place));
                  await click($('.cr-send input')); await type('Mind the tests'); await click($('[data-send]'));
                  await until(() => D().comments.find('c3').state === 'back', 'the answer'); await wait(300);
                  return [...out, !!$('.cr-send'), D().note.peek(), card('c3').querySelector('.cr-says').textContent, card('c3').textContent.includes('Changed it, see the line.'), seen(card('c3')), toGitLab()];""", size=size)
                self.assertEqual(found, [3, True, 'TEXTAREA', True, '2 comments', '6 comments, 3 for you', True, False, '', 'Claude answered', True, True, []])
                told, = server.told_claude()
                self.assertIn('Overall: Mind the tests', told['text'])
                self.assertIn('Skip the second try.', told['text'])
                self.assertEqual(len(server.threads()['c3']['snippet']), 3)

    def test_comment_and_send_by_keyboard(self):
        with CommentServer() as server:
            found = self.see(server, """
              await open('network_file_2'); const out = [];
              await key('ArrowDown'); await key('ArrowDown'); await key('ArrowDown'); await key('ArrowUp');
              const chosen = $('.cr-chosen'); await key('c'); await wait(300);
              out.push(box().closest('.cr-under').previousElementSibling === $('.cr-chosen'), chosen.dataset.key === $('.cr-chosen').dataset.key, document.activeElement.tagName);
              await type('Why here?'); await key('Enter', { command: true, repeat: true }); out.push(!!box());
              await key('Enter', { command: true }); await until(() => !box(), 'it added'); await wait(300);
              out.push($('.cr-send b').textContent, document.activeElement.className);
              await key('Enter', { command: true }); await until(() => D().comments.find('c3').state === 'back', 'the answer');
              return [...out, posts.filter((path) => path.endsWith('/submit')).length, toGitLab()];""")
            self.assertEqual(found, [True, True, 'TEXTAREA', True, '2 comments', 'cr-paper', 1, []])
            self.assertEqual(len(server.told_claude()), 1)

    # Job 5: read Claude's answer beside the code, resolve it

    def test_claudes_answer_is_resolved(self):
        for way in ('pointer', 'keyboard'):
            with self.subTest(way=way), CommentServer() as server:
                found = self.see(server, """
                  const out = [];
                  for (const id of ['gl:d1d1d1', 'gl:d2d2d2', 'c1']) { PRESS_N; await wait(400); out.push(on() === id || [id, on()], count()); }
                  const above = card('c1').closest('.cr-under').previousElementSibling;
                  out.push(seen(above), card('c1').textContent.includes('A cancel arrives here'));
                  PRESS_E; await wait(900);
                  out.push(toasts().pop(), count(), on(), D().comments.find('c1').by); await undo();
                  return [...out, D().comments.find('c1').state, on(), toGitLab()];"""
                                 .replace('PRESS_N', "await key('n')" if way == 'keyboard' else "await click($('.cr-next'))")
                                 .replace('PRESS_E', "await key('e')" if way == 'keyboard' else "await click(button(card('c1'), 'Resolve'))"))
                self.assertEqual(found, [True, '1 of 5 comments', True, '2 of 5 comments', True, '3 of 5 comments', True, True,
                                         'Resolved, 2 left to answer', '2 of 4 comments', 'gl:d2d2d2', 'you', 'back', 'c1', []])

    # Job 6: answer a colleague yourself, hand another to Claude

    def test_colleagues_are_answered_and_handed_over(self):
        for way, size in (('pointer', SIZES[0]), ('pointer', SIZES[1]), ('keyboard', SIZES[0])):
            with self.subTest(way=way, size=size), CommentServer() as server:
                keys = way == 'keyboard'
                found = self.see(server, """
                  const keys = KEYS, out = [];
                  if (keys) await key('n'); else await click($('.cr-next'));
                  await wait(400);
                  if (keys) await key('a'); else await click(card('gl:d1d1d1').querySelector('textarea'));
                  await type('Support asked for ten.');
                  const post = button(card('gl:d1d1d1'), 'Reply on GitLab');
                  if (keys) { await key('Enter', { command: true }); out.push(toGitLab().length); post.focus(); await key('Enter'); } else { await click(post); out.push(0); }
                  await until(() => on() === 'gl:d2d2d2', 'the next one'); await wait(500);
                  out.push(count(), D().comments.find('gl:d1d1d1').state, document.activeElement === card('gl:d2d2d2'));
                  const fix = card('gl:d2d2d2').querySelector('[data-hand-job=fix]');
                  if (keys) { fix.focus(); await key(' '); } else await click(fix);
                  await until(() => D().comments.find('gl:d2d2d2').state === 'out', 'with Claude'); out.push(card('gl:d2d2d2').querySelector('.cr-inner').textContent.includes('Claude is on it and answers here, not on GitLab'));
                  await until(() => D().comments.find('gl:d2d2d2').answers.length, 'his answer'); await wait(400);
                  return [...out, D().comments.find('gl:d2d2d2').state, card('gl:d2d2d2').querySelector('.cr-inner').textContent.includes('Claude answered you, not GitLab'), toGitLab()];"""
                                 .replace('KEYS', 'true' if keys else 'false'), size=size)
                self.assertEqual(found, [0, '1 of 5 comments', 'last', True, True, 'answer', True, ['/api/gitlab/reply']])
                self.assertEqual([(each['thread'], each.get('body')) for each in server.gitlab()['writes']], [('d1d1d1', 'Support asked for ten.')])

    def test_a_draft_goes_in_the_box_unless_your_words_are_there(self):
        with CommentServer() as server:
            found = self.see(server, """
              const out = []; await click($('.cr-next')); await wait(400);
              const words = () => card('gl:d1d1d1').querySelector('textarea').value, draft = () => card('gl:d1d1d1').querySelector('[data-hand-job=draft]');
              await click(draft()); await until(() => words(), 'the draft'); out.push(words()); await wait(300);
              await click(draft()); out.push(toasts().pop(), words());
              card('gl:d1d1d1').querySelector('textarea').select(); document.execCommand('delete'); await wait(200);
              await click(draft()); card('gl:d1d1d1').querySelector('textarea').focus(); await type('Mine'); await wait(1500);
              return [...out, words(), toGitLab()];""")
            text = 'Good point: ten minutes is what support asked for.'
            self.assertEqual(found, [text, 'Your own words are still there. Clear them first.', text, 'Mine', ['/api/gitlab/draft-reply'] * 2])
            self.assertEqual(server.gitlab()['writes'], [])

    # Safety

    def test_no_key_ever_posts_words_on_gitlab(self):
        self.try_every_key(words=True)

    def test_no_key_ever_resolves_on_gitlab(self):
        """Without words: a thread with a half-written reply isn't resolved anyway."""
        self.try_every_key(words=False)

    def try_every_key(self, words):
        """Every key of the page and ⌘↩ and ⌃↩, from each box and button of each kind of thread and from nowhere, held or not. At the
        end Return on a button, to see that a post would have been noticed."""
        with CommentServer() as server:
            found = self.see(server, """
              const WORDS = IS_WORDS, soon = async (test, what) => { for (let n = 0; n < 1000; n += 1) { const found = test(); if (found) return found; await wait(5); } throw new Error('never: ' + what); };
              let tried = 0; const wrote = [];
              const KEYS = [...new Set(WB.slotItems('ticket.keys').flatMap((fill) => fill.keys).filter((each) => !each.command).map((each) => each.press)), 'R', 'L', 'b', '?', 'Escape', 'y', 'o', 'Backspace'];
              // Back to the same start: the list or the diff, each thread open with words in its box, a GitLab comment half written.
              const start = async (listing) => {
                document.querySelectorAll('.backdrop').forEach((each) => each.remove());
                document.activeElement?.blur(); D().cameFrom.value = false;
                WB.tickets.frame.go(listing ? 'comments' : 'all'); await soon(() => D().listing.peek() === listing && !WB.tickets.frame.panel.peek(), 'the start');
                for (const id of ['gl:d1d1d1', 'gl:d2d2d2', 'gl:d3d3d3']) if (WORDS) D().writeReply(id, { body: 'Half an answer' }); else D().dropReply(id);
                D().doneOpen.value = true;
                if (!listing) { D().box.value = boxAt; D().words.value = { kind: 'gitlab', body: WORDS ? 'Half a comment' : '', images: [] }; }
              };
              const file = D().files.peek().find((each) => name(each.path) === 'network_file_2'), code = WB.reviewPage.order.linesOf(file), one = code.find((each) => each.type === 'add');
              const boxAt = { path: file.path, ...WB.reviewPage.order.range(code, one, one) };
              const PLACES = [
                ...['gl:d1d1d1', 'gl:d2d2d2', 'gl:d3d3d3', 'gl:d4d4d4'].flatMap((id) => ['itself', 'textarea', '[data-settle]', '.button.public', '[data-hand-job=draft]', '[data-hand-job=fix]', 'summary'].map((what) => [id, what])),
                ['box', 'textarea'], ['box', '.button.public'], ['box', '[data-kind=gitlab]'], ['box', '[data-drop]'], ['bar', 'input'], ['nowhere', '']];
              const find = async ([id, what], listing) => {
                if (id === 'nowhere') return document.body;
                if (id === 'bar') return $('.cr-send input');
                if (id === 'box') { if (listing) return null; if (!box()) { WB.reviewPage.going.goToBox(D()); await soon(() => box(), 'the box'); } return box().querySelector(what); }
                if (on() !== id || !card(id)) { WB.reviewPage.going.show(D(), id); await soon(() => card(id), id); await wait(30); }
                return what === 'itself' ? card(id) : card(id).querySelector(what);
              };
              const places = new Set();
              for (const listing of [true, false]) {
                for (const place of PLACES) {
                  const tries = [...['command', 'control'].flatMap((how) => [{ key: 'Enter', [how]: true }, { key: 'Enter', [how]: true, repeat: true }, { key: 'Enter', [how]: true, shift: true }]), ...KEYS.map((key) => ({ key }))];
                  for (const each of tries) {
                    await start(listing);
                    const element = await find(place, listing);
                    if (!element) break;
                    if (element.matches('textarea, input') && each.key.length === 1) continue; // only types
                    element.focus?.({ preventScroll: true });
                    if (element !== document.body && document.activeElement !== element) break; // off
                    const before = posts.length;
                    await hand(each); await wait(25); tried += 1; places.add(`${listing} ${place}`);
                    if (toGitLab().length > wrote.length) { wrote.push([listing, place, each, posts.slice(before)]); }
                  }
                }
              }
              await wait(500); const all = toGitLab().slice();
              await start(true); D().dropReply('gl:d1d1d1'); await wait(100); (await find(['gl:d1d1d1', '[data-settle]'], true)).focus(); await hand({ key: 'Enter' }); await wait(800);
              return [all, wrote, toGitLab(), tried, places.size];""".replace('IS_WORDS', str(words).lower()), fails=('/api/',), timeout=560)
            self.assertEqual(found[:3], [[], [], ['/api/gitlab/resolve']])
            self.assertGreater(found[3], 900)
            self.assertGreater(found[4], 25)
            self.assertEqual(len(server.gitlab()['writes']), 1)

    def test_a_second_press_hits_nothing(self):
        """Rule 7: the pointer stays where it pressed, and what comes up under it neither posts nor hands over; neither does Return."""
        with CommentServer() as server:
            for address in ('#t/101/355', '#t/101/355/comments'):
                server.gitlab(writes=[], threads=[{**each, 'notes': [{**one, 'resolved': False} for one in each['notes'][:1]]} for each in server.gitlab()['threads']])
                with self.subTest(address=address):
                    found = self.see(server, """
                      const out = []; await key('n'); await wait(500);
                      for (const words of ['Resolve on GitLab', 'Reply on GitLab']) {
                        const id = on(), element = button(card(id), words), at = middle(element);
                        if (words.startsWith('Reply')) { card(id).querySelector('textarea').focus(); await type('Yes'); }
                        const again = middle(button(card(id), words)), before = toGitLab().length;
                        await click(button(card(id), words)); await until(() => on() && on() !== id, 'the next one'); await wait(600);
                        const under = document.elementFromPoint(again.x, again.y)?.closest('button');
                        await hand({ mouse: 'down', ...again }); await hand({ mouse: 'up', ...again }); await key('Enter'); await key(' '); await wait(300);
                        out.push(toGitLab().length - before, under?.matches('.arm, .public, .cr-outline') || false);
                        WB.reviewPage.going.show(D(), 'gl:d2d2d2'); await wait(400);
                      }
                      return [out, posts.filter((path) => /submit|draft-reply/.test(path))];""", address=address)
                    self.assertEqual(found, [[1, False, 1, False], []])

    # What you typed

    def test_nothing_typed_is_lost(self):
        """Through levels, screens, the list, another ticket, polls, Claude's answer, and a reload."""
        with CommentServer() as server:
            found = self.see(server, """
              const out = []; await open('network_file_2');
              await click(added('network_file_2')[0].querySelector('.cr-s')); await type('Half a thought');
              await click(box().querySelector('[data-kind=gitlab]')); out.push(box().querySelector('textarea').value, document.activeElement.tagName, box().querySelector('.cr-who').textContent.includes('Everyone on !177 reads it'));
              await click(box().querySelector('[data-kind=private]'));
              D().writeReply('gl:d1d1d1', { body: 'To Lena' }); D().writeReply('c1', { body: 'To Claude' }); D().note.value = 'Overall'; await wait();
              const all = () => [D().words.peek().body, D().replies.peek()['gl:d1d1d1'].body, D().replies.peek().c1.body, $('.cr-send input')?.value, box()?.querySelector('textarea').value].join('|');
              const whole = all(); out.push(whole);
              box().querySelector('textarea').focus(); box().querySelector('textarea').setSelectionRange(4, 4);
              await Promise.all([D().review.reload(), D().threads.reload(), D().all.reload()]); await wait(400);
              out.push(all() === whole, document.activeElement === box().querySelector('textarea'), document.activeElement.selectionStart);
              for (const which of ['since', 'uncommitted', 'all']) await go(which);
              document.activeElement.blur(); await key('g'); await wait(400); await key('Escape'); await key('v'); await wait(400);
              out.push(card('gl:d1d1d1').querySelector('textarea').value, card('c1').querySelector('textarea').value, $('.cr-lost').textContent);
              await key('Escape'); await wait(400); out.push(all() === whole);
              location.hash = '#t/101/14'; await wait(1200); location.hash = '#t/101/355/all'; await until(() => D().key === '101-355' && $('.cr-line'), 'back'); await wait(700);
              out.push(all() === whole || all());
              const again = document.createElement('iframe'); again.src = '/#t/101/355/all'; again.style.cssText = 'position:fixed;inset:0;width:100%;height:100%'; document.body.append(again); // the page loaded anew
              const inside = await until(() => again.contentDocument?.querySelector('[data-box=comment] textarea'), 'the box after a reload');
              return [...out, inside.value, again.contentDocument.querySelector('.cr-send input').value, again.contentWindow.WB.reviewPage.openDesk().replies.peek()['gl:d1d1d1'].body];""")
            self.assertEqual(found[:3], ['Half a thought', 'TEXTAREA', True])
            self.assertEqual(found[3:], ['Half a thought|To Lena|To Claude|Overall|Half a thought', True, True, 4, 'To Lena', 'To Claude',
                                         'Unfinished comment in network_file_2.dart', True, True, 'Half a thought', 'Overall', 'To Lena'])

    def test_one_unfinished_comment(self):
        with CommentServer() as server:
            found = self.see(server, """
              const out = [], start = (file, n = 0) => click(added(file)[n].querySelector('.cr-n:nth-child(2)'));
              await open('network_file_2'); await start('network_file_2'); await start('network_file_2', 3);
              out.push(document.querySelectorAll('[data-box=comment]').length, box().closest('.cr-under').previousElementSibling === added('network_file_2')[3]);
              await type('First'); await open('usecases_file_1'); out.push($('.cr-lost').textContent);
              await start('usecases_file_1'); await wait(500);
              out.push(toasts().pop(), seen(box()), name(box().closest('.cr-file').dataset.path), box().querySelector('textarea').value, document.activeElement === box().querySelector('textarea'), !!$('.cr-lost'));
              await open('usecases_file_1'); await click($('[data-go-box]')); await wait(500); out.push(seen(box()));
              document.activeElement.blur(); await open('usecases_file_1'); await key('Enter', { command: true }); await wait(500); out.push(posts.some((path) => path.endsWith('submit')), seen(box()));
              await click(button(box(), 'Delete')); out.push(!!box()); await undo(); out.push(box().querySelector('textarea').value);
              box().querySelector('textarea').select(); document.execCommand('delete'); await key('Escape'); out.push(!!box());
              return out;""")
            self.assertEqual(found, [1, True, 'Unfinished comment in network_file_2.dart', 'You have an unfinished comment', True, 'network_file_2', 'First', True, False, True,
                                     False, True, False, 'First', False])

    def test_a_colleague_writes_while_you_type(self):
        with CommentServer() as server:
            threading.Timer(4.5, server.says, ('d1d1d1', LENA, 'Two would be enough.\n\nReally.')).start()
            for address in ('#t/101/355', '#t/101/355/comments'):
                with self.subTest(address=address):
                    found = self.see(server, """
                      await key('n'); await wait(400); await key('a'); await type('I am still');
                      const words = card('gl:d1d1d1').querySelector('textarea'), top = words.getBoundingClientRect().top;
                      for (let n = 0; n < 60 && !card('gl:d1d1d1').textContent.includes('Really.'); n += 1) { await wait(200); await D().threads.reload(); }
                      await wait(500);
                      return [card('gl:d1d1d1').textContent.includes('Really.'), words.isConnected, document.activeElement === words, words.value, Math.abs(words.getBoundingClientRect().top - top) < 2];""", address=address)
                    self.assertEqual(found, [True, True, True, 'I am still', True])

    # When it goes wrong

    def test_a_failed_post_keeps_the_words(self):
        with CommentServer() as server:
            found = self.see(server, """
              await key('n'); await wait(400); await key('a'); await type('Not lost');
              await realFetch('/api/version'); const was = D().at.peek();
              window.fetch = (path, ...more) => (String(path).includes('/api/gitlab/reply') ? realFetch('/api/gitlab/reply', { ...more[0], body: JSON.stringify({ projectId: 101, iid: 361, thread: 'd1d1d1', body: 'x' }) }) : realFetch(path, ...more));
              await click(button(card('gl:d1d1d1'), 'Reply on GitLab')); await until(() => card('gl:d1d1d1').querySelector('[role=alert]'), 'the error');
              return [card('gl:d1d1d1').querySelector('textarea').value, card('gl:d1d1d1').querySelector('textarea').readOnly, !!card('gl:d1d1d1').querySelector('[role=alert]').textContent, D().at.peek() === was];""", fails=('/api/gitlab/reply',))
            self.assertEqual(found, ['Not lost', False, True, True])
            self.assertEqual(server.gitlab()['writes'], [])

    def test_without_gitlab_private_comments_work(self):
        with CommentServer() as server:
            threading.Timer(3.5, lambda: server.gitlab(down='dial tcp: no such host')).start()
            found = self.see(server, """
              await key('n'); await wait(400);
              for (let n = 0; n < 40 && !D().unreached.peek(); n += 1) { await wait(250); await D().threads.reload().catch(() => null); }
              const off = (id) => [...card(id).querySelectorAll('.public, .cr-outline, .arm')].map((each) => each.disabled), out = [off('gl:d1d1d1')];
              await key('a'); await type('Kept for later'); out.push(card('gl:d1d1d1').querySelector('textarea').value, card('gl:d1d1d1').textContent.includes('Why ten minutes?'));
              await open('network_file_2'); await click(added('network_file_2')[0].querySelector('.cr-n:nth-child(2)')); await type('Still works'); await key('Enter', { command: true });
              await until(() => D().comments.find('c3'), 'it added');
              return out;""", fails=('/api/',))
            self.assertEqual(found, [[True, True, True, True], 'Kept for later', True])

    # The list

    def test_the_list_and_back_to_the_same_card(self):
        for size in SIZES:
            with self.subTest(size=size), CommentServer() as server:
                found = self.see(server, """
                  const out = []; await click($('.cr-counted')); await wait(400); out.push(location.hash.split('/').pop());
                  out.push([...document.querySelectorAll('.cr-index [data-entry]')].map((each) => each.dataset.entry), [...document.querySelectorAll('.cr-cards [data-group]')].map((each) => each.dataset.group));
                  await click($('[data-entry=c1]')); await wait(300); const top = () => Math.round(card('c1').getBoundingClientRect().top), was = top(); out.push(on(), count());
                  await click(card('c1').closest('.cr-card').querySelector('[data-to-line]')); await wait(600);
                  out.push(on(), seen(card('c1')), !!$('.cr-list'), $('[data-to-list]')?.textContent);
                  await key('Escape'); await wait(500); out.push(!!$('.cr-list'), on(), Math.abs(top() - was) < 2);
                  await click(card('c1').closest('.cr-card').querySelector('[data-to-line]')); await wait(600); await click($('[data-to-list]')); await wait(500); out.push(on(), Math.abs(top() - was) < 2);
                  await key('n'); await wait(300); out.push(on()); await key('N'); await key('g'); await wait(400); out.push($('.tf-screen').textContent.includes('Back to the comments')); await key('Escape'); await wait(300); out.push(!!$('.cr-list'), Math.abs(top() - was) < 2);
                  await key('v'); await wait(400); out.push(!!$('.cr-list'), $('.cr-paper .cr-line') !== null);
                  return out;""", size=size)
                self.assertEqual(found, ['comments', ['gl:d1d1d1', 'gl:d2d2d2', 'c1', 'c2', 'gl:d3d3d3'], ['answer', 'back', 'next', 'last', 'done'], 'c1', '3 of 5 comments',
                                         'c1', True, False, 'All comments', True, 'c1', True, 'c1', True, 'c2', True, True, True, False, True])

    def test_every_one_dealt_with(self):
        """Going on in the one order until nothing is left. Undo opens one again on GitLab, and comes back to it."""
        with CommentServer() as server:
            found = self.see(server, """
              const out = []; await key('v'); await wait(400); await key('n'); await wait(300);
              if (on() !== 'gl:d1d1d1') { $('[data-entry="gl:d1d1d1"]').click(); await wait(300); }
              await key('e'); out.push(document.activeElement.textContent, toGitLab().length); await key('Enter'); await until(() => on() === 'gl:d2d2d2', 'the next'); await wait(400);
              await undo(); await until(() => D().comments.find('gl:d1d1d1').state === 'answer' && on() === 'gl:d1d1d1', 'it open again'); await wait(300); out.push(seen(card('gl:d1d1d1')), on()); await key('e'); await key('Enter'); await until(() => on() === 'gl:d2d2d2', 'the next again'); await wait(400);
              await click(button(card('gl:d2d2d2'), 'Resolve on GitLab')); await until(() => on() === 'c1', 'the next'); await wait(400);
              await key('e'); await until(() => $('.cr-nothing'), 'nothing left'); await wait(300); out.push($('.cr-nothing').textContent, toasts().pop(), count(), WB.tickets.mineRow('101-355').next.lines.some((line) => /Answer|answered/.test(line.text)));
              return out;""", '#t/101/355')
            self.assertEqual(found, ['Resolve on GitLab', 0, True, 'gl:d1d1d1', 'Nothing left to answer', 'Resolved. Nothing left to answer', '2 comments', False])
            self.assertEqual([each['resolved'] for each in server.gitlab()['writes']], [True, False, True, True])

    def test_the_next_step_opens_the_one_it_names(self):
        """"Answer Tom": whoever waits longest, though Lena comes first in the list. The counter and My tickets agree."""
        def threads(paths):
            from tests.comments_page import on
            from tests.ticket_page import note
            return [{'id': 'd1d1d1', 'individual_note': False, 'notes': [note(7, LENA, 'On a line', on(paths[3], 9))]}, {'id': 'd2d2d2', 'individual_note': False, 'notes': [note(2, TOM, 'On none')]}]
        with CommentServer(threads=threads) as server:
            found = self.see(server, """
              const before = count(); await key('i'); const step = await until(() => $('.mt-step:not(:disabled)'), 'the next step'), texts = () => WB.tickets.mineRow('101-355').next.lines.map((line) => line.text).filter((text) => /^Answer|answered/.test(text));
              const out = [step.textContent.trim().split('+')[0].trim(), texts(), before]; await click(step); await until(() => on(), 'a comment'); out.push(on(), $('.cr-list') !== null);
              for (const id of ['gl:d2d2d2', 'gl:d1d1d1']) { $(`[data-entry="${id}"]`).click(); await wait(300); await click(button(card(id), 'Resolve on GitLab')); await until(() => D().comments.find(id).state === 'done', id); await wait(500); }
              await until(() => /^Claude answered/.test(texts()[0]), 'My tickets to know'); out.push(texts(), count());
              return out;""")
            self.assertEqual(found[0], 'Answer Tom')
            self.assertEqual(found[2:5], ['4 comments, 3 for you', 'gl:d2d2d2', True])
            self.assertEqual(found[5], ['Claude answered 1 comment'])

    # On GitLab's lines

    def test_a_comment_on_gitlab(self):
        """On a pushed line it's posted there; on one that isn't pushed only private is offered, with why."""
        with CommentServer() as server:
            found = self.see(server, """
              const out = []; await open('network_file_2'); await click(added('network_file_2')[0].querySelector('.cr-n:nth-child(2)')); await type('Everyone should know');
              await click(box().querySelector('[data-kind=gitlab]')); await key('Enter', { command: true }); out.push(toGitLab().length, toasts().pop());
              await click(button(box(), 'Comment on GitLab')); await until(() => !box(), 'posted'); await wait(400);
              const mine = D().comments.every.peek().find((thread) => thread.id.startsWith('gl:n')); out.push(mine.state, mine.messages[0].body, !!card(mine.id), document.activeElement.className);
              await open('new_interceptor'); await click(added('new_interceptor')[0].querySelector('.cr-n:nth-child(2)'));
              const to = box().querySelector('[data-kind=gitlab]'); to.click(); await wait(200);
              return [...out, to.dataset.line, button(box(), 'Add to review') !== undefined];""")
            self.assertEqual(found, [0, 'Everyone reads this one, so it’s only posted with its button', 'last', 'Everyone should know', True, 'cr-paper',
                                     "This line isn't on GitLab yet: push it first", True])
            write, = server.gitlab()['writes']
            self.assertEqual((write['body'], write['position']['new_path']), ('Everyone should know', server.paths[2]))

    def test_a_comment_on_gitlab_goes_with_its_line(self):
        """The file changes while you write: the page follows, and the server refuses a page that hasn't noticed yet."""
        with CommentServer() as server:
            path = server.paths[2]

            def edit_once_asked():
                while 'c3' not in server.threads():
                    time.sleep(0.1)
                server.edit(path, lambda text: '// one\n// two\n// three\n' + text)

            threading.Thread(target=edit_once_asked, daemon=True).start()
            trouble, moved, same, agrees, number = self.see(server, """
              const out = []; await open('network_file_2'); const first = added('network_file_2')[0], number = Number(first.dataset.new), text = first.querySelector('.cr-c').textContent;
              await click(first.querySelector('.cr-n:nth-child(2)')); await type('About this line'); await click(box().querySelector('[data-kind=gitlab]'));
              D().readAgain = ((again) => () => (posts.some((each) => each.includes('gitlab/comment')) ? again() : Promise.resolve()))(D().readAgain);
              const print = async () => (await (await realFetch('/api/changes?projectId=101&iid=355&level=all&fingerprint=1')).json()).fingerprint, was = await print();
              await D().talk.change('create', { path: 'README.md', side: 'new', line: 1, endLine: 1, snippet: [], body: 'Now edit the file' });
              for (let n = 0; n < 50 && await print() === was; n += 1) await wait(100);
              await click(button(box(), 'Comment on GitLab')); await until(() => D().talk.trouble.peek().box, 'the refusal'); await until(() => D().box.peek().endLine !== number, 'the line followed'); await wait(500);
              const under = box().closest('.cr-under').previousElementSibling;
              out.push(D().talk.trouble.peek().box, D().box.peek().endLine - number, under.querySelector('.cr-c').textContent === text, Number(under.dataset.new) === D().box.peek().endLine);
              await click(button(box(), 'Comment on GitLab')); await until(() => !box(), 'posted');
              return [...out, number];""", fails=('/api/gitlab/comment',))
            self.assertEqual((trouble, moved, same, agrees), ('The file changed while you were writing. Check the line, then post it again.', 3, True, True))
            write, = server.gitlab()['writes']
            self.assertEqual(write['position']['new_line'], number)

    def test_a_screenshot_still_uploading_goes_along(self):
        with CommentServer() as server:
            self.see(server, """
              await open('network_file_2'); await click(added('network_file_2')[0].querySelector('.cr-n:nth-child(2)')); await type('See here');
              const canvas = Object.assign(document.createElement('canvas'), { width: 1600, height: 1000 }); canvas.getContext('2d').fillRect(0, 0, 900, 900);
              const blob = await new Promise((done) => canvas.toBlob(done)), data = new DataTransfer(); data.items.add(new File([blob], 'a.png', { type: 'image/png' }));
              box().querySelector('textarea').dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }));
              box().querySelector('[data-add]').click(); await until(() => !box(), 'it added'); return [1];""")
            self.assertEqual(len(server.threads()['c3']['images']), 1)

    def test_an_older_answer_never_takes_a_comment_away(self):
        """Marks and comments sent at once, the first answered last."""
        with CommentServer() as server:
            found = self.see(server, """
              const api = WB.api; let first = true;
              WB.api = async (path, ...more) => { const slow = path === '/api/review/change' && first; if (slow) first = false; const answer = await api(path, ...more); if (slow) await wait(900); return answer; };
              await open('network_file_2'); await click(added('network_file_2')[0].querySelector('.cr-n:nth-child(2)')); await type('Stays');
              D().setMarks([D().files.peek().at(-1)], true); await wait(100); box().querySelector('[data-add]').click();
              await until(() => !box(), 'it added'); await wait(1200); return [!!D().comments.find('c3'), D().isReviewed(D().files.peek().at(-1))];""")
            self.assertEqual(found, [True, True])

    def test_the_chat_stays_with_its_ticket(self):
        """You go to another ticket while a review is on its way."""
        with CommentServer() as server:
            found = self.see(server, """
              const api = WB.api, connected = []; WB.api = async (path, ...more) => { const answer = await api(path, ...more); if (path === '/api/review/submit') await wait(1500); return answer; };
              const connect = WB.connectChat; WB.connectChat = (id) => { connected.push(id); return connect(id); };
              await click($('[data-send]')); location.hash = '#t/101/361'; await wait(2600);
              return [WB.tickets.selectedKey.peek(), posts.filter((path) => path.includes('submit')).length, connected];""")
            self.assertEqual(found, ['101-361', 1, []])

    def test_words_of_another_window_and_a_failed_message_stay(self):
        with CommentServer() as server:
            found = self.see(server, """
              const read = (name) => JSON.parse(localStorage.getItem(name)) || {}, input = $('#chat-input'), write = (text) => { input.value = text; input.dispatchEvent(new Event('input')); };
              const theirs = (name, change) => localStorage.setItem(name, JSON.stringify({ ...read(name), ...change }));
              theirs('workbench.tickets.kept', { '101-14': { at: Date.now(), values: { 'overall note': 'Theirs' } } }); theirs('workbench.chat.drafts', { elsewhere: 'Theirs' });
              D().note.value = 'Mine'; write('Mine too'); await wait(400);
              const kept = read('workbench.tickets.kept'), out = [kept['101-14'].values['overall note'], kept['101-355'].values['overall note'], read('workbench.chat.drafts').elsewhere];
              let fail; WB.sendToChat = () => new Promise((done, no) => { fail = no; });
              write('First'); $('#chat-form').requestSubmit(); await wait(); write('Second');
              location.hash = '#t/101/361'; await until(() => input.value !== 'Second', 'the other ticket'); await wait(600); fail(new Error('made up')); await wait();
              location.hash = '#t/101/355'; await until(() => input.value, 'back'); await wait(300);
              return [...out, input.value, Object.values(read('workbench.chat.drafts')).includes(input.value)];""")
            self.assertEqual(found, ['Theirs', 'Mine', 'Theirs', 'First\n\nSecond', True])

    def test_keys_leave_whats_covered_alone(self):
        with CommentServer() as server:
            found = self.see(server, """
              const marks = () => D().counts.peek().reviewed, before = marks(), out = []; await key('n'); await wait(300); document.activeElement.blur();
              WB.sidePanel.open({ label: 'A log', component: () => 'log' }); await wait(200);
              for (const each of ['x', 'e', '2']) await key(each);
              WB.sidePanel.close(); out.push(marks() === before, D().level.peek(), posts.length);
              WB.tickets.drop.show(); WB.tickets.drop.page.value = 'how'; await wait(300); document.activeElement.blur();
              for (const each of ['x', 'e', '2']) await key(each);
              out.push(marks() === before, D().level.peek(), posts.length); WB.tickets.drop.hide(); await wait(200); document.activeElement.blur(); await key('2'); await wait(300);
              return [...out, D().level.peek()];""")
            self.assertEqual(found, [True, 'all', 0, True, 'all', 0, 'since'])

    def test_a_line_thats_gone(self):
        """The list shows it as it was; going to it leads to the top of its file, with the box usable there."""
        with CommentServer() as server:
            server.edit(server.paths[3], lambda text: text.replace('/// Loads chapter 2, from the cache first. Then', '/// Loads chapter two. Then', 1))
            found = self.see(server, """
              const out = []; await key('v'); await wait(300); $('[data-entry=c1]').click(); await wait(300);
              const card1 = card('c1').closest('.cr-card'); out.push(card1.querySelector('.cr-where').textContent, card1.querySelector('.cr-was .cr-c').textContent.trim().slice(0, 21));
              await click(card1.querySelector('[data-to-line]')); await wait(600); out.push(on(), at(), from(section('datasources_file_0')), card('c1').querySelector('.cr-says').textContent);
              await key('a'); await type('Still?'); await key('Enter', { command: true }); await until(() => D().comments.find('c1').state === 'next', 'the reply');
              return out;""")
            self.assertEqual(found, ['datasources_file_0.dart:16this line has changed sinceGo to line', '/// Loads chapter 2, ', 'c1', 'datasources_file_0', 0,
                                     'Claude answered · this line has changed since'])

    def test_waiting_ones_are_deleted_and_come_back(self):
        with CommentServer() as server:
            found = self.see(server, """
              const out = []; await key('v'); await wait(300); $('[data-entry=c2]').click(); await wait(300);
              await key('e'); out.push(toasts().pop()); await click(button(card('c2'), 'Delete')); await wait(500); out.push(!!D().comments.find('c2'), count());
              await undo(); out.push(D().comments.every.peek().filter((thread) => thread.state === 'next').map((thread) => thread.messages[0].body));
              $('[data-entry=c1]').click(); await wait(300); await key('a'); await type('And offline?'); await key('Enter', { command: true }); await until(() => D().comments.find('c1').state === 'next', 'the reply'); await wait(500);
              out.push(D().waiting.peek(), on()); WB.reviewPage.going.show(D(), 'c1'); await wait(300);
              await click(button(card('c1'), 'Delete')); await wait(500); out.push(D().comments.find('c1').state);
              return [...out, toGitLab()];""")
            self.assertEqual(found, ['It goes with your next review', False, '4 comments, 3 for you', ['Say why in the comment.'], 2, 'gl:d2d2d2', 'back', []])

    def test_side_by_side(self):
        """Dragged over the left half, the removed lines."""
        with CommentServer() as server:
            found = self.see(server, """
              await open('network_file_2'); await key('s'); await wait(500);
              const halves = [...section('network_file_2').querySelectorAll('.cr-two > .cr-n.cr-del')].slice(1, 3);
              await drag(halves[0], [halves[1]]); const { side, line: first, endLine } = D().box.peek();
              await type('Was this needed?'); await key('Enter', { command: true }); await until(() => D().comments.find('c3'), 'it added'); await wait(300);
              return [side, endLine - first, !!card('c3')];""")
            self.assertEqual(found, ['old', 1, True])

    def test_the_old_page_shows_and_resolves_an_answer(self):
        """Claude no longer resolves what he fixed; on the old page you do it there."""
        with CommentServer() as server:
            report = look(server, '#t/101/355/review', probe("""
              const button = () => [...document.querySelectorAll('.thread button')].find((each) => each.textContent.trim().startsWith('Resolve') && each.closest('.thread').textContent.includes('A cancel arrives here'));
              (await until(button, 'the answer')).click(); await wait(900); return [true];"""), seconds='1', frames=True, new_page=False)
            self.assertEqual((report['errors'], report['probe']), ([], [True]))
            self.assertEqual(server.threads()['c1']['status'], 'resolved')


if __name__ == '__main__':
    unittest.main()
