"""The Git screen in a real WebKit page, where a press, the focus or a redraw once did what nobody aimed at: a public button sliding under the
pointer, half a rename committed, a failure nobody heard of, a draft for files already committed, a merge of more than was shown."""

import os
import threading
import time
import unittest

from tests.git_page import BRANCH, FIRST, out
from tests import test_ticket_git_page as base
from tests.test_ticket_page import SIZES
from tests.ticket_page import git, write

# Where a button is, what is under a point, and a press there with the real mouse.
AIM = """
const mid = (e) => { const a = e.getBoundingClientRect(); return [Math.round(a.left + a.width / 2), Math.round(a.top + a.height / 2)]; };
const under = ([x, y]) => { const e = document.elementFromPoint(x, y)?.closest('button'); return e ? `${e.innerText.trim()}|${e.disabled}` : null; };
const hit = async ([x, y]) => { for (const mouse of ['move', 'down', 'up']) await hand({ mouse, x, y }); await wait(100); };
"""


class GitTrapsPageTest(unittest.TestCase):
    maxDiff = None
    setUpClass = base.TicketGitPageTest.setUpClass
    serve = base.TicketGitPageTest.serve
    see = base.TicketGitPageTest.see
    on_gitlab = base.TicketGitPageTest.on_gitlab

    def later(self, seconds, do):
        """Something another program does while the page is open."""
        threading.Thread(target=lambda: (time.sleep(seconds), do()), daemon=True).start()

    # A public press never lands where it wasn't aimed

    def test_pressing_twice_where_commit_was_never_hands_the_work_over(self):
        for size in SIZES:
            with self.subTest(size=size):
                self.serve(pushed=True, behind=0)
                found = self.see(AIM + """
                  await click(boxOf(1)); await click(message()); await type('One file'); const at = mid(act('commit'));
                  await hit(at); await till(() => files().length === 1, 'one left'); await wait(150); await hit(at); await wait(1500);
                  return [mid(act('commit')).join() === at.join(), under(at)];""", size)
                self.assertEqual(found, [True, 'Commit 0 files|true'])
                self.assertEqual((self.server.told(), out(self.server.worktree, 'log', '-1', '--format=%s', f'origin/{BRANCH}')), ([], 'Remember a failing book for ten minutes'))

    def test_a_commit_from_elsewhere_never_turns_a_press_into_a_push(self):
        self.serve(dirty=False, pushed=True)
        self.later(8, lambda: (write(self.server.worktree, 'n.txt', 'x'), git(self.server.worktree, 'add', '.'), git(self.server.worktree, 'commit', '-qm', 'Not to push')))
        found = self.see(AIM + """
          const merge = mid(await till(() => named('Merge develop'), 'the merge card'));
          const push = await till(() => named('Push to GitLab', '.tg-page'), 'the push card'); await hit(mid(push)); await wait(1500);
          return [mid(named('Merge develop')).join() === merge.join(), toasts()];""")
        self.assertEqual(found, [True, ''])
        self.assertNotEqual(self.on_gitlab(), out(self.server.worktree, 'rev-parse', 'HEAD'))

    # What's committed is what was ticked

    def test_a_rename_left_out_stays_out_when_git_sees_it_as_two_files(self):
        def renamed(server):
            write(server.worktree, 'old_name.txt', ''.join(f'line {n} of the old text\n' for n in range(60)))
            git(server.worktree, 'add', '.')
            git(server.worktree, 'commit', '-qm', 'Add')
            os.rename(os.path.join(server.worktree, 'old_name.txt'), os.path.join(server.worktree, 'new_name.txt'))
            git(server.worktree, 'add', '-A')
            write(server.worktree, 'other.txt', 'to commit\n')
        self.serve(first=renamed, dirty=False)
        self.later(9, lambda: write(self.server.worktree, 'new_name.txt', 'all different\n' * 30))
        found = self.see("""
          await click([...document.querySelectorAll('.tg-file')].find((row) => row.dataset.file === 'new_name.txt').querySelector('.tg-box'));
          await till(() => files().some((row) => row.includes('old_name')), 'two files'); const split = files().filter((row) => row.includes('name.txt'));
          await click(message()); await type('The rest'); await click(act('commit')); await toast('Committed'); return split;""")
        self.assertEqual(sorted(found), ['- new_name.txt', '- old_name.txt'])
        self.assertNotIn('old_name.txt', out(self.server.worktree, 'show', '--name-only', '--format=', 'HEAD'))

    # Saying what happened, and only that

    def test_a_failure_after_leaving_the_screen_is_said(self):
        self.serve(first=lambda server: server.hook('pre-commit', 'sleep 2; echo bad; exit 1'))
        found = self.see("""
          await click(message()); await type('Msg'); await click(act('commit-push')); location.hash = '#t/101/355/all';
          return [await till(() => toasts(), 'a toast')];""", refused=('/api/git/commit',))
        self.assertIn('stopped by a hook', found[0])

    def test_the_focus_stays_where_you_went_meanwhile(self):
        self.serve(first=lambda server: server.hook('pre-commit', 'sleep 3'))
        found = self.see("""
          await click(boxOf(1)); await click(message()); await type('Msg'); await click(act('commit')); await click($('#chat-input')); await type('please wri');
          await toast('Committed on this Mac'); await wait(300); await type('te the tests'); return [$('#chat-input').value, message().value];""")
        self.assertEqual(found, ['please write the tests', ''])

    def test_a_draft_that_comes_after_its_files_were_committed_is_dropped(self):
        def slow(server):
            with open(f'{server.claude_log}.slow', 'w', encoding='utf-8') as file:
                file.write('4')
        self.serve(first=slow)
        found = self.see("""
          await click(boxOf(1)); await click($('.tg-message .arm')); await click(message()); await type('My own words'); await hand({ key: 'Enter', command: true });
          await toast('Committed'); await wait(6000); return [message().value, text().value];""")
        self.assertEqual(found, ['', ''])

    def test_merging_takes_only_the_commits_that_were_shown(self):
        def unseen(server):
            server.colleague(1)
            theirs = os.path.join(server.place.name, 'theirs')
            write(theirs, 'docs/unseen.md', 'x')
            git(theirs, 'add', '.')
            git(theirs, 'commit', '-qm', 'Never shown')
            git(theirs, 'push', '-q', 'origin', 'work:develop')
        self.serve(first=unseen)
        found = self.see("""
          await click(cell('base')); await till(() => $('.tg-new'), 'the commits'); const shown = [...document.querySelectorAll('.tg-new')].length;
          await click(named('Merge develop into this branch')); await toast('Merged develop in'); await till(() => says('base').includes('1 new commit'), 'the rest'); return shown;""")
        self.assertEqual(found, 4)
        self.assertFalse(os.path.exists(os.path.join(self.server.worktree, 'docs/unseen.md')))

    # The screen stays where you are

    def test_the_diff_keeps_its_place_when_its_file_changes(self):
        self.serve()
        path = os.path.join(self.server.worktree, FIRST)
        self.later(9, lambda: open(path, 'a', encoding='utf-8').write('// more\n'))
        found = self.see("""
          const scroll = () => $('.tg-right .tg-scroll'); await till(() => $('.tg-line'), 'the lines');
          for (const bar of [...document.querySelectorAll('.tg-bar-line')]) bar.click(); await wait(300); scroll().scrollTop = 400; await wait(200);
          const before = [scroll().scrollTop, document.querySelectorAll('.tg-bar-line').length];
          await till(() => scroll().innerText.includes('// more'), 'the change'); await wait(500);
          return [before, [scroll().scrollTop, document.querySelectorAll('.tg-bar-line').length]];""")
        self.assertEqual(found[1], found[0])

    def test_the_keys_work_after_a_menu_did_something(self):
        self.serve()
        found = self.see("""
          await click(message()); await type('Later'); await click(cell('base')); await till(() => $('.tg-new'), 'the commits');
          await click(named('Merge develop into this branch')); await toast('Merged develop in'); await wait(300);
          await hand({ key: 'Enter', command: true }); await toast('Committed on this Mac'); return [files().length];""")
        self.assertEqual(found, [0])

    def test_a_slow_fetch_does_not_hold_up_a_commit(self):
        self.serve(first=lambda server: git(server.clone, 'config', 'remote.origin.uploadpack', 'sleep 5; git-upload-pack'))
        found = self.see("""
          await click(message()); await type('Meanwhile'); await click(cell('fetch')); await wait(800);
          const during = [says('fetch'), act('commit').disabled, act('commit-push').disabled]; await click(act('commit')); await toast('Committed on this Mac');
          return during;""")
        self.assertEqual(found, ['Fetching… | just now', False, True])

    def test_the_screen_follows_the_files_while_claude_keeps_using_tools(self):
        self.serve()
        self.later(8, lambda: write(self.server.worktree, 'n.txt', 'x'))
        found = self.see("""
          const real = window.fetch; window.fetch = async (...asked) => { const answer = await real(...asked); if (String(asked[0]?.url || asked[0]).includes('/api/git/facts')) await wait(900); return answer; };
          const before = tab(), start = performance.now(); let seen = null;
          while (performance.now() - start < 15000 && !seen) { WB.emit('chat-tool-done'); await wait(200); if (tab() !== before) seen = tab(); }
          return [seen];""")
        self.assertEqual(found, ['Git | 3 uncommitted | 1 to push · 3 behind'])

    # With the part off

    def test_with_git_off_nothing_offers_to_open_it(self):
        self.serve(dirty=False, config={'modulesOff': ['tickets-git']})
        found = self.see("""
          await till(() => $('.cr-end'), 'the level'); return [[...document.querySelectorAll('button')].some((each) => each.innerText.trim() === 'Open Git'),
            WB.tickets.canOpenNext({ next: { lines: [{ opens: 'git' }] } }), WB.tickets.canOpenNext({ next: { lines: [{ opens: 'pipelines' }] } })];""",
                         address='#t/101/355/uncommitted', ready='')
        self.assertEqual(found, [False, False, True])


if __name__ == '__main__':
    unittest.main()
