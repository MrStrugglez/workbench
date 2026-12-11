# Spec: the diff

The centre of the page. Its rules and data are phase 2, its looks phase 3c. Comments: `comments.md`.

## Looks like

| State | Mockup | Picture |
|---|---|---|
| All changes | `e-ticket.html#355` | [picture](../screens/review-all.jpg) |
| Since I reviewed | `#355/since` | [picture](../screens/review-since.jpg) |
| Uncommitted | `#355/un` | [picture](../screens/review-uncommitted.jpg) |
| One reply | `#355/turn` | [picture](../screens/review-one-reply.jpg) |
| Side by side | `#355/split` | [picture](../screens/review-side-by-side.jpg) |
| Merged | `#348` | [picture](../screens/review-merged.jpg) |

## Shows

- **Above:** the levels with their counts (all files, files not reviewed, files uncommitted), what's compared in words ("where it left **develop** → your files now"),
  lines added and removed (hidden up to 1400px wide, as in the picture), the comments counter, side by side.
- **Tree:** "17 of 23 reviewed" with a plain bar, folders first, then files, by name. A chain of single folders is one row. Names wrap at
  underscores, slashes and capitals and are never cut. Dots show open comments, one colour per kind. Files left to review are bright.
- **Diff:** three unchanged lines around a change; gaps say "41 unchanged lines" and open when pressed; gaps under 4 lines, or with a comment in them, stay open. Uncommitted
  lines have a mark at the edge, except at the Uncommitted level.
- **Map:** one block per file, height by the square root of its changed lines, reviewed ones smaller and quiet, with the comment dots.

## Does

| Control | What happens |
|---|---|
| A level | changes what's compared and keeps your line |
| Mark reviewed, `X` | folds the file; the next unreviewed one lands at its top with the button under the pointer. Undo also returns to your line. The message comes at the bottom, the newest only, as it would cover that button |
| Reviewed (again) | takes the mark off and restores what was reviewed before |
| A folder's box | marks every file in it. Undo. Mixed while some are. If changed lines of one are out of sight, it goes to that file at All changes instead (rule 2) |
| "Only what changed since" / "The whole change" | on a file that changed after its review: switches level, stays on the file |
| A file in the tree or map | goes to it; if it isn't in this level, switches to All changes |
| "See what changed" in the chat | that reply's changes. "All changes" returns to the line you were on before |
| The tree's edge | drag, 160 to 420px |
| 🔍 after the last file | "A second pair of eyes?": reads every file and leaves private comments. Changes nothing |

## Rules

### What is compared

| Level | From | To | Files shown |
|---|---|---|---|
| All changes | where the branch left its base | files now | every changed file |
| Since I reviewed | per file, the version last marked, with the base's later changes carried in; never reviewed: as All | now | files not marked reviewed |
| Uncommitted | the last commit | now | files with uncommitted changes |
| One reply | the files when it started | when it ended | files it changed |
| Merged | the merged MR's own diff | | read only: no marks, levels, or new comments |

"Files now" means on disk where the branch is checked out; not checked out anywhere, the branch's last commit.

**The base,** first that exists: the open MR's target; one the user chose; the branch the work started from; the project's default branch, and then
the page says "develop, the project's default".

**Merged** is decided by GitLab, never by comparing commits: a squash leaves the branch's commits unknown to develop, which is why #348 says "13 commits
not pushed" today. Work left in a merged branch's folder is named separately ("2 files were never merged").

### Reviewed

1. A mark is for **the whole file as it is now**. It keeps that version.
2. It can't be given while changed lines you haven't reviewed are out of sight: the button reads "See the rest (12 lines)" and goes to All changes.
3. A reviewed file that changes is unreviewed again and shows only what changed since. Changes that only came from merging the base don't count.
4. A half-written comment in the file keeps it open after marking, and the message says so.

### Test cases

Merge base with the target merged in once and twice · squash merged, rebased, fast-forwarded · target changed on the MR · no MR with and without a remembered start ·
reviewed, then develop merged in, touching and not touching the file · reviewed then reverted · renamed, deleted, mode-only, binary, untracked, empty files ·
branch in the worktree, the clone, nowhere · reply during which the user also edited.

## When it goes wrong

| What | Says |
|---|---|
| Nothing changed yet | no diff: the ticket's text is the centre |
| Nothing at this level | "You have reviewed everything" / "Everything is committed", with Show all changes and Open Git |
| A merged MR's commits can't be fetched | says so, with Try again |
| The base isn't on this Mac | fetch once, then say which branch is missing |
| Files change while reading | the diff updates under you, your line stays, half-written text stays |

## Already there / new

- There: `wb_compare.py` (`compare`, `is_reviewed`, `carry_forward`), `wb_review_git.py` (`pin_review`, `merged_ends`), `wb_git.py` (`diff`, `working_tree`, `merge_blob`, `changed_lines`), the page's
  `diff-model.js`, `word-diff.js`, `diff-rows.js`, `file-tree.js`. The target comes from `Tickets.locate` and `Tickets.started_from`.
- Gone in phase 2: the levels `todo`, `gitlab`, `unpushed`, `since` a round, and custom comparisons.
- Done in phase 2: the base rule (`wb_ticket_branch.base_of`), merged MRs' diffs, per-file Since as a level. New: snapshots per reply (`refs/workbench/`, phase 9).
- Done in phase 9: snapshots per reply. Core's `chat.turn` slot tells the review part when a reply starts and ends
  (`server/wb_review_replies.py`); it keeps the files then as trees (`server/data/wb_reply_git.py`, a temporary index, never the real one), and
  when they differ a commit of the end whose parent is a commit of the start, at `refs/workbench/replies/<ticket>/<ms>`, the newest 100 per ticket.
  The reply's `turn_end` event carries `changes`; the chat's `chat.turnEnd` slot draws "See what changed", which opens the level `reply-<id>`
  (`web/ui/review-reply.js`). Only ticket chats in a git folder. A reply the user also edited during shows both: the snapshots can't tell them apart.
  The snapshot uses a shadow index kept in the git folder (`workbench-replies.index`, seeded again when the real index changes), skips unreadable
  files and untracked files over 5 MB, and the end's is taken off the chat's reader thread: the turn_end goes out at once and a `turn_changes`
  event (`of`: its seq) joins it. A ticket's replies go once the folder they were kept in is gone (looked at with each new reply).

- Done in phase 3c: `web/domain`, `web/state` and `web/ui` of the review part (`review-*.js`, `WB.reviewPage`), and the server's `mark` and `unmark` (`wb_marks.py`): a mark
  remembers the one before it, which is what taking it off brings back. The old page keeps `approve` and `unapprove`.
- Your place is a line and its distance from the top (`ui/review-paper.js`), never a scroll position. Only blocks of lines near the screen are drawn. The scroller can't be a CSS size
  container: WebKit then moves it while laying it out.
- Tried on 121 files by `python3 -I tests/review_page.py scroll`; the jobs by `tests/test_review_page.py`.

## Mockup only

- Its diff is made of hand-written "stops", not git. Copy what it shows, not how.
- It marks files in the browser; the app pins versions in git, as today.
- It drops ".dart" from a name when that saves a line. The reviewer found that uneven: always show the ending.
