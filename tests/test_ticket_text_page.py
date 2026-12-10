"""The ticket's screen in a real WebKit page (tests/ticket_text_page.py), with real keys and the real mouse button: sections edited and drafted,
the sidebar, saving past someone else's changes, comments, handing to testing and closing. GitLab and Claude are stand-ins."""

import shutil
import unittest

from tests.test_page import build_page_check
from tests.test_ticket_page import SIZES, probe
from tests.ticket_page import look
from tests.ticket_text_page import ANSWERS, DESCRIPTION, DRAFTED, EMAIL, MILESTONES, TextServer, label

# click(element) presses where it is on screen, if nothing covers it; posts: every POST that left the page; part('Background'): that section.
HANDS = """
const posts = [], realFetch = window.fetch;
window.fetch = (...args) => { if (args[1]?.method === 'POST') posts.push(String(args[0])); return realFetch(...args); };
const hand = (what) => webkit.messageHandlers.hand.postMessage(what);
const key = async (key, more = {}) => { await hand({ key, ...more }); await wait(200); };
const click = async (element) => {
  if (!element) throw new Error('nothing to press');
  element.scrollIntoView({ block: 'center' }); await wait(80);
  const at = element.getBoundingClientRect(), x = at.left + at.width / 2, y = at.top + at.height / 2, there = document.elementFromPoint(x, y);
  if (!element.contains(there)) throw new Error(`covered: ${element.outerHTML.slice(0, 90)} by ${there?.outerHTML.slice(0, 90)}`);
  for (const mouse of ['move', 'down', 'up']) await hand({ mouse, x, y });
  await wait(250);
};
const type = async (text) => { document.execCommand('insertText', false, text); await wait(60); };
const retype = async (box, text) => { box.focus(); box.select(); await type(text); };
const all = (q, inside = document) => [...inside.querySelectorAll(q)];
const part = (name) => $(`.tt section[aria-label="${name}"]`), field = (name) => $(`.tt [data-field=${name}]`);
const button = (inside, words) => all('button', inside).find((each) => each.textContent.trim() === words);
const bar = () => $('[data-unsaved] .tt-bar-says')?.textContent.replace('Not on GitLab yet: ', '') ?? null, save = () => $('[data-save]');
const tab = () => $('.mt-tab-next').textContent.trim(), says = (name) => part(name).querySelector('.tt-md')?.textContent.trim();
const toasts = () => all('.toast').map((each) => each.textContent.replace(/Undo$/, '').trim());
const undo = async () => { all('.toast-undo').pop().click(); await wait(400); };
const toGitLab = () => posts.filter((path) => /ticket\\/(save|comment)|tickets\\/(hand|close|reopen)/.test(path));
const sheet = () => WB.tickets.sheet(WB.tickets.ticketOf(WB.tickets.selectedKey.value));
const edit = async (name, text) => { await click(part(name).querySelector('[data-edit]')); await retype(document.activeElement, text); };
const saved = async () => { await click(save()); await until(() => !sheet().saving.value, 'the save'); await wait(300); };
const ready = () => until(() => $('.tt [data-part]') && $('.tt-activity .tt-event, .tt-activity .tt-comment:not(.is-new)') && $('.mt-tab-next .mt-next'), 'the ticket');
await ready(); await wait(400);
"""
TICKET = '#t/101/355/ticket'


@unittest.skipUnless(shutil.which('xcrun'), 'needs Xcode command line tools to build tools/page-check.swift')
class TicketTextPageTest(unittest.TestCase):
    maxDiff = None

    @classmethod
    def setUpClass(cls):
        build_page_check()

    def setUp(self):
        self.server = TextServer().__enter__()
        self.addCleanup(self.server.__exit__)

    def see(self, body, address=TICKET, size=SIZES[0], fails=()):
        report = look(self.server, address, probe(HANDS + body), size, seconds='1', frames=True)
        self.assertEqual(report['errors'], [], report)
        self.assertEqual([r for r in report['requests'] if r['status'] not in (200, 304) and not any(each in r['url'] for each in fails)], [], report)
        self.assertNotIsInstance(report['probe'], (str, type(None)), report)
        return report['probe']

    def colleague(self, **change):
        """Someone else's change on GitLab, after the page read the ticket and before you save."""
        self.server.gitlab(meanwhile={'101/355': change})

    # Job 13: rewrite one section with Claude, and save it

    def test_rewrite_a_section_and_save_it(self):
        found = self.see("""
          const out = [];
          await click(part('Background').querySelector('.arm'));
          await until(() => part('Background').querySelector('[data-keep]'), 'the draft');
          out.push(says('Background'), toGitLab().length, bar());
          await click(part('Background').querySelector('[data-keep]'));
          out.push(bar(), tab(), toGitLab().length, toasts().pop());
          await saved();
          return [...out, bar(), tab() !== 'Text not saved', toGitLab().length, toasts().pop(), says('Background')];""", size=SIZES[1])
        self.assertEqual(found, [DRAFTED, 0, None, 'Background', 'Text not saved', 0, 'Kept. Not on GitLab until you save.', None, True, 1, '#355 saved to GitLab', DRAFTED])
        now = self.server.ticket()['description']
        self.assertIn(DRAFTED, now)
        self.assertEqual(now[now.index('## Solution'):], DESCRIPTION[DESCRIPTION.index('## Solution'):])
        self.assertEqual(len(self.server.writes()), 1)

    # Editing

    def test_edit_done_cancel_undo_all(self):
        found = self.see("""
          const out = [];
          await edit('Background', 'Mine.');
          out.push(save() === null, tab());
          await click(part('Background').querySelector('[data-cancel]')); out.push(says('Background').startsWith('Book downloads'), tab() !== 'Text not saved');
          await undo(); out.push(part('Background').querySelector('textarea').value);
          await click(part('Background').querySelector('[data-done]')); out.push(says('Background'), bar(), document.activeElement.matches('[data-edit]'));
          for (const mouse of [1, 2]) part('Solution').querySelector('.tt-md').dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
          await wait(); out.push(document.activeElement === part('Solution').querySelector('textarea'), save().disabled, save().parentElement.dataset.line);
          await click(part('Solution').querySelector('[data-done]')); out.push(bar(), save().disabled);
          await click($('[data-undo-all]')); out.push(bar(), says('Background').startsWith('Book downloads'));
          await undo(); return [...out, bar(), says('Background'), toGitLab()];""")
        self.assertEqual(found, [True, 'Text not saved', True, True, 'Mine.', 'Mine.', 'Background', True, True, True, 'Finish the part you are editing first', 'Background', False,
                                 None, True, 'Background', 'Mine.', []])
        self.assertEqual(self.server.writes(), [])

    def test_every_field_in_one_press(self):
        found = self.see("""
          const pick = async (name, words) => { await click(field(name).querySelector('[data-pick]')); await click(await until(() => all('.tt-option', field(name)).find((each) => each.textContent.trim() === words), words)); };
          await retype($('[data-title]'), 'A new title');
          await pick('assignee', 'Lena Novak'); await pick('milestone', '2026.6'); await pick('column', 'Development: In Progress');
          await pick('labels', 'API'); await click(all('.tt-option', field('labels')).find((each) => each.textContent.trim() === 'App'));
          const offered = all('.tt-option', field('labels')).some((each) => each.textContent.includes('Code: Review')); await click(all('.tt-option', field('labels')).find((each) => each.textContent.trim() === 'PriorityLow'));
          await key('Escape'); const closed = !offered && !$('.tt-pick') && $('.tf-screen') !== null && document.activeElement === field('labels').querySelector('[data-pick]');
          await click(field('due').querySelector('[data-pick]')); const due = field('due').querySelector('input');
          due.value = '2026-12-24'; due.dispatchEvent(new Event('change', { bubbles: true })); await wait();
          await edit('Solution', 'Shorter.'); await click(part('Solution').querySelector('[data-done]'));
          await click(button($('.tt'), 'Write')); await type('- [ ] Open a book.'); await click(part('Testing').querySelector('[data-done]'));
          const names = bar(), before = toGitLab().length; await saved();
          return [closed, names, before, bar(), toGitLab().length];""")
        self.assertEqual(found, [True, 'title, Solution, Testing, assignee, milestone, board column, labels, due date', 0, None, 1])
        now = self.server.ticket()
        self.assertEqual((now['title'], now['assignees'][0]['name'], now['milestone']['title'], now['due_date']), ('A new title', 'Lena Novak', '2026.6', '2026-12-24'))
        self.assertEqual({each['name'] for each in now['labels']}, {'Feature', 'Priority::Low', 'API', 'Development: In Progress'})
        self.assertIn('Shorter.', now['description'])
        self.assertRegex(now['description'], r'(?s)<!-- workbench:testing -->\s*## Testing\s+- \[ \] Open a book\.\s*<!-- /workbench:testing -->')
        self.assertEqual(now['description'][:now['description'].index('## Solution')], DESCRIPTION[:DESCRIPTION.index('## Solution')])

    # Saving past someone else

    def test_someone_else_changed_another_section(self):
        self.colleague(description=DESCRIPTION.replace('Never fall back', 'Do not fall back'))
        found = self.see("""await edit('Background', 'Mine.'); await click(part('Background').querySelector('[data-done]')); await saved();
          return [bar(), toasts().pop(), says('Background'), says('Solution').includes('Do not fall back')];""")
        self.assertEqual(found, [None, '#355 saved to GitLab, with what someone else changed there: Solution', 'Mine.', True])
        now = self.server.ticket()['description']
        self.assertTrue('Mine.' in now and 'Do not fall back' in now, now)

    def test_both_changed_a_section_and_the_title(self):
        self.colleague(description=DESCRIPTION.replace('This is an app-only change.', 'Theirs.'), title='Their title')
        found = self.see("""
          await retype($('[data-title]'), 'My title'); await edit('Background', 'Mine.'); await click(part('Background').querySelector('[data-done]')); await saved();
          const both = all('[data-side]', part('Background')).map((each) => [each.dataset.side, each.textContent.includes('Mine.'), each.textContent.includes('Theirs.')]);
          const out = [both, save().disabled, $('.tt-field-clash b').textContent, tab()];
          await click(button($('.tt-field-clash'), 'Use mine')); await click(button(part('Background'), 'Use GitLab’s'));
          out.push(bar(), says('Background').includes('Theirs.')); await saved();
          return [...out, bar(), $('[data-title]').value];""")
        self.assertEqual(found, [[['yours', True, False], ['theirs', False, True]], True, 'Their title', 'Text not saved', 'title', True, None, 'My title'])
        self.assertEqual(self.server.ticket()['title'], 'My title')
        self.assertEqual(self.server.ticket()['description'], DESCRIPTION.replace('This is an app-only change.', 'Theirs.'))

    def test_a_poll_while_you_write(self):
        self.server.ticket()
        theirs = DESCRIPTION.replace('This is an app-only change.', 'Theirs.')
        found = self.see(f"""
          await edit('Background', 'Mine.');
          const page = sheet().page.state.value.data, theirs = {theirs!r};
          sheet().page.set({{ ...page, description: theirs, sections: page.sections.map((each, n) => (n ? each : {{ ...each, body: 'Theirs.', html: null }})) }}); await wait();
          const kept = part('Background').querySelector('textarea').value, focus = document.activeElement.tagName;
          await click(part('Background').querySelector('[data-done]')); return [kept, focus, says('Background'), bar()];""")
        self.assertEqual(found, ['Mine.', 'TEXTAREA', 'Mine.', 'BackgroundThe description changed on GitLab meanwhile. Saving keeps those changes too.'])

    # Saving goes wrong

    def test_what_gitlab_refuses_is_what_is_left(self):
        self.server.gitlab(refuse={'milestone_id': 'glab: 403 Forbidden (HTTP 403)'})
        found = self.see("""
          await click(field('milestone').querySelector('[data-pick]')); await click(await until(() => all('.tt-option', field('milestone')).find((each) => each.textContent.trim() === '2026.6'), 'it'));
          await edit('Background', 'Mine.'); await click(part('Background').querySelector('[data-done]')); const before = bar(); await saved();
          return [before, bar().startsWith('milestoneCouldn’t save. milestone: '), says('Background'), tab(), save().disabled];""")
        self.assertEqual(found, ['Background, milestone', True, 'Mine.', 'Text not saved', False])
        self.assertIn('Mine.', self.server.ticket()['description'])
        self.assertEqual(self.server.ticket()['milestone']['title'], MILESTONES[0]['title'])

    def test_gitlab_away_then_a_reload_then_saved(self):
        found = self.see("""
          await edit('Background', 'Mine.'); await click(part('Background').querySelector('[data-done]'));
          const real = window.fetch; window.fetch = (path, ...rest) => (String(path).includes('/api/ticket/save') ? Promise.resolve(new Response(JSON.stringify({ error: 'GitLab is away.' }), { status: 409, headers: { 'Content-Type': 'application/json' } })) : real(path, ...rest));
          await click(save()); await wait(400); const failed = [bar(), says('Background'), save().disabled]; window.fetch = real;
          await edit('Solution', 'Half a thou'); await wait(300);
          const frame = document.createElement('iframe'); Object.assign(frame.style, { position: 'fixed', inset: 0, width: '1400px', height: '900px', zIndex: 999 }); frame.src = `/${location.hash}`; document.body.append(frame);
          const inside = (q) => frame.contentDocument?.querySelector(q); await until(() => inside('.tt section[aria-label=Solution] textarea'), 'the page again'); await wait(300);
          const again = [inside('.tt section[aria-label=Solution] textarea').value, inside('.tt section[aria-label=Background] .tt-md').textContent.trim(), inside('.mt-tab-next').textContent.trim()]; frame.remove();
          await click(part('Solution').querySelector('[data-cancel]')); await saved(); return [failed, again, bar()];""")
        self.assertEqual(found, [['BackgroundCouldn’t save. GitLab is away.', 'Mine.', False], ['Half a thou', 'Mine.', 'Text not saved'], None])
        self.assertIn('Mine.', self.server.ticket()['description'])

    def test_another_window_shows_the_same_text_and_takes_none_away(self):
        """Another window's write, as the browser tells of it; a box whose text that window let go of is still finished; and unsaved text outlives forty other tickets."""
        found = self.see("""
          const STORE = 'workbench.tickets.kept', read = () => JSON.parse(localStorage.getItem(STORE)), out = [];
          const theirs = async (change) => { const oldValue = localStorage.getItem(STORE), all = read(); change(all['101-355'].words, all); const newValue = JSON.stringify(all); localStorage.setItem(STORE, newValue);
            window.dispatchEvent(new StorageEvent('storage', { key: STORE, oldValue, newValue })); await wait(300); };
          await edit('Background', 'Mine'); await click(button(part('Background'), 'Done')); await wait(300); out.push(says('Background'), 'ticket text' in read()['101-355'].words);
          await theirs((words) => { const its = words['ticket text'].parts.find((each) => each.heading === 'Background'); its.body = its.body.replace('Mine', 'From there'); }); out.push(says('Background'));
          await click(part('Solution').querySelector('[data-edit]')); await click(button(part('Solution'), 'Cancel')); await wait(300); out.push(says('Background'), bar());
          await edit('Solution', 'Still mine'); await wait(300); await theirs((words) => { delete words['ticket text']; });
          await click(button(part('Solution'), 'Done')); await wait(300); out.push(says('Solution'), bar());
          await theirs((words, all) => { all['101-355'].at = 1; for (let n = 1; n < 60; n += 1) all[`9-${n}`] = { at: Date.now() + n, values: { tail: 'all' } }; });
          WB.tickets.kept('9-99', 'tail').value = 'since'; await wait(400); out.push('ticket text' in (read()['101-355']?.words || {}), Object.keys(read()).length);
          return out;""")
        self.assertEqual(found, ['Mine', True, 'From there', 'From there', 'Background', 'Still mine', 'Solution', True, 41])

    def test_text_stays_with_its_ticket(self):
        self.server.gitlab(slow=1.5)
        found = self.see("""
          const go = async (hash, iid) => { location.hash = hash; await until(() => $('.mt-tab-title em')?.textContent === `#${iid}` && $('.tt [data-part]'), iid); await wait(500); };
          await edit('Background', 'Mine.'); $('[data-comment]').focus(); await type('Half a comment');
          await go('#t/103/1166', 1166); const other = [part('Background') === null, $('[data-comment]').value, tab(), bar()];
          await go('#t/101/355/ticket', 355); const back = [part('Background').querySelector('textarea').value, $('[data-comment]').value];
          await click($('[data-panel=git] .tf-tab')); await click($('[data-panel=ticket] .tf-tab')); await until(() => part('Background'), 'it'); back.push(part('Background').querySelector('textarea').value);
          await click(part('Background').querySelector('[data-done]')); await click(save());
          await go('#t/103/1166', 1166); await until(() => toasts().some((each) => each.includes('#355 saved')), 'saved'); const after = [bar(), $('[data-title]').value.startsWith('Fw: ')];
          await go('#t/101/355/ticket', 355); return [other, back, after, bar(), says('Background'), $('[data-comment]').value];""")
        self.assertEqual(found, [[True, '', 'Start it', None], ['Mine.', 'Half a comment', 'Mine.'], [None, True], None, 'Mine.', 'Half a comment'])
        self.assertEqual([each['ticket'] for each in self.server.writes()], ['101/355'])

    # Drafts

    def test_draft_thrown_away_changed_and_looked_at(self):
        found = self.see("""
          const out = [], it = () => part('Background'), draft = () => until(() => it().querySelector('[data-keep]'), 'the draft');
          await click(it().querySelector('.arm')); await draft();
          await click(it().querySelector('[data-mine]')); out.push(says('Background').startsWith('Book downloads and cover images')); await click(it().querySelector('[data-mine]'));
          const wish = it().querySelector('input'); wish.focus(); await type('Shorter'); await key('Enter', { command: true }); out.push(it().querySelector('[data-stop]') === null);
          await key('Enter'); await until(() => it().querySelector('[data-stop]'), 'asking'); await draft(); out.push(says('Background'));
          await click(it().querySelector('[data-drop]')); out.push(says('Background').startsWith('Book downloads and cover images'), bar(), tab() !== 'Text not saved');
          await undo(); out.push(says('Background')); await click(it().querySelector('[data-keep]')); await undo(); out.push(Boolean(it().querySelector('[data-keep]')), bar());
          return [...out, toGitLab()];""")
        self.assertEqual(found, [True, True, 'Downloads stop when the worker fails.', True, None, True, 'Downloads stop when the worker fails.', True, None, []])

    def test_the_whole_description_skips_what_you_edit(self):
        self.server.claude([[r'^Rewrite this section', '=== 1 ===\nOnly this.']])
        found = self.see("""
          await edit('Background', 'Mine.'); await click($('.tt-whole .arm')); await until(() => part('Solution').querySelector('[data-keep]'), 'the draft');
          const box = part('Background').querySelector('textarea').value; await click(part('Background').querySelector('[data-done]'));
          return [box, says('Solution'), bar(), save().disabled, save().parentElement.dataset.line];""")
        self.assertEqual(found, ['Mine.', 'Only this.', 'Background', True, 'Keep the draft or throw it away first'])

    def test_a_draft_stopped_and_a_draft_that_fails(self):
        self.server.think(1.5)
        self.server.claude([[r'^Rewrite', DRAFTED], [r'^Write the testing', None]])
        found = self.see("""
          const it = () => part('Background'); await click(it().querySelector('.arm')); const focus = document.activeElement.matches('[data-stop]');
          await click(it().querySelector('[data-stop]')); await wait(2200); const stopped = [it().querySelector('[data-keep]'), says('Background').startsWith('Book downloads')];
          await click($('.tt [data-testing] .arm')); await until(() => toasts().some((each) => each.includes('#355: ')), 'why'); await wait();
          return [focus, stopped, $('.tt [data-testing]') !== null, part('Testing').querySelector('textarea, [data-keep]'), bar(), tab() !== 'Text not saved'];""", fails=['/api/ticket/draft'])
        self.assertEqual(found, [True, [None, True], True, None, None, True])

    def test_testing_steps_drafted(self):
        found = self.see("""await click($('.tt [data-testing] .arm')); await until(() => part('Testing')?.querySelector('[data-keep]'), 'the steps'); await click(part('Testing').querySelector('[data-keep]'));
          const names = bar(); await saved(); return [names, all('.tt section[aria-label=Testing]').length];""")
        self.assertEqual(found, ['Testing', 1])
        now = self.server.ticket()['description']
        self.assertEqual((now.count('<!-- workbench:testing -->'), now.count('## Testing'), now.startswith(DESCRIPTION.rstrip())), (1, 1, True))

    def test_a_description_from_an_email(self):
        found = self.see("""
          const out = [$('.tf-screen'), $('.tf-text > .tt') !== null, $('[data-panel=ticket]').classList.contains('on')], version = () => $('[data-version]');
          await click($('.tt-whole .arm')); await until(() => version()?.querySelector('[data-keep]'), 'the version');
          out.push(all('.tt-h', version()).map((each) => each.textContent), toGitLab().length);
          await click(button(version(), 'Show the email')); out.push(version().textContent.includes('Kind regards')); await click(button(version(), 'Show Claude’s version'));
          await click(version().querySelector('[data-drop]')); out.push(says('Description').startsWith('Hi both')); await undo();
          await click(version().querySelector('[data-keep]')); out.push(bar()); await saved();
          return [...out, bar(), $('.tt details') !== null && !$('.tt details').open];""", '#t/103/1166')
        self.assertEqual(found, [None, True, True, ['Background', 'Solution', 'Testing'], 0, True, True, 'Background, Solution, Testing', None, True])
        now = self.server.ticket('103/1166')['description']
        self.assertTrue(now.startswith('## Background\n') and EMAIL in now and '<summary>Original email</summary>' in now, now)

    # Comments

    def test_comments(self):
        found = self.see("""
          const box = $('[data-comment]'), draft = () => $('[data-draft-comment]'); const out = [$('[data-post]').disabled, all('.tt-event').map((each) => each.textContent.replace(/ \\d.*$/, '').trim())];
          await click(draft()); await until(() => box.value, 'the draft'); out.push(box.value, toGitLab().length);
          await click(draft()); out.push(toasts().pop(), box.value);
          box.focus(); await key('Enter', { command: true }); out.push(toGitLab().length);
          await click($('[data-post]')); await until(() => !box.value, 'posted'); await until(() => all('.tt-comment:not(.is-new)').length === 2, 'it shows');
          return [...out, toGitLab().length];""")
        words = ANSWERS[2][1]
        self.assertEqual(found, [True, ['Lena Novak assigned to Test User', 'Lena Novak added App and Feature'], words, 0, 'Your own words are still there. Clear them first.', words, 0, 1])
        self.assertEqual(self.server.writes(), [{'ticket': '101/355', 'note': words}])

    def test_a_comment_gitlab_refuses(self):
        self.server.gitlab(refuse={'note': 'glab: 403 Forbidden (HTTP 403)'})
        found = self.see("""const box = $('[data-comment]'); box.focus(); await type('My words'); await click($('[data-post]')); await until(() => toasts().length, 'why'); return [box.value, toasts()[0].startsWith('The comment on #355 isn’t posted.')];""",
                         fails=['/api/ticket/comment'])
        self.assertEqual(found, ['My words', True])

    # No key writes to GitLab

    def test_no_key_saves_or_posts(self):
        found = self.see("""
          await edit('Background', 'Mine.'); for (const more of [{ command: true }, { control: true }]) await key('Enter', more);
          await click(part('Background').querySelector('[data-done]')); await retype($('[data-title]'), 'New title'); await key('Enter'); await key('Enter', { command: true });
          const title = $('[data-title]').value; $('.tt').focus();
          for (const each of 'abcdefghijklmnopqrstuvwxyz') { await key(each); if (!$('.tt') || document.activeElement.matches('input, textarea')) { document.activeElement.blur(); location.hash = '#t/101/355/ticket'; await until(() => $('.tt'), 'back'); $('.tt').focus(); } }
          location.hash = '#t/101/355/ticket'; await until(() => save(), 'the bar'); $('.tt').focus(); await key('Enter', { command: true }); await key('s', { command: true }); save().focus(); await key('Enter', { command: true });
          return [title, toGitLab(), bar()];""")
        self.assertEqual(found, ['New title', [], 'title, Background'])
        self.assertEqual(self.server.writes(), [])

    # Merged

    def test_merged_is_read_only_and_hands_over_with_its_steps(self):
        found = self.see("""
          const out = [all('.tt [data-edit], .tt [data-pick], .tt-whole').length, $('[data-title]').readOnly, $('[data-hand]').textContent];
          part('Background').dispatchEvent(new MouseEvent('dblclick', { bubbles: true })); await wait(); out.push(part('Background').querySelector('textarea'));
          await click($('[data-write-steps]')); await type('- [ ] Log in.'); out.push($('[data-hand]').disabled); await click(part('Testing').querySelector('[data-done]')); out.push($('[data-hand]').textContent);
          await click($('[data-hand]')); await until(() => toasts().some((each) => each.includes('handed')), 'handed'); await until(() => !$('[data-hand]') && !field('column').textContent.includes('Review'), 'it went');
          return [...out, toasts().pop(), bar(), toGitLab().length, field('column').textContent.replace('Board', '')];""", '#t/101/354/ticket')
        self.assertEqual(found, [0, True, 'Hand it to testing', None, True, 'Save and hand it to testing', 'Saved, and #354 handed to testing', None, 2, 'Testing: Staging Internal Track'])
        self.assertEqual([sorted(each) for each in self.server.writes()], [['description', 'ticket'], ['add_labels', 'remove_labels', 'ticket']])

    def test_a_save_that_fails_hands_nothing_over(self):
        self.server.gitlab(refuse={'description': 'glab: 403 Forbidden (HTTP 403)'})
        found = self.see("""await click($('[data-write-steps]')); await type('- [ ] Log in.'); await click(part('Testing').querySelector('[data-done]')); await click($('[data-hand]'));
          await until(() => toasts().some((each) => each.startsWith('#354: ')), 'why'); await wait(600); return [$('[data-hand]') !== null, says('Testing').includes('Log in.'), tab()];""", '#t/101/354/ticket')
        self.assertEqual(found, [True, True, 'Text not saved'])
        self.assertEqual(self.server.writes(), [])

    def test_close_and_undo(self):
        found = self.see("""await click($('[data-close]')); await until(() => toasts().includes('#15 closed'), 'closed'); await until(() => !$('[data-close]'), 'it went'); const after = [tab(), $('.mt-tab-title em').textContent];
          all('.toast-undo').pop().click(); await until(() => $('[data-close]'), 'it came back'); return [after, tab()];""", '#t/102/15/ticket')
        self.assertEqual(found, [['Closed', '#15'], 'Close it'])
        self.assertEqual(self.server.ticket('102/15')['state'], 'opened')

    # The text as the centre, until there are changes

    def test_the_first_changes_come_while_you_write(self):
        found = self.see("""
          const T = WB.tickets, centre = T.frame.centre(), real = centre.shows; let changes = false; centre.shows = (what) => changes && real(what);
          location.hash = '#t/101/355/page'; T.workspace(T.ticketOf('101-355')).set({ ...T.workspace(T.ticketOf('101-355')).state.value.data, n: 1 }); await until(() => $('.tf-text > .tt'), 'the text as the centre'); await ready();
          await click($('[data-panel=ticket] .tf-tab')); const once = [all('.tt').length, $('.tf-screen')]; await edit('Background', 'Half a sentence'); document.activeElement.setSelectionRange(4, 4);
          changes = true; T.workspace(T.ticketOf('101-355')).set({ ...T.workspace(T.ticketOf('101-355')).state.value.data, n: 2 }); await until(() => screen() === 'ticket', 'its screen'); await wait(500);
          const box = document.activeElement; return [once, box.value, box.selectionStart, all('.tt').length];""", '#t/101/355/ticket')
        self.assertEqual(found, [[1, None], 'Half a sentence', 4, 1])

    def test_it_fits_at_both_sizes(self):
        self.server.ticket(title='Averyveryveryverylongwordwithoutanyspace' * 4, labels=label('App') + [{'name': 'Scope::' + 'long' * 20, 'color': '#123456', 'text_color': '#FFFFFF'}])
        for size in SIZES:
            with self.subTest(size=size):
                found = self.see("""const body = $('.tf-body'); return [body.scrollWidth <= body.clientWidth, $('[data-title]').scrollHeight <= $('[data-title]').clientHeight + 1, all('.tt-label').every((each) => each.offsetWidth <= field('labels').offsetWidth)];""", size=size)
                self.assertEqual(found, [True, True, True])


if __name__ == '__main__':
    unittest.main()
