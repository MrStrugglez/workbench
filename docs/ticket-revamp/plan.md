# Ticket revamp: the plan

| File | What it holds |
|---|---|
| `progress.md` | where we are and what's next. **Start here** |
| `design.md` | the whole page, every decision, the rules that always hold |
| `specs/` | one file per screen: looks, controls, logic, failures, what exists already, what the mockup fakes |
| `states.md` | a ticket's state and next step, exact enough to test |
| `architecture.md` | folders, layers, parts |
| `mockup/` | the clickable design. `mockup/e-ticket.html` is the page, `mockup/gloop.html` the hand-over buttons |
| `screens/` | a picture of each state, linked from the specs |
| `usability.md` | the jobs the page is judged by (★ ones happen all day) |
| `history/` | earlier rounds. Not needed for building |

Nothing starts before the user says go. Every phase ends in something usable that the user tries.

## Phases at a glance

| | Phase | Specs | What the user sees |
|---|---|---|---|
| 0 | Clear the ground | | skills gone |
| 1 | Foundations | `architecture.md` | nothing new |
| 2 | The diff, right | `review.md` (rules) | correct diffs in today's page |
| 3a | The frame | `page.md` | the new page behind a switch |
| 3b | My tickets and states | `my-tickets.md`, `states.md` | the list, states, next step |
| 3c | The diff's looks | `review.md` | tree, diff, map |
| 3d | Comments | `comments.md` | threads, all comments |
| 4a | Ticket and starting | `ticket.md`, `starting.md` | editing, Let Gloop handle this one |
| 4b | Merge request | `merge-request.md` | approvals, blockers, merging |
| 5 | Git, everyday | `git.md` | commit, push, update, history |
| 6 | Git, the rest | `git.md` | conflicts, stash, discard, undo |
| 7 | Run and devices | `run.md`, `devices.md` | several devices, .NET, screenshots |
| 8 | Tasks | `tasks.md` | running, log per step, editing |
| 9 | Pipelines and clean-up | `pipelines.md` | pipelines screen, See what changed |

## The phases

### 0. Clear the ground
- **Build:** commit the old uncommitted work (about 240 files) in sensible groups, then these docs. Remove repo skills: the menu and Tackle button (`ws-header.js`,
  `ws-actions.js`), `wb_skills.py`, the `skills` field. Typing `/skill` in the chat still works.
- **Done when** `git status` is clean and today's page works without skills.

### 1. Foundations
- **Build:** parts in the loader and Settings, the fix for data left behind, `tests/test_layers.py`, `docs/modules.md`. Move `code-review`, `mr-health` and `app-run` to
  `tickets/parts/review`, `merge-request` and `run`, as they are.
- **Test:** a renamed module's data is never listed for the Trash; a part goes off with its parent and by itself; a broken part leaves the rest working.
- **Done when** today's page looks and works as before, with its saved reviews.

### 2. The diff, right
- **Build:** in review's `domain/`: the base rule, the three levels, merged tickets, when a mark may be given. Move the git work to `data/`. Today's page gets the three levels and
  loses the others.
- **Test:** the cases listed in `review.md`, on small git repositories made by the test.
- **Done when** #348 no longer claims commits to push, and the user's open tickets show what `git diff` gives for the same two points.

### 3. The new page
**Check first** (reading only): the GitLab version and whether it's a paid one; whether one GraphQL request can carry every MR's facts (`my-tickets.md`, end).

Beside the old one, with a switch. Screens not built yet open their old tab. No feature is added to the old page from here on.

- **3a. The frame.** Top bar, screens, side panel, keeping your place, keys, the shared parts (chips, GitLab link, public button, Gloop's buttons), slots `ticket.panels` and `ticket.centre`,
  Tokens. **Done when** opening and closing every screen returns to the same line with the same text, at 1280 and 1512.
- **3b. My tickets and states.** One domain function for state and next step, `ticket.facts` filled by each part, the list, the square tab. **Test:** the example table. **Done when** the
  user's real tickets each show the right state and line, checked against GitLab.
- **3c. The diff's looks.** Tree, diff, map, levels, marking, side by side. **Done when** ★ jobs 3 and 16 pass, and a 100-file ticket scrolls smoothly.
- **3d. Comments.** Writing, threads, rounds, the list. **Done when** ★ jobs 4 and 5 and job 6 pass, and no single key or `⌘↩` can post to GitLab.

### 4. Ticket, merge request, starting
- **4a.** Sections, drafts, the save that overwrites nobody, sidebar, activity, handing to testing, closing; starting as resumable steps. **First**, with the user's OK: try an MR on a branch
  without commits. **Test:** text in equals text out for every ticket of the user's (read only); each step of starting failing in turn.
- **4b.** The merge request screen, making one later, reviewers, editing, merging after one question. Blockers come from GitLab. Merging, auto-merge and asking again are tried first, by
  the rules under "Trying things on GitLab".
- **Done when** a ticket goes from assigned to merged without opening GitLab. Once the user agrees, the new page is the one that opens. The old one stays behind the switch until
  phase 9, because Git, Run, Tasks and Pipelines still open their old tabs.

### 5. Git, everyday
- **Build:** choosing files, committing, drafting the message, push, fetch, pull, merging the base in when it's clean, history, the worktree, lending; kept copies, which every risky act
  relies on; the guard for committing while Claude is editing; `folder.busy`.
- **Done when** ★ job 8 and jobs 19 and 20 pass.

### 6. Git, the rest
- **Build:** conflicts by hand or handed over, abort, undo a commit, stash, discard, clean up after a merge.
- **Test first:** for each act that can lose work, a test that gets the work back.
- **Done when** job 9 passes with real conflicts, in a copy of a repo.

### 7. Run and devices
- **Check first:** whether `devicectl` lists an iPhone that hasn't trusted this Mac, and whether several screenshots paste as pictures.
- **Build:** `server/lib/wb_runs.py` and the other shared pieces in `architecture.md`, the `devices` module, one app per device, .NET, screenshots, the log.
- **Done when** two tickets run on two devices at once, and job 11 passes.

### 8. Tasks
- **Build:** finding, running and the log per step first, shown to the user; then editing.
- **Test:** saving an edit changes only those characters of the user's two real tasks.json files (on copies).
- **Done when** job 17 passes, and VS Code runs an edited task as before.

### 9. Pipelines and clean-up
- **Build:** the pipelines screen, snapshots per reply for "See what changed". Delete the old slots, styles and code, and the switch. Update `docs/modules.md`.
- **Done when** all 20 jobs are run again on the real page by a reviewer who didn't build it, and none is slower than in the old page.

Jobs 16 to 20: see what's left in the tree and open it ★ · run a task and find why it failed · start with only the branch and MR · commit one of two files · lend the branch to the clone and take it back.

## How each phase is worked

1. One row of the table per fresh chat or agent. It reads `progress.md`, `design.md`, `architecture.md` and that row's specs, and clicks through the mockup.
2. Rules first with their tests, then data, then the page. A moved piece brings its tests.
3. The specs say what to do; the mockup shows how it looks. Never copy the mockup's code: it fakes git, GitLab and Claude. Each spec's last part lists what's fake.
4. Run the part's own tests plus modules, boundaries, layers and state rules. Never the whole suite: it takes minutes.
5. Put the real page beside its pictures in `screens/`, at 1280 and 1512. Differences are fixed or written down.
6. Tell the user what to press (Restart or Reload) and what to try. They approve, then it's committed.
7. Update `progress.md`, and the spec if something turned out differently.

Never: restart or stop the server, touch `data/`, or write to the user's GitLab or repos to test something without asking.

## Risks

- **Phase 3 is big.** Hence four steps, with the old page one switch away.
- **Git can lose work.** Hence a phase of its own for the dangerous half, tests first.
- **Two pages over one server** in phases 3 and 4. Both use the same rules.
- **Tight at 1512:** only comfortable with the rail collapsed.
- **Untested on the user's GitLab:** an MR without commits.

## Trying things on GitLab

Only in the Syncfusion fork (`olp/syncfusion_flutter_pdfviewer`), which the user allowed on 2026-12-10, "just don't mess with develop or the state of our code":

- Both the source and the target are throwaway branches named `workbench-test-…`, made from develop. Never a merge request into develop or master, never a push to either.
- No colleague is assigned, asked or mentioned. Project settings, tickets and the board stay as they are.
- Work in a temporary clone, not the user's. Afterwards close what's open and delete only the branches made by the test. Merge requests stay in GitLab's history, titled "Workbench test".
- Asking for a review again notifies someone, so it's tried only with a reviewer the user names then.
