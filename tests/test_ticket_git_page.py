"""The Git screen in a real WebKit page (tests/git_page.py), with the real mouse button and keys: jobs 8, 19 and 20 of docs/ticket-revamp/usability.md,
and that words and ticks outlive a failure, a reload, another window and another ticket."""

import json
import os
import shutil
import unittest

from tests.git_page import BRANCH, FIRST, SECOND, GitServer, out, pulls
from tests.test_page import build_page_check
from tests.test_ticket_page import SIZES, probe
from tests.test_ticket_start_page import HANDS
from tests.ticket_page import look, write

SCREEN = '#t/101/355/git'
GIT = """
const till = async (test, what) => { for (let n = 0; n < 250; n += 1) { const found = test(); if (found) return found; await wait(100); } throw new Error('never: ' + what + ' | ' + $('.tg')?.innerText.slice(0, 900)); };
const cell = (id) => $(`.tg [data-cell=${id}]`), says = (id) => cell(id).innerText.replace(/\\s*\\n\\s*/g, ' | ');
const tab = () => $('[data-panel=git] .tf-tab').innerText.replace(/\\s*\\n\\s*/g, ' | '), message = () => $('.tg-message input'), text = () => $('.tg-commit textarea');
const files = () => [...document.querySelectorAll('.tg-file')].map((row) => `${row.querySelector('.tg-box').checked ? 'x' : '-'} ${row.dataset.file.split('/').pop()}`);
const boxOf = (n) => document.querySelectorAll('.tg-file .tg-box')[n], act = (id) => $(`[data-act=${id}]`), item = (words) => [...document.querySelectorAll('.tg-item')].find((each) => each.innerText.includes(words));
const toasts = () => [...document.querySelectorAll('.toast')].map((each) => each.innerText).join(' / '), toast = (words) => till(() => toasts().includes(words), words);
const named = (words, inside = '.tg') => [...document.querySelectorAll(`${inside} button`)].find((each) => each.innerText.trim() === words);
"""


@unittest.skipUnless(shutil.which('xcrun'), 'needs Xcode command line tools to build tools/page-check.swift')
class TicketGitPageTest(unittest.TestCase):
    maxDiff = None

    @classmethod
    def setUpClass(cls):
        build_page_check()

    def serve(self, first=None, **how):
        self.server = GitServer(**how)
        if first:
            first(self.server)
        self.server.__enter__()
        self.addCleanup(self.server.__exit__)
        return self.server

    def see(self, body, size=SIZES[0], address=SCREEN, refused=(), ready="await till(() => $('.tg-bar'), 'the bar');"):
        report = look(self.server, address, probe(HANDS + GIT + ready + body), size, seconds='1', frames=True)
        self.assertEqual(report['errors'], [], report)
        ignored = ('/api/ticket/activity', *refused)
        self.assertEqual([r for r in report['requests'] if r['status'] not in (200, 304) and not any(each in r['url'] for each in ignored)], [], report)
        self.assertNotIsInstance(report['probe'], (str, type(None)), report)
        return report['probe']

    def log(self, count=1, folder=None, ref='HEAD'):
        return out(folder or self.server.worktree, 'log', f'-{count}', '--format=%s', ref).split('\n')

    def on_gitlab(self):
        return out(self.server.origin, 'rev-parse', BRANCH)

    # Job 8: commit and push

    def test_commit_and_push(self):
        for size in SIZES:
            with self.subTest(size=size):
                self.serve()
                found = self.see("""
                  const before = [tab(), says('push'), act('commit').disabled, act('commit-push').innerText.trim()];
                  await click(message()); await type('Remember the chapter');
                  await click(act('commit-push')); await toast('Pushed 2 commits to GitLab');
                  await till(() => tab().includes('All pushed'), 'the tab');
                  return { before, after: [tab(), says('push'), message()?.value ?? '', $('.tg-page h1').textContent] };""", size)
                self.assertEqual(found['before'], ['Git | 2 uncommitted | 1 to push · 3 behind', 'Push to GitLab | 1 commit', True, 'Commit, push 2 commits'])
                self.assertEqual(found['after'], ['Git | All pushed | 3 behind', 'Push to GitLab | All pushed', '', 'Everything is committed and pushed'])
                self.assertEqual((self.log(), self.on_gitlab(), out(self.server.worktree, 'status', '--porcelain')), (['Remember the chapter'], out(self.server.worktree, 'rev-parse', 'HEAD'), ''))

    def test_commit_by_key_then_push_from_the_bar(self):
        self.serve()
        found = self.see("""
          await click(message()); await type('By key'); await hand({ key: 'Enter', command: true });
          await toast('Committed on this Mac'); const committed = says('push');
          await click(cell('push')); const tooSoon = says('push'); await new Promise((done) => setTimeout(done, 800));
          await click(cell('push')); await toast('Pushed 2 commits'); await till(() => says('push').includes('All pushed'), 'pushed');
          return [committed, tooSoon];""")
        self.assertEqual(found, ['Push to GitLab | 2 commits'] * 2)
        self.assertEqual(self.log(folder=self.server.origin, ref=BRANCH), ['By key'])

    def test_claude_commits_and_pushes_until_his_turn_ends(self):
        self.serve()
        with open(f'{self.server.claude_log}.slow', 'w', encoding='utf-8') as file:
            file.write('4')
        found = self.see("""
          const banner = () => $('.tg-banner.is-busy')?.innerText ?? null;
          await click(message()); await type('mine');
          await click($('.tg-hand .arm')); await till(banner, 'the banner'); const during = [banner(), act('commit').disabled, $('.tg-hand .arm').disabled];
          await till(() => !banner(), 'the end');
          return [...during, message().value, act('commit').disabled];""")
        self.assertEqual(found, ['Claude is committing and pushing. Follow it in the chat.', True, True, 'mine', False])
        self.assertEqual(self.server.told(), ['Commit the uncommitted work in sensible commits, then push.'])

    # Job 19: one of two files

    def test_commit_one_of_two_files(self):
        for size in SIZES:
            with self.subTest(size=size):
                self.serve()
                found = self.see("""
                  const before = files(); await click(boxOf(1)); const one = [files(), $('.tg-list-head').innerText.trim(), act('commit').innerText.trim()];
                  await click(message()); await type('Only the first'); await click(act('commit')); await toast('Committed on this Mac');
                  await till(() => files().length === 1, 'one file left');
                  return { before, one, after: files(), focused: document.activeElement === message() };""", size)
                first, second = os.path.basename(FIRST), os.path.basename(SECOND)
                self.assertEqual(found, {'before': [f'x {first}', f'x {second}'], 'one': [[f'x {first}', f'- {second}'], '1 of 2 files to commit', 'Commit 1 file'],
                                         'after': [f'- {second}'], 'focused': True})
                self.assertEqual(out(self.server.worktree, 'show', '--name-only', '--format=%s', 'HEAD').split(), ['Only', 'the', 'first', FIRST])
                self.assertEqual(out(self.server.worktree, 'status', '--porcelain', '-uall'), f'?? {SECOND}')

    # Job 20: lend the branch to the clone, and take it back

    def test_lend_the_branch_and_take_it_back(self):
        for size in SIZES:
            with self.subTest(size=size):
                self.serve(dirty=False)
                found = self.see("""
                  await click(cell('folder')); await click(item('Lend the branch')); await toast('Your clone is on this branch now');
                  const lent = [says('folder'), $('[data-banner=lent] b').textContent]; await till(() => WB.state.workspace.place === 'clone', 'the rest of the page');
                  await click(named('Hand it back')); await toast('Back in its worktree. The clone is on develop.');
                  await till(() => WB.state.workspace.place === 'worktree', 'the rest of the page again');
                  return { lent, back: [says('folder'), $('[data-banner=lent]')] };""", size)
                self.assertEqual(found, {'lent': ['Your clone | Branch lent here', 'This branch is in your clone.'], 'back': ['app-355 | Worktree', None]})
                self.assertEqual((out(self.server.clone, 'branch', '--show-current'), out(self.server.worktree, 'branch', '--show-current')), ('develop', BRANCH))

    # Words and ticks stay

    def test_a_hook_that_says_no_keeps_the_words_and_ticks_also_over_a_reload(self):
        self.serve()
        self.server.hook('pre-commit', 'echo "network_file_1.dart: too long"; exit 1')
        found = self.see("""
          await click(boxOf(1)); await click(message()); await type(' Spaces at the ends '); await click(text()); await type('Why');
          await click(act('commit')); const problem = await till(() => $('.tg-problem')?.innerText, 'the problem'); const here = [files().map((row) => row[0]), message().value, text().value];
          const again = document.createElement('iframe'); again.src = `/${location.hash}`; again.style.cssText = 'position:fixed;inset:0;width:100%;height:100%;z-index:999'; document.body.append(again);
          const there = await till(() => again.contentDocument?.querySelector('.tg-message input') && again.contentDocument, 'the page loaded anew');
          const anew = [[...there.querySelectorAll('.tg-file .tg-box')].map((box) => (box.checked ? 'x' : '-')), there.querySelector('.tg-message input').value, there.querySelector('.tg-commit textarea').value];
          const set = (words) => { const input = there.querySelector('.tg-message input'); input.value = words; input.dispatchEvent(new again.contentWindow.Event('input', { bubbles: true })); };
          set('Typed in the other window'); await till(() => message().value === 'Typed in the other window', 'the words from the other window');
          return { problem, here, anew };""", refused=('/api/git/commit',))
        self.assertIn('The commit was stopped by a hook', found['problem'])
        self.assertIn('network_file_1.dart: too long', found['problem'])
        self.assertEqual(found['here'], [['x', '-'], ' Spaces at the ends ', 'Why'])
        self.assertEqual(found['anew'], found['here'])

    def test_only_the_push_fails(self):
        self.serve()
        self.server.hook('pre-push', 'echo no; exit 1')
        found = self.see("""
          await click(message()); await type('Kept here'); await hand({ key: 'Enter', command: true, shift: true });
          return [(await till(() => $('[data-problem=push]')?.innerText, 'the problem')).split('\\n')[0], says('push'), files().length];""")
        self.assertIn('Committed on this Mac, but not pushed.', found[0])
        self.assertEqual((found[1:], self.log()), (['Push to GitLab | 2 commits', 0], ['Kept here']))

    def test_what_ends_after_you_left_the_ticket_stays_with_it(self):
        self.serve()
        self.server.hook('pre-commit', 'sleep 3')
        found = self.see("""
          await click(message()); await type('Slow'); await click(act('commit')); location.hash = '#t/101/14';
          await till(() => WB.state.selectedKey === '101-14', '14'); await toast('#355: Committed on this Mac');
          const there = [WB.state.selectedKey, WB.tickets.keptWords('101-14', 'git message', '').value];
          location.hash = '#t/101/355/git'; await till(() => $('.tg-bar') && says('push').includes('2 commits'), 'back');
          return [...there, message()?.value ?? ''];""")
        self.assertEqual((found, self.log()), (['101-14', '', ''], ['Slow']))

    def test_what_is_typed_while_it_commits_stays(self):
        self.serve()
        self.server.hook('pre-commit', 'sleep 2')
        found = self.see("""
          await click(boxOf(1)); await click(message()); await type('First'); await hand({ key: 'Enter', command: true }); await type(' and the next');
          await toast('Committed on this Mac'); return [message().value];""")
        self.assertEqual((found, self.log()), (['First and the next'], ['First']))

    def test_a_draft_can_be_taken_back(self):
        self.serve()
        with open(f'{self.server.claude_log}.answers', 'w', encoding='utf-8') as file:
            json.dump([['Write a git commit message', 'Sort the books\n\nBy volume.']], file)
        found = self.see("""
          await click(message()); await type('my words'); await click($('.tg-message .arm')); await till(() => message().value === 'Sort the books', 'the draft');
          const drafted = [message().value, text().value]; await click($('.toast-undo')); return [drafted, message().value, text().value];""")
        self.assertEqual(found, [['Sort the books', 'By volume.'], 'my words', ''])

    # The keys and the menus

    def test_keys_reach_only_what_is_on_top(self):
        self.serve()
        found = self.see("""
          const on = () => $('.tg-file.on').dataset.file.split('/').pop(), seen = [];
          $('.tf-screen').focus(); await hand({ key: 'ArrowDown' }); await wait(); seen.push(on()); await hand({ key: ' ' }); await wait(); seen.push(files().map((row) => row[0]).join(''));
          await click(message()); await type('Not yet'); await click(cell('base')); await hand({ key: 'Enter', command: true }); await wait(800); seen.push(files().length);
          await hand({ key: 'Escape' }); await wait(); seen.push([$('.tg-menu'), document.activeElement === cell('base'), screen()]);
          await hand({ key: 'Escape' }); await wait(400); seen.push(screen());
          return seen;""")
        self.assertEqual(found, [os.path.basename(SECOND), 'x-', 2, [None, True, 'git'], None])
        self.assertEqual(self.log(), ['Remember a failing book for ten minutes'])

    def test_merge_the_base_and_see_it_in_the_history(self):
        self.serve()
        found = self.see("""
          await click(cell('base')); await till(() => document.querySelectorAll('.tg-new').length === 3, 'what is new'); await click(named('Merge develop into this branch'));
          await toast('Merged develop in. Not pushed yet.'); const after = [says('base'), says('push'), files().length];
          await click([...document.querySelectorAll('.tg-tabs button')][1]); await till(() => $('.tg-commit-row'), 'the history');
          const merge = $('.tg-commit-row'); await click(merge); const view = await till(() => $('.tg-commit-head h1')?.textContent, 'the commit');
          return [after, view, $('.tg-right .tg-note').textContent];""")
        self.assertEqual(found, [['develop | Nothing new', 'Push to GitLab | 2 commits', 2], f"Merge remote-tracking branch 'origin/develop' into {BRANCH}",
                                 'A merge without conflicts, so it changed nothing itself.'])

    def test_pull(self):
        self.serve(pulls)
        found = self.see("""
          const before = [says('fetch'), says('push')]; await click(cell('fetch')); await toast('Pulled 2 commits. Yours now sits on top of them.');
          return [before, says('fetch').split(' | ')[0], says('push'), files().length];""")
        self.assertEqual(found, [['Pull | 2 to get', 'Push to GitLab | Pull first'], 'Fetch', 'Push to GitLab | 1 commit', 2])

    def test_a_conflicting_merge_is_handed_over(self):
        self.serve(conflict=True)
        found = self.see("""
          await click(cell('base')); const words = (await till(() => $('.tg-menu .tg-warn'), 'the warning')).textContent; await click($('.tg-menu .arm'));
          await till(() => /Done/.test($('#chat-log .turn-end')?.textContent), 'the answer'); return [words];""")
        self.assertEqual(found, ['1 file will conflict'])
        self.assertEqual(len(self.server.told()), 1)
        # Workbench merges first; Claude gets only the conflicts (tests/test_ticket_git_conflicts_page.py has the rest).
        self.assertTrue(self.server.told()[0].startswith('Resolve the conflicts of merging develop'))

    def test_remove_the_worktree_and_open_it_again(self):
        self.serve(dirty=False)
        for folder, words in ((self.server.clone, 'KEY=clone\n'), (self.server.worktree, 'KEY=edited\n')):
            write(folder, 'config/dev.env', words)
        with open(os.path.join(self.server.clone, '.git', 'info', 'exclude'), 'a', encoding='utf-8') as file:
            file.write('config/*.env\n')
        found = self.see("""
          await click(cell('folder')); await click(item('Remove worktree')); const dialog = await till(() => $('.backdrop'), 'the question');
          const asked = [dialog.innerText.includes("config/dev.env differs from your clone's. A copy is kept."), document.activeElement.innerText];
          await click(named('Remove worktree', '.backdrop')); await toast('Worktree removed. The branch stays.'); const gone = says('folder');
          await click(named('Open a worktree')); await till(() => says('folder').includes('app-355'), 'the worktree'); await click(await till(() => cell('more'), 'the restore list'));
          await click(item('dev.env')); await toast('Restored dev.env'); return [asked, gone, says('folder')];""")
        self.assertEqual(found, [[True, 'Keep it'], 'No folder | Not checked out', 'app-355 | Worktree'])
        with open(os.path.join(self.server.worktree, 'config/dev.env'), encoding='utf-8') as file:
            self.assertEqual(file.read(), 'KEY=edited\n')

    def test_the_folder_opens_elsewhere_and_its_setup_runs_again(self):
        self.serve(setup='echo no such package; false')
        found = self.see("""
          await click(named('Open in VS Code')); await click(cell('folder')); for (const app of ['Finder', 'Terminal']) await click(named(app));
          await click(named('Run it')); await till(() => says('folder').includes('Setup failed'), 'the failure'); await click(named('Log'));
          return [(await till(() => $('.tg-log')?.textContent, 'the log')).includes('no such package')];""")
        self.assertEqual(found, [True])
        self.assertEqual(self.server.opened(), [f'-b com.microsoft.VSCode {self.server.worktree} {self.server.worktree}/{FIRST}', self.server.worktree, f'-b com.apple.Terminal {self.server.worktree}'])

    def test_the_rest_works_without_the_part(self):
        self.serve(config={'modulesOff': ['tickets-git']})
        found = self.see("""
          return [$('[data-panel=git]'), screen(), WB.tickets.git, Boolean(await till(() => $('.cr-paper [data-new]'), 'the diff'))];""", address='#t/101/355/all', ready='')
        self.assertEqual(found[0::3], [None, True])


if __name__ == '__main__':
    unittest.main()
