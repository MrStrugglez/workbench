# Spec: Git

Git alone, like GitHub Desktop. `tickets/parts/git`. Phase 5: choosing files, commit, draft, push, fetch, pull, merging without conflicts, history,
worktree, lending, and kept copies (rule 10), which the rest needs. Phase 6: conflicts, abort, undo commit, discard, stash, clean up.

⚠ = can lose work. Each has a test in "Getting work back", and isn't done until that test passes.

## Looks like

| State | Mockup | Picture |
|---|---|---|
| Changes to commit | `panel-git.html#wip` | [picture](../screens/git-wip.jpg) |
| History, one commit open | `#history` | [picture](../screens/git-history.jpg) |
| All committed and pushed | `#clean` | [picture](../screens/git-clean.jpg) |
| Merging, with conflicts | `#conflicts` | [picture](../screens/git-conflicts.jpg) |
| Merging, all resolved | `#resolved` | [picture](../screens/git-resolved.jpg) |
| The base has new commits | `#update` | [picture](../screens/git-update.jpg) |
| The same, and they will conflict | `#will-conflict` | [picture](../screens/git-will-conflict.jpg) |
| GitLab has commits you don't | `#pull` | [picture](../screens/git-pull.jpg) |
| The branch is lent to the clone | `#lent` | [picture](../screens/git-lent.jpg) |
| Merged | `#merged` | [picture](../screens/git-merged.jpg) |
| Folder menu | `#worktree` | [picture](../screens/git-worktree.jpg) |
| Folder menu, setup failed | `#setup-failed` | [picture](../screens/git-setup-failed.jpg) |
| Branch menu | `#branch` | [picture](../screens/git-branch.jpg) |
| Asking before a discard | `#discard` | [picture](../screens/git-discard.jpg) |
| No branch | `#none` | [picture](../screens/git-none.jpg) |

A bar of five cells (folder, branch, base, fetch or pull, push), a banner when something is going on, then a list on the left (Changes or History) and what's chosen on the right.

## Shows

"develop" below is always the ticket's base, by the rule in `review.md`.

| Fact | From |
|---|---|
| Folder, and whether it's the worktree or the clone | `git worktree list --porcelain`: where the branch is checked out |
| Lent, and what the clone returns to | Workbench's `lent.json` |
| Setup: running, done, failed, interrupted, with its log | `workbench-setup.json` and `.log` in the worktree's git folder |
| Changed files: added, changed, deleted, renamed | the last commit's tree compared with the snapshot's; `git status` only says where to look. Ignored files never show. A git repository inside the folder that isn't a submodule is named, never committed |
| Each file's diff | the last commit against the **snapshot** (rule 1), whole file |
| To push, to pull, behind | rules 4 to 6 |
| "4 min ago" on Fetch | the last fetch that worked: the newest `FETCH_HEAD` of the clone and its worktrees. Each has its own, while what was fetched is shared |
| Will it conflict, and which files | `git merge-tree --write-tree --name-only <branch> origin/<base>`. Changes nothing |
| Merging now | `MERGE_HEAD` exists in this folder |
| Conflicted files | `git ls-files -u -z` and the files' conflict markers |
| Stashed files | `git stash list`, only this branch's (rule 12) |
| Merged, by whom, as which commit | GitLab's merge request. Never from comparing commits |
| History | `git log`, branch and base in two lanes by date, back to where the branch starts; 30 more per press of "Older commits". A merge shows only what it changed itself (against `merge-tree`). A merged ticket's begins at the commit it became |
| Claude is working here | Workbench's own chats whose folder this is |

**Shared with the rest of the page** (one resource, so all agree without a reload): changed files, to push, to pull, behind, conflicts, merging, lent, folder, setup, last commit.
Used by the Git tab, the next step, the Uncommitted level, the merge request's "Not in it yet" and Pipelines' "1 newer commit isn't pushed".

## Does

### The bar

| Control | What it runs | Off, with the reason on it | Then |
|---|---|---|---|
| Folder | opens its menu | | |
| Branch | opens its menu: copy the name, GitLab link, "Goes into develop. Set by !177.", See !177 | | |
| Merge develop | opens what's new, whether it conflicts, and the merge button | "Nothing new"; "Merging now" | |
| Fetch | `git fetch --prune --no-prune-tags --no-recurse-submodules origin`: your own tags stay | while a fetch or push runs | the time; "Nothing new on GitLab" or the new counts |
| Pull ⚠ (takes Fetch's place when there's something to pull) | `git fetch`, then a fast-forward without commits of your own, else `git rebase --rebase-merges --autostash origin/<branch>` | "Finish the merge first"; Claude is working; when it would write the base's own commits anew | "Pulled 2 commits. Yours now sits on top of them." |
| Push to GitLab, purple | `git push --no-follow-tags --recurse-submodules=no origin <the commit shown>:refs/heads/<branch>`: that commit and nothing else, whatever git's settings say. **Never** `--force` in any form. A pre-push hook gets as long as a commit's hooks (15 minutes); its refusal is told with its output, never as the VPN | "All pushed" (only when GitLab's copy has the last commit: after merging the base it may not, with nothing of your own to push); "Pull first"; "After the merge"; "Nothing to push" | "Pushed 1 commit to GitLab"; the `ticket.pushed` slot, so pipelines look at once |

A press on Fetch, Pull or Push within 0.7 s of that cell becoming something else does nothing: it was meant for what the cell was. The same holds for every public
button of the screen (Commit, push; 🫸 Commit and push; the Push card): just after the commit, the files or the button's own state changed, a press does nothing.
The screen is laid out so that they don't move meanwhile: the commit box grows upwards, and the Push card comes after the Merge card.
A fetch or push doesn't hold up a commit, a commit doesn't hold up a fetch.

### Changes

| Control | What it does | Off or asks | Then |
|---|---|---|---|
| A file | shows its diff. `↑` `↓` move | | focus stays in the list |
| Its box, `Space`; the top box | in this commit or not; all or none. New files start ticked. A rename left out leaves out both its names, also when git later sees it as two files | | |
| Commit message, description | typed text is kept per ticket, also over a reload | | |
| ✍️ in the message | one small request with the diff of the **ticked** files; fills both boxes | no files ticked; already drafting | if it replaced your words: Undo. Focus on the message. A draft that comes after a commit was made meanwhile is dropped |
| Commit 2 files, `⌘↩` | commits the ticked files as shown (rule 2) | no ticks, no message, Claude is committing | "Committed on this Mac". Boxes empty, focus on the message unless you went elsewhere meanwhile. Files left out stay unticked. A failure where the screen isn't open is also said in a toast |
| Commit, push 2 commits, `⇧⌘↩` | the same, then Push | also off when there's something to pull | if only the push fails, the commit stays and the message says so |
| 🫸 Commit and push · Public | tells the chat: "Commit the uncommitted work in sensible commits, then push." The press is the permission for this one push | Claude is working; something to pull; a merge | "Claude is committing and pushing." until that turn ends |
| Undo commit ⚠ | rule 8 | hidden when the newest commit is pushed or a merge | its files are ticked, others not; its message returns if both boxes are empty. Undo |
| Discard… (on a row, or above the diff) ⚠ | asks, then rule 9 | Claude is working | Undo, and "Restore …" in the ⋯ menu |
| ⋯ Stash all changes ⚠ | `git stash push --include-untracked -m "#355"` | Claude is working; merging | "2 files stashed", with Restore |
| Restore (stash) ⚠ | rule 12 | Claude is working; merging | the files are back |
| ⋯ Discard all changes… ⚠ | asks and names the files, then rule 9 for all of them | Claude is working; merging | Undo |
| ⋯ Restore … | one line per kept copy of this ticket, newest first, at most five: "book_cover_image.dart, discarded 10 min ago" | | rule 10 |
| Open in VS Code | opens the folder and the file | | |

### Merging the base in ⚠

| Control | What it runs |
|---|---|
| Merge develop into this branch | `git fetch`, then `git merge --no-squash --commit` of the commit the menu showed (the page sends it; newer ones stay new), with git's own message (rule 11). Refused with "Look again" when GitLab's base no longer has it. "Merged develop in. Not pushed yet." |
| Merge and resolve | the same command; it stops at the conflicts and the screen shows them |
| 💪 in the menu or banner | starts that merge if needed (Workbench merges; refused while Claude works), then tells the chat: "Resolve the conflicts of merging develop, keeping what both sides meant. Ask me when it isn't clear. Don't commit the merge." A merge that turns out clean is just done, and nothing is told |
| Resolve in VS Code | opens the file. Saving it without markers makes it resolved here |
| Use one version ⚠ | keeps a copy, then this branch's: `git restore --ours -- <file>`; develop's: `--theirs`; then `git add -- <file>`. If that side deleted it: `git rm -- <file>` |
| Undo (a resolved file) ⚠ | keeps a copy, then `git update-index --unresolve` and, for a text conflict, `git restore --merge -- <file>`: the conflict is back. (`checkout -m` fails when one side deleted the file; then the side that has it is written back.) Only where git still remembers the conflict (`ls-files --resolve-undo`) |
| Commit merge, `⌘↩` | `git add -- <the conflicted files, as the screen showed them>`, `git commit -F -` with the message in the box (git's own, from `MERGE_MSG`). Off with "Commit merge: 2 still to resolve". A hook that fails after the commit was made doesn't count |
| Abort merge ⚠ | asks, focus on Keep merging; keeps a copy; `git merge --abort` |

### Folder menu

| Control | What it does | Off |
|---|---|---|
| VS Code, Finder, Terminal, copy the path | open the folder there | |
| Run again (setup), Log | runs the project's setup command in the folder; its log in the side panel | while it runs |
| 💪 (setup failed) | tells the chat the command and the end of its log | Claude is working |
| Lend the branch to your clone ⚠ | worktree: `git switch --detach`; clone: `git switch <branch>`. If the second fails, the worktree takes the branch back | rule 13 |
| Hand it back ⚠ | clone: `git switch <what it was on>`; worktree: `git switch <branch>` | rule 13 |
| Remove worktree… ⚠ | asks; `git worktree remove <folder>`, never `--force`. The branch stays | rule 14 |
| Clean up… (merged) ⚠ | asks; the same, and the local branch if ticked | rules 14 and 15 |

### Keys

`⌘↩` commit (or commit the merge) · `⇧⌘↩` commit and push · `↑` `↓` · `Space` · `Esc` closes the dialog, then the menu, then the screen.
No single key changes git. Dialogs open with focus on the safe button, and closing one returns focus to what opened it.

## Rules

### What you saw is what happens

1. **The snapshot.** Each time the folder changes, `working_tree` writes its files as a tree. The screen shows the last commit (`head`) against that tree (`seen`), and every press sends both back.
1a. A path deleted in the index (`git rm --cached`) stays out of the snapshot whatever lies on disk there, unless git also lists it as new; a path behind a link, or gone, is out too. What git says
   of each file (staged, deleted, flagged) is part of what tells the snapshot changed.
2. **A commit holds exactly the ticked files as shown,** even if they changed a moment ago:
   - a temporary index from `head`, plus the ticked paths' entries from `seen` (both paths of a rename, removals too);
   - `git commit -F -` with that index, so hooks and signing run. Never `--no-verify`;
   - `git reset -q -- <those paths, and every path the commit has, as hooks may add some>` on the real index. Newer edits stay in the file, uncommitted. What was staged in other files stays staged.
     If another program holds the index too long, the commit stands and the answer says so;
   - which commit is ours is told by its line in the branch's log (`GIT_REFLOG_ACTION`): also when another program committed right after it, or a hook amended it.
3. If the branch has moved since it was shown, nothing is committed: "There's a new commit since you looked." Checked before, and again on our commit's parent; if that's wrong, the branch is put back,
   unless someone committed on top of ours already: then it stays, and nothing is pushed: "Your commit is on the branch, on top of a commit that came meanwhile."

### Counting

4. **To push:** nothing if `origin/<branch>` already has the last commit. Otherwise `git rev-list --count <branch> --not origin/<branch> origin/<base>`: your commits, and a merge counts as one, not
   as all the commits it brought. A branch not on GitLab: without `origin/<branch>`. If that gives 0 but the branch isn't on GitLab: "Push the branch".
5. **To pull:** `<branch>..origin/<branch>`. **Behind:** `<branch>..origin/<base>`. Both as of the last fetch, whose time is on screen.
6. **A merged ticket shows none of these.** After a squash its commits look unmerged, and that means nothing.

### While Claude works here

7. A Workbench chat is working or starting in this folder:

| Allowed | Refused: "Claude is working here. Stop it or let it finish first." |
|---|---|
| looking, fetch, push, draft, commit (rule 2 makes it safe). The commit box says "Claude is working. This commits the files as you see them." | pull, merge, commit merge, use one version, abort, undo commit, discard, stash, restore, lend, hand back, remove, clean up |

A chat in VS Code or Terminal can't be relied on to be seen. So everything in the right column also compares `head` and `seen` just before acting, and refuses if they differ: "The files changed since you looked. Look again."
One git action at a time per clone, held by a lock on the server.

A running task or app also refuses some of these, and is named: pull, merge, lend, hand back and remove for a task (`tasks.md`, rule 34); lend, hand back and remove for an app
(`run.md`, rule 50). Git asks core's `folder.busy` slot and knows nothing of tasks or apps itself.

### Never losing work

8. **Undo commit:** only the newest commit, only if it isn't on GitLab, isn't a merge and has a parent. Keep a copy, `git update-ref HEAD <parent> <commit>` (which refuses if the branch moved), then `git reset -q`. Files on disk aren't touched.
   Its Undo is the same, the other way round. Never `reset --hard`, anywhere.
9. **Discard:** keep a copy, check the copy has the files, then `git restore --source=HEAD --staged --worktree -- <paths>`; new files are deleted. If keeping the copy fails, nothing is discarded.
10. **A kept copy** is a commit of the snapshot on top of `head`, at `refs/workbench/kept/<project>-<iid>/<time>`, with what was done and to which files. Never pushed. Kept 30 days.
    Its files are only those the act changes (the discarded ones, the stashed ones, the file a version was chosen for; for an abort, the conflicted files and those edited by hand since git wrote them), so restoring it never brings in what a merge brought. Restoring keeps a copy first, of ignored files too.
    In the clone itself, an ignored file comes back only where there's none; a file git tracks but was told not to look at comes back where it is as the last commit has it.
    Discard and stash refuse a file shown as deleted where something else lies: a folder ("notes is a folder now…"), a file git no longer tracks ("…is no longer tracked, but it's still on disk…"), or a file where one of its folders should be.
    Restoring writes back only those files, and only where the file is now as the last commit has it, with no edits git was told not to look at, and nothing untracked lies there.
    Otherwise: "book_cover_image.dart has changed since. Commit or stash it first." (for something git doesn't track: "Move yours away first.")
11. **Merge and pull with uncommitted work:** a clean merge leaves uncommitted files on the disk, as nothing that comes in touches them (what was staged is set apart and staged again). A pull that rebases sets them aside and puts them back (`--autostash`). Refused when an uncommitted file, new ones included, is also changed by what comes in, since putting it back would
    conflict: "develop also changed book_cover_image.dart. Commit or stash it first." New files nobody else has stay where they are; a new one that would go over an ignored file is refused too. A copy is kept first anyway.
    A pull that rebases checks out GitLab's commit and then each of yours again, so it's refused when anything on disk that git doesn't track lies where **any** of those has a file,
    when one of your merges holds changes made by hand (`--rebase-merges` makes it anew without them), and when a file has edits git was told to assume unchanged
    (putting the set-aside work back writes over them). Edits git was told to skip (`--skip-worktree`) refuse a merge or pull only when what comes in touches them.
    Rebasing uses `--rebase-merges=no-rebase-cousins --no-fork-point`, whatever git's settings say.
12. **Stashes are shared by all worktrees of a clone.** So:
    - only those git recorded as "On <this branch>" are shown;
    - one is always named by its commit id, never `stash@{0}` and never `pop`;
    - Restore first checks that none of its files is changed or in the way: git itself would restore half and then fail. Then `git stash apply <id>`;
    - only after that worked is it dropped: find the id in the list, drop it, check git dropped that id, and `git stash store` it again if not. All inside the clone's turn. If git won't drop it, it's marked as restored (`refs/workbench/restored/<id>`) and no longer shown.
    - Stash is `git stash push --include-untracked` of the listed files only, never a submodule; the stash is named "#<iid>".
13. **Lend and hand back** need both folders without uncommitted files, **new files included**: they'd stay behind in the other folder. "Commit or stash your 2 files first", or "Your clone has 3 uncommitted files. Commit or stash them first."
    Claude may work in neither.
14. **Remove worktree** is refused with uncommitted files, a merge going on, the app or a task running from it, commits that no branch has, an opened submodule, or a repository inside it with work of its own. Ignored files go with the folder. Those copied in at setup that now differ from the clone's
    (an edited env file) are put in the kept copy and named: "config/env/env.dev differs from your clone's. A copy is kept." So are edits git was told not to look at
    (`--assume-unchanged`, `--skip-worktree`); a skipped file that isn't on disk is a sparse checkout's and nothing is lost.
    Open a worktree is refused like Remove when the worktree is on commits no branch has, has uncommitted files or Claude works there.
13a. A hook that fails after a switch was done (a post-checkout hook wanting a program this Mac lacks) doesn't count as the switch failing: where the folder is now decides.
15. **The local branch is deleted** only if its last commit is the one GitLab merged, or an ancestor of it (`git merge-base --is-ancestor <branch> <the MR's head>`). Then the box is there and ticked. Keep a ref to it, then `git update-ref -d refs/heads/<branch> <its last commit>` (refuses if it moved since; `-d` always refuses after a squash) and drop its `branch.<name>` settings.
    GitLab's head of the MR is asked before the clone's lock is taken. Bring it back is `git branch --no-track <branch> <commit>`. Otherwise there's no box: "The branch stays: 2 of its commits were never merged."

### Conflicts

16. A file git merges without markers (`binary`, `-merge` or a merge driver of its own in `.gitattributes`) needs a version chosen, as a binary one does. A submodule's version is staged as the commit chosen, not the one checked out.
    A file is resolved when git no longer lists it as unmerged, or it had markers and its text has none left (`<<<<<<<`, `>>>>>>>` at the start of a line; a lone `=======` counts only when neither side of the merge has such a line, as in Markdown or reStructuredText).
    git refuses to merge with anything staged, so staged entries are set apart first (`workbench-staged.json` in the folder's git folder) and staged again after a clean merge, a commit of the merge or an abort; if Workbench stops between, the next press stages them again. A conflict without markers (deleted on one side, binary) needs a choice: Use one version.
17. "by Claude" or "by you" isn't shown: git doesn't know.
18. A merge someone started in VS Code or Terminal shows the same way.

### Messages

19. No commit message names Claude, Gloop or AI. The draft never does, and the chat's attribution is off. Push reads the messages it's about to send and refuses one with such a co-author line: "e93d5b8 names Claude as an author. Undo it, or ask for it to be reworded." (Undo commit is offered when it is the newest.)

### Getting work back: the tests

Each runs on real repos in a temporary folder: an origin, a clone and two worktrees.

| ⚠ | The test that must pass |
|---|---|
| Commit while a file changes | the commit has the text as shown; the later text is still in the file, uncommitted |
| Undo commit | commit, undo, undo that: same commit id, same files. With edits made in between: still there |
| Discard one, discard all | changed, new, deleted, renamed, binary, executable and staged-then-edited files come back byte for byte. Copy fails: nothing discarded |
| Stash and restore | two worktrees each stash; each restores its own, whichever was last. A file in the way: refused, nothing changed, stash still there |
| Merge, clean and with conflicts | uncommitted files are the same before and after, also when the server stops between the steps |
| Use one version, undo it | hand edits in the conflicted file come back from the kept copy |
| Abort merge | the branch and uncommitted files are as before; the resolutions are in the kept copy |
| Pull | your commits and uncommitted files are there. On a conflict: exactly as before, same commit ids |
| Lend, hand back | the second switch fails: both folders are where they were. New files: refused |
| Remove worktree | refused with a new file. The edited ignored file comes back from the copy; the branch opens in a new worktree |
| Clean up | after a squash, the deleted branch comes back from its kept ref. One more local commit: the branch isn't deleted |

## When it goes wrong

| What | Says | Kept |
|---|---|---|
| GitLab or the VPN is away | "Can't reach {host}. Is the VPN connected?" on Fetch, Pull or Push | everything; the rest of the screen works |
| Push refused, GitLab has more | "GitLab has 2 commits you don't." Push becomes "Pull first" | your commits |
| Push refused otherwise (protected branch, hook) | GitLab's own words | your commits |
| A commit hook fails | "The commit was stopped by a hook", with its output. The real index is as before | files, ticks, message |
| Pull conflicts | "Your commits conflict with the ones on GitLab, so nothing changed." 💪 | all, by `git rebase --abort` |
| `index.lock` exists | "Git is busy in this folder. Try again in a moment." Never deleted for you | |
| Set-aside work can't be put back after all | "develop is merged in. Your changes to x didn't fit back by themselves; they're safe." with Restore | git's stash and our copy |
| A stash no longer fits newer commits | "These changes don't fit the newer commits. The stash is kept." The files it touched go back to how they were | the stash |
| Setup fails | the folder cell says "Setup failed"; everything else works | |
| A hook (post-checkout) fails after Discard, Use one version, Undo or a restore did their work | nothing: what the files are now decides | |
| Discard, stash or a restore meets a submodule | "lib/sub is a submodule. Workbench leaves its commit as it is: change it in Terminal." | everything |
| The folder was deleted by hand | "Its folder is gone", with Open a worktree. `git worktree prune` first | the branch |
| Workbench stops halfway | on return, the state is read from git: a merge shows as a merge. A pull that was cut off says so, with "Put it back": `workbench-act.json` in the folder's git folder says where it was. It counts only for the rebase it names (the same commit, onto the same one, of the same branch); once no rebase goes on, the next press drops it | your commits, and the kept copy |

## Already there / new

As it was before phase 5. The screen's own code is now in `modules/tickets/parts/git`; the old page still uses what's listed here. The lock per clone is `server/lib/wb_git_turn.py`.

| There | Where |
|---|---|
| The snapshot, storing it under our ref | `server/lib/wb_git.py`: `working_tree`, `keep_tree` (needs a parent), `worktree_signature` to see cheaply if anything changed |
| Fetch, push, rejected pushes | `wb_git.fetch`, `push` (pushes the branch's tip: must take a commit), `PushRejected` |
| Behind, will it conflict, merging in | `modules/tickets/server/wb_branch.py`: `health`, `compare`, `merge_target`. Today it refuses with uncommitted files or conflicts |
| Commit, drafts, pull, what's incoming | `modules/tickets/server/wb_commits.py`: `commit` (always everything, by `commit_all`), `commit_draft` (the whole diff), `pull` (refuses with changes), `incoming`, `pushed` |
| Where the branch is, uncommitted and unpushed | `wb_tickets.py`: `Tickets.locate`, `workspace` (its count includes the base's commits; merged branches count as unpushed) |
| Worktrees, setup, lending | `modules/worktrees/server/`: `wb_worktree_actions.py` (`open`, `set_up`, `open_for`, `lend_for`, `remove`), `wb_worktrees.py` (`lend`, `attach`, `remove`, `setup_state`, `start_setup`) |
| Refusing while Claude works | `server/wb_app.py`: `require_quiet`. Its two checks (chat, changes) must become separate |
| Tests to bring along | `test_wb_branch.py`, `test_wb_commits.py`, `test_wb_worktrees.py`, `tests/test_wb_git.py` |

`wb_git.uncommitted_files` reads `git status` without `-z`: names with spaces or accents come quoted and renames as one text. The new screen needs its own reader.

**New:** committing chosen files, undo commit, discard, stash, kept copies with their restore and clearing out, conflicts (list, choose, undo, commit, abort), history with its two lanes, a commit's diff, setup again, Terminal, deleting the local branch.

## Mockup only

Don't copy:

- "See !177 in Ticket" and "Its discussion is in the Ticket tab": the merge request has its own screen. "Change it there" (the base): that screen can't; say only "Set by !177."
- Abort says "What you resolved is lost". It isn't: "Workbench keeps a copy of what you resolved."
- "Everything in them is on develop", and the branch's box always ticked: both only when rule 15 proved it.
- It remembers one discarded file, and forgets its Undo after a discard of all.
- Merging is offered whatever the uncommitted files are; rule 11 isn't in it. Neither is "Claude is working here", except during its own commit.
- "Set up with flutter pub get" is the project's own setup command. Without one, the line isn't there.
- The graph, conflict text, times and commit ids are invented.

Answered, both as written:

1. Kept copies stay 30 days. They take little space, but hold old versions of env files.
2. Pull puts your unpushed commits on top of GitLab's (a rebase, as today). `design.md` leaves rebase out as a feature; this is the only place it's used.
