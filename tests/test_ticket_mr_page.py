"""The merge request's screen in a real WebKit page (tests/mr_page.py), with real keys and the real mouse button: from an assigned ticket to a merged one,
the one question before a merge, and what's yours or a colleague's staying as it is. Git is real, GitLab and Claude are stand-ins."""

import json
import os
import re
import shutil
import unittest

from tests.mr_page import DESCRIPTION, MrServer, said, talk
from tests.test_page import build_page_check
from tests.test_ticket_page import SIZES, probe
from tests.ticket_page import LENA, look

MR = '#t/101/355/merge-request'
COLUMNS = ['Development: In Progress', 'Code: Review', 'Testing: Staging Internal Track']
# click(element) presses where it is on screen, if nothing covers it. cue(n): what server.on_cue does next is done. S(): the ticket's sheet.
HANDS = """
const posts = [], realFetch = window.fetch;
window.fetch = (...args) => { if (args[1]?.method === 'POST') posts.push(String(args[0])); return realFetch(...args); };
const hand = (what) => webkit.messageHandlers.hand.postMessage(what);
const key = async (key, more = {}) => { await hand({ key, ...more }); await wait(150); };
const click = async (element, times = 1) => {
  if (!element) throw new Error('nothing to press');
  element.scrollIntoView({ block: 'nearest' }); await wait(80);
  const at = element.getBoundingClientRect(), x = at.left + at.width / 2, y = at.top + at.height / 2, there = document.elementFromPoint(x, y);
  if (!element.contains(there)) throw new Error(`covered: ${element.outerHTML.slice(0, 90)} by ${there?.outerHTML.slice(0, 90)}`);
  for (let n = 0; n < times; n += 1) for (const mouse of ['move', 'down', 'up']) await hand({ mouse, x, y });
  await wait(120);
};
const type = async (text) => { document.execCommand('insertText', false, text); await wait(60); };
const mr = (name) => $(`[data-mr="${name}"]`), row = (id) => $(`.mq-box [data-row="${id}"]`), heading = () => $('.mq-box .mq-title')?.textContent.trim();
const named = (words, inside = document) => [...inside.querySelectorAll('button')].find((each) => each.textContent.trim() === words);
const told = () => $('.mq-told > span:not(.spinner)')?.textContent ?? null, toasts = () => [...document.querySelectorAll('.toast')].map((each) => each.textContent.replace(/Undo$/, '').trim());
const field = async (element, text) => { await click(element); element.select(); await type(text); };
const enabled = (find, what) => until(() => find() && !find().disabled, what);
const sheetOf = (iid) => WB.mrPage.sheet(WB.state.tickets.find((each) => each.iid === iid)), S = () => sheetOf(355);
const cue = (n) => realFetch(`/api/mr/choices?what=milestone&mrProject=${990 + n}`);
const mine = () => posts.filter((path) => path.includes('/api/mr/'));
const go = async (address) => { location.hash = address; await wait(500); };
const ask = async () => { await enabled(() => mr('merge'), 'the merge button'); await click(mr('merge')); await enabled(() => mr('yes'), 'the question'); };
"""


@unittest.skipUnless(shutil.which('xcrun'), 'needs Xcode command line tools to build tools/page-check.swift')
class TicketMrPageTest(unittest.TestCase):
    maxDiff = None

    @classmethod
    def setUpClass(cls):
        build_page_check()

    def serve(self, state='review', **more):
        self.server = MrServer(state, **more).__enter__()
        self.addCleanup(self.server.__exit__)
        return self.server

    def see(self, body, address=MR, size=SIZES[0], fails=(), ready='.mq-box, .mq-new'):
        report = look(self.server, address, probe(HANDS + f"await until(() => $('{ready}'), 'the screen');" + body), size, seconds='1', frames=True)
        self.assertEqual(report['errors'], [], report)
        self.assertEqual([r for r in report['requests'] if r['status'] not in (200, 304) and not any(each in r['url'] for each in fails)], [], report)
        self.assertNotIsInstance(report['probe'], (str, type(None)), report)
        return report['probe']

    def whats(self):
        return [each['what'] for each in self.server.writes()]

    # Done when: from assigned to merged without opening GitLab

    def test_a_ticket_goes_from_assigned_to_merged(self):
        server = self.serve()
        started = self.see("""
          await click($('[data-start=only]')); await until(() => $('.st-card')?.dataset.phase === 'ready', 'it started');
          await until(() => $('[data-panel=merge-request]') || document.body.innerText.includes('!178'), 'its tab'); await key('m'); await until(() => $('.mq-box'), 'the screen');
          return [heading(), !!mr('merge'), !!mr('assign')];""", '#t/101/361', ready='[data-start=only]')
        self.assertEqual(started, ['Nothing to merge yet', False, False])
        iid, = (each['iid'] for each in server.now()['mrs'].values() if each['source_branch'].startswith('361-'))
        with open(os.path.join(server.worktree(), 'README.md'), 'a', encoding='utf-8') as file:
            file.write('It remembers the chapter.\n')
        asked = self.see("""
          await click(named('Open Git')); await until(() => screen() === 'git', 'Git'); await click(await until(() => $('.tg-message input'), 'the commit box'));
          await type('Remember the chapter'); await enabled(() => $('[data-act=commit-push]'), 'commit and push'); await click($('[data-act=commit-push]'));
          await until(() => toasts().some((each) => /Pushed \d+ commit/.test(each)), 'the push'); await wait(300); await key('m'); await until(() => heading() === 'Ready for a review?', 'it filled');
          const off = [mr('assign').disabled, mr('assign').textContent]; await click(await until(() => [...document.querySelectorAll('.mq-person')].find((each) => each.textContent.includes('Lena')), 'Lena'));
          const says = mr('assign').textContent; await click(mr('assign')); await until(() => !mr('assign') && toasts().length, 'she is asked');
          return [off, says, toasts().pop(), heading()];""", '#t/101/361/merge-request', ready='[data-row=head]')
        self.assertEqual(asked, [[True, f'Assign a reviewer, card to {COLUMNS[1]}'], f'Assign Lena, card to {COLUMNS[1]}', f'Lena is asked, and the card of #361 is in {COLUMNS[1]}', 'Merge blocked: 1 thing to clear'])
        server.change(lambda now: now['talk'].update({f'101/{iid}': [talk(said(7, LENA, 'Which chapter, when there are two books?'))]}))
        server.change(lambda now: now['mrs'][f'101/{iid}']['is'].update(pipeline='success', stages=[['test', 'success']], reviews={'lena': ['REVIEWED', False, '2026-12-10T08:00:00Z']}))
        answered = self.see("""
          const out = [heading()]; await click(named('Answer', row('threads'))); await until(() => document.activeElement.dataset.say, 'its box'); await type('The one opened last.');
          await click($(`[data-post="${document.activeElement.dataset.say}"]`)); await until(() => $('.mq-talk').textContent.includes('The one opened last.') && !document.activeElement.value, 'the answer');
          await click($('[data-settle]')); await until(() => !row('threads'), 'it settled'); return [...out, heading()];""", '#t/101/361/merge-request')
        self.assertEqual(answered, ['Merge blocked: 1 thing to clear', 'Ready to merge'])
        server.change(lambda now: now['mrs'][f'101/{iid}']['is'].update(reviews={'lena': ['APPROVED', True, '2026-12-10T09:00:00Z']}))
        merged = self.see("""
          const out = [heading()]; await ask(); out.push($('#mq-asks').textContent, mr('yes').textContent.trim()); await click(mr('yes'));
          await until(() => /^Merged into develop/.test(heading()), 'the merge'); await until(() => mr('hand'), 'the next step'); await wait(300);
          await enabled(() => mr('hand'), 'its button'); await click(mr('hand'), 2); await until(() => row('next')?.textContent.includes('waiting for testing'), 'the card');
          return [...out, !!row('worktree'), WB.tickets.mineRow('101-361').state];""", '#t/101/361/merge-request')
        self.assertEqual(merged[:4], ['Ready to merge', f'Merge !{iid} into develop?', 'Merge', True])
        self.assertIn('erged', json.dumps(merged[4]))
        self.assertEqual(self.whats(), ['make', 'reviewers', 'say', 'settle', 'merge'])
        self.assertEqual(server.gitlab()['labels']['361'], [COLUMNS[2]])
        self.assertEqual(server.mr(iid)['state'], 'merged')

    def test_the_whole_merge_box_shows(self):
        for state in ('review', 'long', 'approvals', 'unpushed', 'changes', 'running', 'merge-unpushed'):
            with self.subTest(state=state), MrServer(state) as self.server:
                room, box, top = self.see("""
                  await wait(700); if (mr('merge') && !mr('assign')) await ask(); const at = (element) => element.getBoundingClientRect();
                  let scroller = $('.mq-box').parentElement; while (scroller.scrollHeight <= scroller.clientHeight + 1 || getComputedStyle(scroller).overflowY === 'visible') scroller = scroller.parentElement;
                  return [Math.min(innerHeight, at(scroller).bottom), at($('.mq-box')).bottom, scroller.scrollTop];""", size='1280x800')
                self.assertEqual(top, 0)
                self.assertLessEqual(box, room)

    # The merge

    def test_it_asks_once_and_merges_once(self):
        server = self.serve('merge-unpushed', slow={'merge': 1})
        before = server.here()
        found = self.see("""
          const out = []; await enabled(() => mr('merge'), 'the merge button'); await click(mr('merge'), 2); await wait(800); out.push(mine(), document.activeElement.dataset.mr);
          await key('Enter'); await wait(200); out.push(!!mr('yes'), document.activeElement.dataset.mr);
          await ask(); await key('Escape'); out.push(!!mr('yes'), document.activeElement.dataset.mr, screen());
          await ask(); out.push($('#mq-means').textContent, mr('yes').textContent.trim());
          const yes = mr('yes'); await click(yes, 2); yes.click(); out.push(!!mr('merge'), $('.mq-busy')?.textContent);
          await until(() => /^Merged into/.test(heading()), 'the merge'); await until(() => row('work'), 'what stayed'); await wait(500);
          return [...out, mine(), row('work').textContent, document.querySelectorAll('[data-mr=merge]').length];""")
        self.assertEqual(found, [[], 'no', False, 'merge', False, 'merge', 'merge-request',
                                 'Everyone on the project gets it, and it can’t be undone.Your 2 uncommitted files and 1 unpushed commit won’t be in it. That stays on this Mac and needs a new merge request.',
                                 'Merge without them', False, 'Merging !177…', ['/api/mr/merge'], 'Not merged: 2 uncommitted files and 1 unpushed commitOnly on this Mac. It needs a new merge request.Open Git', 0])
        self.assertEqual(self.whats(), ['merge'])
        self.assertEqual(server.here(), before)

    def test_nothing_offers_the_merge_again_before_the_page_says_merged(self):
        for state, says in (('merge', 'Merged into'), ('merge', 'Someone pushed')):
            with self.subTest(says=says), MrServer(state) as self.server:
                acts = [lambda: self.server.change(lambda now: now.update(slow={'page': 3}))]
                if says == 'Someone pushed':
                    acts.insert(0, self.server.push_by_someone)
                self.server.on_cue(*acts)
                found = self.see("""
                  await ask(); for (let n = 0; n < ACTS; n += 1) await cue(n); await click(mr('yes')); const offered = [];
                  for (let n = 0; n < 100 && !(heading() || '').startsWith('Merged') && !told(); n += 1) { if (mr('merge') && !mr('merge').disabled) offered.push(heading()); await wait(50); }
                  for (let n = 0; n < 80; n += 1) { if (mr('merge') && !mr('merge').disabled && mr('merge').closest('.mq-box') && S().now().sha === S().spent.peek()?.sha) offered.push('stale'); await wait(50); }
                  return [offered, mine()];""".replace('ACTS', str(len(acts))))
                self.assertEqual(found, [[], ['/api/mr/merge']])
                self.assertEqual(self.whats(), ['merge'])

    def test_the_question_closes_when_what_it_says_changes(self):
        server = self.serve('merge')
        server.on_cue(lambda: self.dirty(server))
        found = self.see("""
          await ask(); const said = $('#mq-means').textContent; await cue(0); await WB.tickets.workspace(WB.state.tickets.find((each) => each.iid === 355)).reload(); await S().page.reload();
          await until(() => !mr('yes'), 'it closed'); return [said.includes('won’t be in it'), told(), mine()];""")
        self.assertEqual(found, [False, 'Your work on this Mac changed since you asked. Nothing was merged.', []])

    @staticmethod
    def dirty(server):
        with open(os.path.join(server.clone, 'README.md'), 'a', encoding='utf-8') as file:
            file.write('A change of mine.\n')

    def test_no_answer_is_never_a_second_merge(self):
        for silent, says in (('after', 'Merged into'), ('before', 'GitLab didn’t answer, and !177 isn’t merged.')):
            with self.subTest(silent=silent), MrServer('merge', silent={'merge': silent}) as self.server:
                found = self.see("""
                  WB.mrPage.lookMs = 200; const busy = []; new MutationObserver(() => busy.push(told())).observe(document.body, { childList: true, subtree: true, characterData: true });
                  await ask(); await click(mr('yes')); await until(() => (told() || heading()).startsWith(SAYS), 'what is true'); await wait(600);
                  return [busy.includes('GitLab didn’t answer. Checking whether it merged…'), mine()];""".replace('SAYS', json.dumps(says)))
                self.assertEqual(found, [silent == 'before', ['/api/mr/merge']])
                self.assertEqual(self.whats(), ['merge'])

    def test_a_commit_pushed_since_merges_nothing(self):
        server = self.serve('merge')
        server.on_cue(server.push_by_someone)
        found = self.see("""
          await field($('.mq-message'), 'In my own words'); await ask(); await cue(0); await click(mr('yes')); await until(() => told(), 'the refusal'); await wait(500);
          return [told(), $('.mq-message').value, screen()];""")
        self.assertEqual(found, ['Someone pushed to this branch since you looked. Nothing was merged.', 'In my own words', 'merge-request'])
        self.assertEqual((self.whats(), server.mr()['state']), (['merge'], 'opened'))

    def test_the_question_closes_when_something_blocks(self):
        server = self.serve('merge')
        server.on_cue(lambda: server.change(lambda now: now['talk']['101/177'].append(talk(said(9, LENA, 'Wait, not yet.')))))
        found = self.see("""
          await ask(); await cue(0); await S().page.reload(); await until(() => !mr('yes'), 'it closed'); await wait(200);
          return [told(), heading(), !!mr('merge'), mine(), document.activeElement !== document.body];""")
        self.assertEqual(found, ['Something blocks it now. Nothing was merged.', 'Merge blocked: 1 thing to clear', False, [], True])

    def test_refused_and_not_allowed(self):
        for words, says, off in (('glab: 405 Method Not Allowed (HTTP 405)', 'GitLab didn’t merge it. It didn’t say why.', False), ('glab: 403 Forbidden (HTTP 403)', 'You can’t merge into develop. Ask a maintainer.', True)):
            with self.subTest(words=words), MrServer('merge', refuse={'merge': words}) as self.server:
                found = self.see("await ask(); await click(mr('yes')); await until(() => told() && mr('merge'), 'the refusal'); await wait(500); return [told(), mr('merge').disabled];")
                self.assertEqual(found, [says, off])

    def test_merging_by_itself_and_not(self):
        server = self.serve('running')
        found = self.see("""
          const out = []; await enabled(() => mr('auto'), 'the button'); await click(mr('auto')); await enabled(() => mr('yes'), 'the question'); out.push($('#mq-asks').textContent);
          await click(mr('yes')); await until(() => mr('cancel-auto'), 'it waits'); out.push(row('merge').textContent);
          await click(mr('cancel-auto')); await until(() => mr('auto'), 'it stopped'); return [...out, toasts().pop()];""")
        self.assertEqual(found, ['Merge !177 into develop when the pipeline passes?', 'Merges by itself when the pipeline passesCancel', '!177 won’t merge by itself'])
        self.assertEqual((self.whats(), server.mr()['state']), (['merge', 'cancel'], 'opened'))

    def test_no_key_does_anything_public(self):
        self.serve('merge')
        found = self.see("""
          const everywhere = async () => { for (const one of 'abcdefghijklmnopqrstuvwxyz') { await hand({ key: one }); await wait(25); await go('#t/101/355/merge-request'); } };
          const send = async () => { await key('Enter', { command: true }); await key('Enter', { command: true, shift: true }); };
          await enabled(() => mr('merge'), 'the screen'); $('.tf-screen').focus(); await send();
          await ask(); await send(); $('.tf-screen').focus(); await send(); if (mr('no')) await click(mr('no'));
          await click(mr('edit')); await field(mr('title'), 'Another title'); await key('Enter'); await send(); await click(mr('description')); await send();
          await click($('[data-say=new]')); await type('Not sent'); await send();
          await click($('[data-detail=labels] [data-pick]')); await click(await until(() => $('.tt-option'), 'the labels')); await send(); await click($('[data-detail=labels] [data-pick]'));
          $('.tf-screen').focus(); await key('m'); await wait(200); return [mine()];""")
        self.assertEqual((found, self.whats()), ([[]], []))

    # Text

    def test_editing_and_undo(self):
        server = self.serve()
        found = self.see("""
          const out = []; await click(mr('edit')); out.push(document.activeElement.dataset.mr); await field(mr('title'), '  A better title '); await click(mr('save')); await until(() => !mr('title'), 'it saved'); await wait(200);
          out.push($('.mq-name h1').textContent, document.activeElement.dataset.mr, toasts().pop()); await click([...document.querySelectorAll('.toast-undo')].pop()); await until(() => $('.mq-name h1').textContent.startsWith('Fall back'), 'the old one');
          await click(mr('edit')); await field(mr('title'), 'Kept over a reload'); return out;""")
        self.assertEqual([found[0], found[1].strip(), *found[2:]], ['title', 'A better title', 'edit', 'Saved !177 on GitLab'])
        self.assertEqual(server.mr()['description'], DESCRIPTION)
        self.assertEqual(self.whats(), ['text', 'text'])

    def test_text_changed_meanwhile_stays(self):
        server = self.serve()
        server.on_cue(lambda: server.mr(description='Lena’s own words'))
        found = self.see("""
          const out = []; await click(mr('edit')); await field(mr('description'), 'My words'); await cue(0); await click(mr('save')); await until(() => $('.mq-clash'), 'both');
          out.push($('.mq-clash pre').textContent, mr('description').value, mr('save').disabled); await click(named('Use GitLab’s')); await until(() => !mr('title'), 'theirs');
          return [...out, $('.mq-drawn').textContent.trim()];""")
        self.assertEqual(found, ['Lena’s own words', 'My words', True, 'Lena’s own words'])
        self.assertEqual((self.whats(), server.mr()['description']), ([], 'Lena’s own words'))

    def test_keeping_your_text_then_enter_saves_nothing(self):
        server = self.serve()
        server.on_cue(lambda: server.mr(title='Lena’s title'))
        found = self.see("""
          await click(mr('edit')); await field(mr('title'), 'My title'); await cue(0); await click(mr('save')); await until(() => mr('mine'), 'the clash');
          mr('mine').focus(); await key('Enter'); await wait(300); const on = document.activeElement.dataset.mr; await key('Enter'); await key('Enter', { command: true }); await wait(1200);
          return [on, mine().length, $('.mq-name h1').textContent];""")
        self.assertEqual(found, ['title', 1, 'Lena’s title'])
        self.assertEqual((self.whats(), server.mr()['title']), ([], 'Lena’s title'))

    def test_claudes_draft_is_only_a_draft(self):
        server = self.serve()
        found = self.see("""
          const out = []; await click(mr('edit')); await field(mr('title'), 'Half a title'); await click(mr('draft')); await until(() => $('.mq-form.is-claude') && mr('title'), 'the draft');
          out.push(mr('title').value); await click(mr('cancel')); await until(() => !$('.mq-form.is-claude'), 'it went'); out.push(mr('title').value); return out;""")
        self.assertEqual((found, self.whats()), (['Library: Fall back to the artifact service when Cloudflare fails', 'Half a title'], []))
        found = self.see("await click(mr('draft')); await until(() => $('.mq-form.is-claude') && mr('title'), 'the draft'); await click(mr('save')); await until(() => !mr('title'), 'it saved'); return [$('.mq-name h1').textContent];")
        self.assertEqual(found, ['Library: Fall back to the artifact service when Cloudflare fails'])
        self.assertNotRegex(json.dumps(server.writes()), re.compile('claude|gloop|anthropic|\\bAI\\b', re.I))

    # People

    def test_reviewers_someone_else_added_stay(self):
        server = self.serve()
        sipho = {'id': 4, 'username': 'sipho', 'name': 'Sipho Dlamini'}
        server.on_cue(lambda: server.mr(reviewers=[*server.mr()['reviewers'], sipho]))
        self.see("""
          await click($('[data-detail=reviewers] [data-pick]')); await until(() => $('.tt-option'), 'the people'); await cue(0);
          await click([...document.querySelectorAll('.tt-option')].find((each) => each.textContent.includes('Tom'))); await click(mr('save-detail')); await until(() => !$('.tt-pick'), 'it saved'); return [1];""")
        self.assertEqual([each['username'] for each in server.mr()['reviewers']], ['lena', 'sipho'])

    def test_the_card_that_stays_behind_is_moved_later(self):
        server = self.serve('ready')
        server.gitlab(refuse={'card': 'glab: 500 Internal Server Error (HTTP 500)'}, labels={'355': [COLUMNS[0]]})
        server.on_cue(lambda: server.gitlab(refuse={}))
        found = self.see("""
          await click(await until(() => $('.mq-person'), 'the people')); await click(mr('assign')); await until(() => mr('move-card'), 'the rest'); const says = told(), early = mr('move-card').disabled;
          await cue(0); await enabled(() => mr('move-card'), 'it armed'); await click(mr('move-card')); await until(() => toasts().some((each) => each.includes('is in')), 'it moved'); return [says, early];""")
        self.assertEqual(found, ['Lena is asked. The card didn’t move', True])
        self.assertEqual((server.gitlab()['labels']['355'], len(self.whats())), ([COLUMNS[1]], 1))

    def test_a_merged_ticket_not_among_yours_still_has_its_next_step(self):
        server = self.serve('merged')
        found = self.see("""
          const T = WB.tickets, own = T.mineRow; T.mineRow = (key) => (key === '101-348' ? undefined : own(key)); await go('#t/101/355/ticket'); await go('#t/101/348/merge-request');
          await enabled(() => mr('hand'), 'the next step'); await click(mr('hand'), 2); await until(() => row('next')?.textContent.includes('waiting for testing'), 'it moved'); return [mine()];""", '#t/101/348/merge-request')
        self.assertEqual(found, [['/api/mr/card']])
        self.assertEqual(server.gitlab()['labels']['348'], [COLUMNS[2]])

    def test_a_long_name_stays_on_one_line(self):
        self.serve('names')
        found = self.see("""
          const name = [...document.querySelectorAll('[data-detail=reviewers] .mq-who-is span')].find((each) => each.textContent.startsWith('Wilhelmina'));
          return [name.getClientRects().length, name.offsetHeight < 24, name.title];""", size='1280x800')
        self.assertEqual(found, [1, True, 'Wilhelmina Konstantinopoulou-Featherstonehaugh'])

    def test_asking_again(self):
        self.serve('changes')
        found = self.see("""
          const again = () => named('Ask Lena again'), off = again().disabled; await click($('[data-settle]')); await enabled(again, 'she can be asked');
          await click(again()); await until(() => toasts().some((each) => each.includes('asked again')), 'it asked'); return [off, toasts().pop()];""")
        self.assertEqual(found, [True, 'Lena is asked again'])
        self.assertEqual(self.whats(), ['settle', 'rereview'])

    # Talk

    def test_a_comment_that_fails_stays_and_then_goes_once(self):
        server = self.serve(refuse={'say': 'glab: 500 Internal Server Error (HTTP 500)'}, slow={'say': 0.5})
        server.on_cue(lambda: server.change(lambda now: now.update(refuse={})))
        found = self.see("""
          const box = () => $('[data-say=new]'), post = () => $('[data-post=new]'); await click(box()); await type('Thanks, all.'); await click(post(), 2);
          const says = await until(() => $('.mq-activity > .mq-reply [role=alert]'), 'the trouble'), kept = box().value; await cue(0); await click(post(), 2);
          await until(() => !box().value, 'it went'); await until(() => /Thanks, all/.test($('.mq-activity').textContent), 'it is there'); await wait(800); return [!!says.textContent, kept, document.activeElement === box(), [...document.querySelectorAll('.mq-said')].filter((each) => each.textContent.includes('Thanks, all.')).length];""", fails=('/api/mr/say',))
        self.assertEqual(found, [True, 'Thanks, all.', True, 1])
        self.assertEqual([(each['what'], each['body']) for each in server.writes()], [('say', 'Thanks, all.')])

    def test_claude_gets_a_thread_and_gitlab_nothing(self):
        server = self.serve()
        self.see("""
          await click($('[data-open-thread] .arm')); await until(() => posts.some((path) => path.includes('/api/review/')), 'it went'); await wait(1500); return [1];""")
        self.assertEqual((len(server.told()), 'Does this also fall back' in server.told()[0], self.whats()), (1, True, []))

    def test_the_ways_out(self):
        self.serve('conflicts')
        found = self.see("""
          await click(row('conflict').querySelector('.arm')); await until(() => $('#chat-input').value, 'the request'); const request = $('#chat-input').value;
          await click(named('Open Git')); return [/develop/.test(request), screen(), posts.filter((path) => path.includes('/api/chat'))];""")
        self.assertEqual(found, [True, 'git', []])
        self.serve()
        found = self.see("""
          await until(() => named('Log'), 'the job'); await click(named('Log')); await until(() => $('.side-panel'), 'the log'); await key('Escape'); await until(() => !$('.side-panel'), 'it closed'); const still = screen();
          await click(named('Go to line')); await until(() => $('.cr-paper [data-thread="gl:d1"]'), 'the thread'); return [still, screen()];""", fails=('/api/pipelines/job', '/api/pipelines/log'))  # it has no logs
        self.assertEqual(found, ['merge-request', None])

    def test_escape_closes_one_thing_at_a_time(self):
        self.serve('merge')
        found = self.see("""
          const out = [], now = () => out.push([!!mr('yes'), !!$('.tt-pick'), document.activeElement.tagName === 'TEXTAREA', screen()]);
          await click($('[data-detail=labels] [data-pick]')); await until(() => $('.tt-option'), 'the labels'); await ask(); now(); await key('Escape'); now(); await key('Escape'); now();
          await click($('[data-say=new]')); await type('Kept'); now(); await key('Escape'); now(); await key('Escape'); now(); await key('m'); await until(() => $('[data-say=new]'), 'again'); return [...out, $('[data-say=new]').value];""")
        self.assertEqual(found, [[True, True, False, 'merge-request'], [False, True, False, 'merge-request'], [False, False, False, 'merge-request'], [False, False, True, 'merge-request'],
                                 [False, False, False, 'merge-request'], [False, False, False, None], 'Kept'])

    # Somewhere else by then

    def test_what_arrives_after_you_left_stays_with_its_ticket(self):
        server = self.serve('merge', slow={'merge': 2})
        found = self.see("""
          await ask(); await click(mr('yes')); await go('#t/101/348/merge-request'); await until(() => $('.mq-name h1')?.textContent.startsWith('Hide'), 'the other'); const was = $('.mq').innerText.replace(/\\d+ \\w+ ago/g, '');
          await until(() => toasts().some((each) => each.includes('Merged !177')), 'it merged'); await wait(800);
          return [$('.mq').innerText.replace(/\\d+ \\w+ ago/g, '') === was, $('.mq-name .gl-link').textContent.trim(), told()];""")
        self.assertEqual(found, [True, '!170', None])
        self.assertEqual([(each['what'], each['mr']) for each in server.writes()], [('merge', 177)])

    def test_a_question_left_open_is_gone_when_you_come_back(self):
        self.serve('merge')
        found = self.see("""
          await ask(); await go('#t/101/348/merge-request'); await until(() => $('.mq-name h1')?.textContent.startsWith('Hide'), 'the other'); await go('#t/101/355/merge-request');
          await until(() => mr('merge'), 'back'); return [!!mr('yes'), mine()];""")
        self.assertEqual(found, [False, []])

    # Without GitLab, and without one

    def test_without_gitlab_the_last_known_stays(self):
        server = self.serve('merge')
        server.on_cue(lambda: server.change(lambda now: now.update(down='dial tcp: lookup gitlab.example.com: no such host')))
        found = self.see("""
          await click(mr('edit')); await field(mr('title'), 'Typed before'); await cue(0); await S().page.reload().catch(() => null); await until(() => $('.mq-old'), 'it says so');
          return [$('.mq-old span').textContent, [...document.querySelectorAll('.mq .button.public')].every((each) => each.disabled), mr('title').value, heading()];""", fails=('/api/',))
        self.assertRegex(found[0], r'VPN.*This is how it was')
        self.assertEqual(found[1:], [True, 'Typed before', 'Ready to merge'])

    def test_making_one_later(self):
        server = self.serve('none', refuse={'make': 'glab: 500 Internal Server Error (HTTP 500)'})
        server.gitlab(labels={'355': []})
        server.on_cue(lambda: server.change(lambda now: now.update(refuse={})))
        found = self.see("""
          const out = [mr('make').textContent.trim()]; await field(mr('title'), 'Falls back'); await click(mr('make'), 2); await until(() => $('.mq-new [role=alert]'), 'the refusal'); await wait(300);
          out.push($('.mq-new [role=alert]').textContent.split(':')[0], mr('title').value); await cue(0); await enabled(() => mr('make'), 'again'); await click(mr('make'), 2); await until(() => $('.mq-box'), 'it is there'); return [...out, $('.mq-name h1').textContent];""")
        self.assertEqual(found, [f'Push 1 commit and create it, card to {COLUMNS[0]}', 'Pushed. GitLab didn’t make the merge request', 'Falls back', 'Falls back'])
        self.assertEqual(self.whats(), ['make'])

    def test_everything_else_works_without_this_part(self):
        self.server = MrServer('merge', config={'modulesOff': ['tickets-merge-request']}).__enter__()
        self.addCleanup(self.server.__exit__)
        found = self.see("await until(() => WB.tickets.mineRow('101-355')?.next, 'My tickets'); await key('i'); await wait(400); return [!!WB.mrPage, screen(), WB.tickets.mineRow('101-355').blockers];", '#t/101/355', ready='.tf-tabs, .tf-centre')
        self.assertEqual(found, [False, 'ticket', 0])


if __name__ == '__main__':
    unittest.main()
