# Spec: starting a ticket

The chat's place on a ticket without work. Phase 4.

## Looks like

| State | Mockup | Picture |
|---|---|---|
| Not started | `e-ticket.html#1166` | [picture](../screens/start.jpg) |
| Starting | `#1166/starting` | [picture](../screens/start-running.jpg) |
| Started | `#1166/started` | [picture](../screens/start-done.jpg) |
| GitLab refused the MR | `#1166/failed` | [picture](../screens/start-failed.jpg) |
| The name is taken | `#1166/name-taken` | [picture](../screens/start-name-taken.jpg) |

Gloop with his hand up (a picture, not a button), "Let Gloop handle this one", the branch name, "from [base] in [its own worktree / my clone]", two buttons. No other text
unless something's wrong; what each does is on hover and focus.

## Does

| | Hand it over | Only the branch and merge request | Your own words in the chat |
|---|---|---|---|
| Branch from the base | ✓ | ✓ | ✓ |
| Its worktree, or the clone switches to it | ✓ | ✓ | ✓ |
| Claude starts | ✓ with the ticket | | ✓ with your words |
| Branch on GitLab | ✓ | ✓ | **no** |
| Merge request, not a draft, no reviewer | ✓ | ✓ | **no** |
| Card to In Progress | ✓ | ✓ | **no** |

They run in that order: this Mac first, GitLab last, so Claude starts as soon as there's a folder and a refusal by GitLab holds nothing up.
A new worktree with a setup command is the one exception: Claude waits for it to end (well or badly), as he did before, and GitLab's steps go on meanwhile. Steps show as chips with
"2 of 6", then shrink to one line. After your own words: "Nothing is on GitLab", with one purple button that pushes, makes the MR and moves the card.
After only the branch: "Ready when you are", with Hand it over.

## Rules

1. The name is filled in as `<iid>-<title>`, editable, spaces become dashes, checked by git before anything is made.
2. The base is filled in as in `review.md`; the choice is remembered as where the work started.
3. A name already on GitLab or this Mac: nothing is made, the name is selected. If the branch is this ticket's own, offer to use it instead.
4. "My clone" is refused while Claude works there or it has uncommitted files, with why. It says "Your clone leaves develop and switches to this branch".
5. The card only moves to a column that board has; without one the step isn't listed.
6. Each step can be run again without repeating those that worked. Pressing twice starts once.
7. A merged ticket's chat is an ordinary one while its branch is checked out. Once it isn't, its old chats say so and offer "Start more work"; with no chat it asks "Merged. Is there more to do?", with a new name (`-2`
   when the first was merged).
8. Your own words while it's being started are refused and stay in the box; only a second press of a button is taken as the first.
9. The MR's title is the ticket's; its description links the ticket. Neither mentions Claude, Gloop or AI.

## When it goes wrong

| What | Then |
|---|---|
| The MR is refused | GitLab's own words; Try again, Leave it for now, and (only if Claude hasn't started) Undo it all. Claude works on |
| Undo it all | removes the worktree and the local branch **only if nothing was changed in them** (files, also ignored ones; commits, also ones taken back), and the remote branch only if this start made it and it has no commits of its own. One change anywhere and everything stays, with why. A clone goes back to the branch it was on. Your own words go back to the box |
| GitLab can't be reached | it starts on this Mac from the last copy of the base; GitLab's steps wait for Try again |
| The worktree's setup fails | the start goes on; Git shows it with its log |
| Workbench closes halfway | on return, what exists is read from git and GitLab and the missing steps are offered |

## Already there / new

- There: `Tickets.start`, `existing_branch`, `remember_start`, `new_chat`; `worktrees` service (`open`, `set_up`, `switch_to`); `wb_git.push`, `slug`, `is_valid_branch_name`;
  `wb_gitlab.create_merge_request`, `move_ticket`.
- New: the steps as one resumable use case (`server/wb_starts.py`; rules in `domain/wb_start_*.py`, what each step does in `wb_start_hands.py`), the MR before any commit, Undo it all. Remembered in `data/starts.json`; whether a
  step is done is read from git and GitLab. `server/lib/wb_mr_conflicts.py` decides whether GitLab's "conflict" counts.

## Mockup only

- **Tried on 2026-12-10, in the Syncfusion fork:** GitLab opens an MR on a branch without commits of its own, not as a draft. Until its first commit it says `has_conflicts: true` with status `commits_status`,
  and for some seconds after that commit still the status `conflict`. Neither is a conflict: without commits nothing may say "Conflicts", and after a push GitLab's word counts only once it has checked again.
- The times and the 403 are invented.
