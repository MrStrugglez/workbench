# Ticket revamp: the plan

Status: a proposal, updated for round 2. Nothing here is built, and nothing starts until the user says go.
Why: `brief.md`, then the user's feedback in `round-2.md`, which wins. How it was judged: `usability-results.md`. What it
looks like: `e-ticket.html`, which loads the `panel-*.html` files. Older mockups are history.

## The layout

- **Left:** Workbench's rail as today, which collapses. Without room for 600px of code beside it, it opens over the page.
- **Top bar:** the ticket switcher, then Ticket and merge request, Git, Run, Pipelines, Tasks, Tokens. Each shows its live status and opens a whole
  screen, as tall as its content needs, with "Back to the changes" above it.
- **Centre:** the diff: file tree on the left, always; coloured map of files on the right. Without changes, the ticket.
- **Right:** the chat, as it is. Logs (app, task, job) are side panels from the right.

Workbench is a layer over GitLab: the Ticket, merge request and Pipelines screens follow GitLab's layout, and one link style
(`gl-link`) opens the GitLab version of anything.

## Decided by the user

- Three diff levels: All changes, Since I reviewed, Uncommitted.
- Tasks is a tab of the ticket. Git is git alone. Devices is its own module, also behind a top-bar button.
- Templates are optional: Background, Solution, Testing, offered by Claude, never required.
- Repo skills go. The old uncommitted work is committed in groups first.

- Starting makes the MR at once, not as a draft; assigning a reviewer is what puts a ticket in review (`states.md`).
- Builds without a ticket stay in VS Code; no "run a task first"; one app per device; comments only in the main diff;
  Claude's commit button commits and pushes.
- The ticket list is a dropdown from a square "My tickets" tab at the left of the top bar. The large tab beside it opens the ticket.
- Four states, decided by GitLab: Assigned, In progress, In review, Merged (`states.md`).
- A button that hands the AI a job is Gloop with an emoji as his limb, without words (`gloop.md`). Buttons only: the chat stays as it is.

- Round 3 (`round-3.md`): the merge request screen follows GitLab's structure, all comments in one list, chips as the
  standard for progress, the screenshot button copies, no amend.

## What the diff compares

| Level | From → to |
|---|---|
| All changes | where the branch left its base → files now |
| Since I reviewed | per file: the version last marked Reviewed, with the base's later changes carried in → now; a file never reviewed shows whole |
| Uncommitted | the last commit → files now |
| A Claude reply (from the chat only) | files when the reply started → files when it ended |

- **The base** is the open MR's target, else a base the user chose, else the branch the work started from, else the project's
  default branch. The page names it, and says so when it's only the default.
- **Merged tickets** show what was merged, from the merged MR. Never "not pushed".
- **Claude's replies** need a snapshot of the files before and after each, kept under `refs/workbench/`. Edits the user makes
  meanwhile land in that reply; the page says so.

## Rules for every phase

1. Nothing typed or scrolled to is lost by changing level, opening a tab, a reload, or Claude answering.
2. Public acts (push, MR, reply, resolve on GitLab, save the ticket) look public, say exactly what they send, and never share
   a key or a place with a private one. Typing a message to Claude never puts anything on GitLab.
3. One scroller per column. Text at 4.5:1. Things pressed often are 24px or more.
4. `R` hot reloads and `⇧R` restarts, as in `flutter run`.
5. Keyboard focus stays where the work is after an action.

## Modules

| Module | Change |
|---|---|
| tickets | The frame: list, top bar, ticket and merge request screens, starting. New slot `ticket.panels` (widget and screen) replaces `ticket.top`, `ticket.header`, `ticket.band` and `ticket.tabs` |
| git-desk (new) | The Git screen. Takes the git parts of tickets; worktrees stays the service behind it |
| mr-health | Feeds the merge request screen and its widget |
| code-review | The centre: tree, diff, map, threads. The Review tab goes |
| app-run | Runs launch.json configurations: Flutter and .NET. Its log loses the steps row and tabs. Tasks move out |
| devices (new) | Device list, emulators, screenshots, the top-bar panel and Run's picker |
| tasks (new) | The Tasks screen and its log per step |
| pipelines | Its ticket tab becomes a widget and screen. Its rail view stays |

## Phases

Each ends in something usable, with its own tests, and waits for the user's go-ahead.

0. **Clear the ground.** Commit the old work in groups. Remove repo skills (the menu, Tackle, `wb_skills.py`); typing a
   `/skill` in the chat still works, and "Hand it over" stays.
1. **Make the diff right**, in today's page: merged tickets, the base rule, the three levels.
2. **The new page.** Frame, ticket switcher with its states, tree, diff, map, threads and the list of all comments, the shared
   chips component, keyboard. Today's other tabs open as plain screens until their
   phase. Built beside the old page and switched over once the ★ jobs pass. The biggest phase.
3. **Ticket and starting.** The GitLab-like ticket and merge request, editing with Claude, and both ways to start, with
   what happens when a step fails. Saving refuses to overwrite text changed on GitLab meanwhile. New on the server: assigning
   reviewers, editing the MR, and merging, which always asks once. The merge rules shown come from GitLab, never assumed.
4. **Git, everyday.** Choose files, commit, draft, push, fetch, pull, merge the base in, history, worktree, lending.
5. **Git, the rest.** Conflicts by hand or with Claude, abort, undo, stash, discard with a kept copy. Committing
   while Claude is editing needs a guard, and stashes must be filtered by branch, since worktrees share them.
6. **Run and devices.** One app per device (today a start stops the other), .NET, screenshots, emulators.
7. **Tasks.** Finding, running and the log per step first; then editing as a pipeline. Saving changes only the edited text
   in tasks.json, and a rename updates `preLaunchTask`.
8. **Pipelines, "See what changed", clean-up.** The pipelines screen, snapshots per reply, then delete the old slots, styles and
   code and update `docs/modules.md`.

The usability jobs are run again on the real page after phases 2, 5 and 7.

## Left out for now

Rebase and switching branch in Git, parallel task steps, changing a shared command "only here", a live device screen,
screenshots of a real iPhone, click tracking.

## Risks

- The page is tight at 1512: code has about double today's width, but only with the rail collapsed.
- Git is the most new server work, and the one that can lose work. Every destructive act keeps a copy first.
- An MR on a branch with no commits hasn't been tried on the user's GitLab.
- Plain step summaries need rules per tool. Without one, the last line of output shows instead of a guess.
