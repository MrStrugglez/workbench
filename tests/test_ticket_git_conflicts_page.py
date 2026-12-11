"""Job 9 of docs/ticket-revamp/usability.md in a real WebKit page (tests/git_page.py), with real conflicts in a copy of a repo: bring the latest
develop in when it conflicts, resolve it here or in VS Code, undo that, commit or abort the merge. And getting work back from the page:
discard with its Undo, stash and restore, undo a commit and its undo, clean up after a merge and bring the branch back."""

import os
import shutil
import subprocess
import threading
import time
import unittest

from tests.git_page import BRANCH, FIRST, SECOND, TOUCHED, GitServer, merged_348, out
from tests.test_page import build_page_check
from tests.test_ticket_git_page import GIT, SCREEN
from tests.test_ticket_page import SIZES, probe
from tests.test_ticket_start_page import HANDS
from tests.ticket_page import git, look, source, write

MERGE = """
const merging = async () => { await click(cell('base')); await till(() => $('.tg-menu .tg-warn'), 'the warning');
  await click(named('Merge and resolve', '.tg-menu')); await toast('Merging develop: resolve the conflicts'); return till(() => $('.tg-file.is-conflict'), 'the conflict'); };
const row = () => $('.tg-file.is-conflict').innerText.replace(/\\s*\\n\\s*/g, ' | '), count = () => $('.tg-done-count').innerText, banner = () => $('.tg-banner').innerText.replace(/\\s*\\n\\s*/g, ' | ');
const settle = () => wait(800);
"""


def long_conflict(server):
    """A 5,000-line file that conflicts only on its last line, with the merge stopped at it."""
    theirs, lines = os.path.join(server.place.name, 'theirs'), [f'line {number}' for number in range(1, 5001)]
    git(theirs, 'fetch', '-q')
    git(theirs, 'checkout', '-q', '-B', 'work', 'origin/develop')
    write(theirs, 'docs/long.txt', '\n'.join(lines) + '\n')
    git(theirs, 'add', '.')
    git(theirs, 'commit', '-qm', 'A long file')
    git(theirs, 'push', '-q', 'origin', 'work:develop')
    git(server.clone, 'fetch', '-q', 'origin')
    git(server.worktree, 'merge', '-q', '--no-edit', 'origin/develop')
    write(server.worktree, 'docs/long.txt', '\n'.join(lines[:-1] + ['line 5000, mine']) + '\n')
    git(server.worktree, 'add', 'docs/long.txt')
    git(server.worktree, 'commit', '-qm', 'Mine at the end')
    write(theirs, 'docs/long.txt', '\n'.join(lines[:-1] + ['line 5000, theirs']) + '\n')
    git(theirs, 'commit', '-qam', 'Theirs at the end')
    git(theirs, 'push', '-q', 'origin', 'work:develop')
    git(server.clone, 'fetch', '-q', 'origin')
    subprocess.run(['git', '-C', server.worktree, 'merge', '-q', 'origin/develop'], capture_output=True)


def read(folder, path):
    with open(os.path.join(folder, path), encoding='utf-8') as file:
        return file.read()


@unittest.skipUnless(shutil.which('xcrun'), 'needs Xcode command line tools to build tools/page-check.swift')
class TicketGitConflictsPageTest(unittest.TestCase):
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

    def see(self, body, size=SIZES[0], address=SCREEN, ready="await till(() => $('.tg-bar'), 'the bar');", refused=()):
        report = look(self.server, address, probe(HANDS + GIT + MERGE + ready + body), size, seconds='1', frames=True)
        self.assertEqual(report['errors'], [], report)
        ignored = ('/api/ticket/activity', *refused)
        self.assertEqual([r for r in report['requests'] if r['status'] not in (200, 304) and not any(each in r['url'] for each in ignored)], [], report)
        self.assertNotIsInstance(report['probe'], (str, type(None)), report)
        return report['probe']

    def merging(self):
        return os.path.exists(out(self.server.worktree, 'rev-parse', '--path-format=absolute', '--git-path', 'MERGE_HEAD'))

    def parents(self):
        return out(self.server.worktree, 'log', '-1', '--format=%P').split()

    # Job 9: bring the latest develop in, when it conflicts

    def test_merge_resolve_here_undo_and_commit(self):
        for size in SIZES:
            with self.subTest(size=size):
                self.serve(conflict=True)
                head = out(self.server.worktree, 'rev-parse', 'HEAD')
                theirs = out(self.server.worktree, 'show', f'origin/develop:{TOUCHED}')
                found = self.see("""
                  await merging(); const before = [tab(), banner(), row(), count(), act('commit').innerText.trim(), act('commit').disabled];
                  await click(named('Use one version')); await click(item("develop's")); await toast("develop's version is used");
                  await till(() => $('.tg-resolved'), 'resolved'); const used = [row(), count(), act('commit').disabled];
                  await settle(); await click(named('Undo')); await toast('The conflict is back'); await till(() => !$('.tg-resolved'), 'the conflict again');
                  const back = row(); await settle();
                  await click(named('Use one version')); await click(item("This branch's")); await toast("This branch's version is used");
                  await till(() => !act('commit').disabled, 'the commit'); await settle();
                  await click(message()); await hand({ key: 'Enter', command: true }); await toast('Merged develop in. Not pushed yet.');
                  await till(() => !$('.tg-file.is-conflict'), 'the changes'); return [before, used, back, says('base'), files().length];""", size)
                self.assertEqual(found, [
                    ['Git | Conflicts | 1 file', '1 file conflicts with develop. Resolve it, then commit the merge. | Abort merge',
                     'network_file_0.dart | lib/core/network | 1 conflict', '0 of 1 resolved', 'Commit merge: 1 still to resolve', True],
                    ['network_file_0.dart | lib/core/network | Resolved', '1 of 1 resolved', False],
                    'network_file_0.dart | lib/core/network | 1 conflict', 'develop | Nothing new', 2])
                self.assertEqual(self.parents(), [head, out(self.server.worktree, 'rev-parse', 'origin/develop')])
                self.assertEqual(out(self.server.worktree, 'log', '-1', '--format=%s'), f"Merge remote-tracking branch 'origin/develop' into {BRANCH}")
                self.assertNotEqual(read(self.server.worktree, TOUCHED), theirs)
                self.assertEqual(read(self.server.worktree, TOUCHED), out(self.server.worktree, 'show', f'{head}:{TOUCHED}') + '\n')
                # Your uncommitted files weren't part of it, and are as they were.
                self.assertEqual(sorted(line.strip() for line in out(self.server.worktree, 'status', '--porcelain').split('\n')), [f'?? {SECOND}', f'M {FIRST}'])

    def test_resolved_in_vs_code(self):
        self.serve(conflict=True, dirty=False)
        resolution = source('NetworkFile0', changed=True).replace('line 5 of', 'line 5, from both, of')

        def resolve_when_opened():
            # The page opens VS Code; "VS Code" saves the file without its markers.
            for _ in range(600):
                if self.server.opened():
                    write(self.server.worktree, TOUCHED, resolution)
                    return
                time.sleep(0.1)
        helper = threading.Thread(target=resolve_when_opened, daemon=True)
        helper.start()
        found = self.see("""
          await merging(); await click(named('Resolve in VS Code')); await till(() => $('.tg-resolved'), 'resolved in VS Code');
          const after = [row(), banner(), Boolean(await till(() => $('.tg').innerText.includes('line 5, from both, of'), 'its diff'))]; await settle();
          await click(act('commit')); await toast('Merged develop in. Not pushed yet.'); return after;""")
        helper.join(1)
        self.assertEqual(found, ['network_file_0.dart | lib/core/network | Resolved', 'All conflicts are resolved. Look them over, then commit the merge. | Abort merge', True])
        self.assertEqual(self.server.opened(), [f'-b com.microsoft.VSCode {self.server.worktree} {self.server.worktree}/{TOUCHED}'])
        self.assertEqual((len(self.parents()), read(self.server.worktree, TOUCHED)), (2, resolution))

    def test_abort_asks_first(self):
        self.serve(conflict=True)
        head = out(self.server.worktree, 'rev-parse', 'HEAD')
        first = read(self.server.worktree, FIRST)
        found = self.see("""
          await merging(); await click(act('abort')); const dialog = await till(() => $('.backdrop'), 'the question');
          const asked = document.activeElement.innerText.trim(); await hand({ key: 'Enter' }); await till(() => !$('.backdrop'), 'kept merging');
          const kept = Boolean($('.tg-file.is-conflict')); await click(act('abort')); await till(() => $('.backdrop'), 'the question again');
          await click(named('Abort merge', '.backdrop')); await toast('The merge is aborted'); await till(() => !$('.tg-file.is-conflict'), 'the changes');
          return [asked, kept, says('base').split(' | ')[0], files().length];""")
        self.assertEqual(found, ['Keep merging', True, 'Merge develop', 2])
        self.assertEqual((out(self.server.worktree, 'rev-parse', 'HEAD'), self.merging(), read(self.server.worktree, FIRST)), (head, False, first))

    def test_the_hand_over_merges_then_hands_the_conflicts(self):
        self.serve(conflict=True)
        found = self.see("""
          await click(cell('base')); await till(() => $('.tg-menu .tg-warn'), 'the warning'); await click($('.tg-menu .arm'));
          await till(() => /Done/.test($('#chat-log .turn-end')?.textContent), 'the answer'); return [Boolean(await till(() => $('.tg-file.is-conflict'), 'the conflicts'))];""")
        self.assertEqual(found, [True])
        self.assertEqual(len(self.server.told()), 1)
        self.assertTrue(self.server.told()[0].startswith('Resolve the conflicts of merging develop'), self.server.told())
        self.assertTrue(self.merging())

    # Getting work back

    def test_discard_one_file_then_undo(self):
        self.serve()
        edited = read(self.server.worktree, FIRST)
        found = self.see("""
          await click($('.tg-file.on .tg-row-discard')); await till(() => $('.backdrop'), 'the question'); const asked = document.activeElement.innerText.trim();
          await click(named('Discard changes', '.backdrop')); await toast('Discarded network_file_1.dart'); await till(() => files().length === 1, 'one file left');
          await click($('.toast-undo')); await toast('Restored network_file_1.dart'); await till(() => files().length === 2, 'both again'); return [asked];""")
        self.assertEqual(found, ['Cancel'])
        self.assertEqual(read(self.server.worktree, FIRST), edited)

    def test_stash_all_and_restore(self):
        self.serve()
        edited = read(self.server.worktree, FIRST), read(self.server.worktree, SECOND)
        found = self.see("""
          await click(cell('more')); await click(item('Stash all changes')); await toast('2 files stashed'); const stash = await till(() => $('.tg-stash'), 'the stash');
          const shown = [files().length, stash.innerText.startsWith('2 files stashed')]; await settle();
          await click(named('Restore', '.tg-stash')); await toast('from the stash'); await till(() => files().length === 2 && !$('.tg-stash'), 'the files back');
          return shown;""")
        self.assertEqual(found, [0, True])
        self.assertEqual((read(self.server.worktree, FIRST), read(self.server.worktree, SECOND)), edited)

    def test_undo_a_commit_then_bring_it_back(self):
        self.serve(dirty=False)
        commit = out(self.server.worktree, 'rev-parse', 'HEAD')
        found = self.see("""
          await click(named('Undo commit')); await toast('Commit undone'); await till(() => files().length, 'its files');
          const undone = [files(), message().value]; await click($('.toast-undo')); await toast('The commit is back'); await till(() => !files().length, 'committed again');
          return [undone, says('push')];""")
        self.assertEqual(found, [[['x data_file_1.dart'], 'Remember a failing book for ten minutes'], 'Push to GitLab | 1 commit'])
        self.assertEqual(out(self.server.worktree, 'rev-parse', 'HEAD'), commit)

    def test_clean_up_after_the_merge_then_bring_the_branch_back(self):
        self.serve(merged_348)
        folder = os.path.join(os.path.dirname(self.server.worktree), 'app-348')
        tip = out(folder, 'rev-parse', 'HEAD')
        found = self.see("""
          await click(await till(() => act('clean-up'), 'the card')); await till(() => $('.backdrop'), 'the question');
          const asked = [document.activeElement.innerText.trim(), $('.backdrop [data-delete-branch]')?.checked];
          await click(named('Clean up', '.backdrop')); await toast('Cleaned up. The local branch is gone'); await settle();
          await click(await till(() => named('Bring it back', '.tg'), 'bring it back')); await toast('The local branch is back'); return asked;""",
                         address='#t/101/348/git', ready="await till(() => $('.tg-page'), 'the page');")
        self.assertEqual(found, ['Keep it', True])
        self.assertFalse(os.path.exists(folder))
        self.assertEqual(out(self.server.clone, 'rev-parse', 'refs/heads/348-hide-unassigned-books'), tip)


    # The second review of the page

    def test_the_conflict_at_the_end_of_a_long_file_is_shown(self):
        self.serve(long_conflict)
        found = self.see("""
          await click(await till(() => [...document.querySelectorAll('.tg-file.is-conflict')].find((row) => row.innerText.includes('long.txt')), 'the file'));
          const block = await till(() => $('.tg-conflict-block'), 'the conflict');
          return [block.innerText.includes('line 5000, mine'), block.innerText.includes('line 5000, theirs'), document.querySelectorAll('.tg-cline').length < 100];""")
        self.assertEqual(found, [True, True, True])

    def test_restore_after_abort_offers_what_you_resolved_only(self):
        self.serve(conflict=True)
        found = self.see("""
          await merging(); await click(named('Use one version')); await click(item("develop's")); await toast("develop's version is used"); await settle();
          await click(act('abort')); await till(() => $('.backdrop'), 'the question'); await click(named('Abort merge', '.backdrop')); await toast('The merge is aborted');
          await till(() => cell('more'), 'the changes'); await settle(); await click(cell('more'));
          const offered = (await till(() => $('.tg-kept'), 'the restore list')).innerText; await click(item('network_file_0.dart')); await toast('Restored network_file_0.dart');
          await till(() => files().length === 3, 'the file'); return [offered.includes('develop-'), files()];""")
        self.assertEqual(found, [False, ['x network_file_0.dart', 'x network_file_1.dart', 'x a_rather_long_name_for_a_repository_impl.dart']])

    def test_restoring_the_first_discard_brings_back_only_its_file(self):
        self.serve()
        found = self.see("""
          const discard = async (name) => { await click([...document.querySelectorAll('.tg-file')].find((row) => row.innerText.includes(name)).querySelector('.tg-row-discard'));
            await till(() => $('.backdrop'), 'the question'); await click(named('Discard changes', '.backdrop')); await toast('Discarded ' + name); };
          await discard('network_file_1.dart'); await settle(); await discard('a_rather_long'); await till(() => !files().length, 'no files');
          await settle(); await click(cell('more')); await click(await till(() => item('network_file_1.dart'), 'its copy')); await toast('Restored network_file_1.dart'); await till(() => files().length, 'one back'); await settle();
          return files();""")
        self.assertEqual(found, ['x network_file_1.dart'])
        self.assertFalse(os.path.exists(os.path.join(self.server.worktree, SECOND)))

    def test_a_file_that_changes_while_discard_asks_is_not_discarded(self):
        self.serve()

        def edit_when_told():
            for _ in range(600):
                if self.server.opened():
                    with open(os.path.join(self.server.worktree, FIRST), 'a', encoding='utf-8') as file:
                        file.write(''.join(f'// later {number}\n' for number in range(30)))
                    return
                time.sleep(0.1)
        helper = threading.Thread(target=edit_when_told, daemon=True)
        helper.start()
        found = self.see("""
          const ticket = { projectId: 101, iid: 355 }, G = WB.tickets.git, before = G.facts(ticket).state.peek().data.seen;
          await click($('.tg-file.on .tg-row-discard')); await till(() => $('.backdrop'), 'the question');
          G.openIn(ticket, 'vscode', 'lib/core/network/network_file_1.dart'); await till(() => G.facts(ticket).state.peek().data.seen !== before, 'the edit seen');
          await click(named('Discard changes', '.backdrop')); await till(() => $('.backdrop').innerText.includes('Look again'), 'the refusal');
          return [Boolean($('.backdrop'))];""", refused=('/api/git/discard',))
        helper.join(1)
        self.assertEqual(found, [True])
        self.assertIn('// later 29', read(self.server.worktree, FIRST))

    def test_undo_of_undo_commit_empties_the_box_again(self):
        self.serve(dirty=False)
        found = self.see("""
          await click(named('Undo commit')); await toast('Commit undone'); await till(() => message().value, 'the message back');
          await click($('.toast-undo')); await toast('The commit is back'); await till(() => !files().length, 'committed again');
          const { message: words, text: more } = WB.tickets.git.writing(WB.ticketKey({ projectId: 101, iid: 355 }));
          return [words.peek(), more.peek()];""")
        self.assertEqual(found, ['', ''])

    def test_the_merge_message_can_be_emptied_and_goes_with_an_abort(self):
        self.serve(conflict=True)
        found = self.see("""
          await merging(); const box = $('.tg-message input'); const git = box.value; await click(box);
          box.select(); await type('x'); await hand({ key: 'Backspace' }); const emptied = box.value;
          await type('Merge develop, keeping the retry'); await settle();
          await click(act('abort')); await till(() => $('.backdrop'), 'the question'); await click(named('Abort merge', '.backdrop')); await toast('The merge is aborted');
          await settle(); await merging(); return [emptied, $('.tg-message input').value === git];""")
        self.assertEqual(found, ['', True])


if __name__ == '__main__':
    unittest.main()
