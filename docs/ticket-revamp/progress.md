# Ticket revamp: where we are

Read this first; `plan.md` says what else. Keep it short: replace what's out of date instead of adding to it.

**Now:** phases 0 to 3 and 4a (the ticket screen, starting a ticket) are on main. The new page is behind a switch ("Try the new page" in the old one's bar; "Old page" in My tickets' footer goes back). 4b to 9 are built, each reviewed twice and fixed, and in the user's checkout, uncommitted until they approve. The new page now opens by default; the old one is one switch away until the user has compared them.
**Next:** the user compares old and new, then says what to change and whether to commit. Removing the old page: `old-page-removal.md`, only on their word. Then the real rerun of the 20 jobs by a reviewer who didn't build it (phase 9's "done when").

| Phase | State |
|---|---|
| 0 Clear the ground | done |
| 1 Foundations | done |
| 2 The diff, right | done |
| 3 The new page (a, b, c, d) | done |
| 4 Ticket, merge request, starting | 4a done; 4b built, not approved yet |
| 5 Git, everyday | built, not approved yet |
| 6 Git, the rest | built, not approved yet |
| 7 Run and devices | built, not approved yet |
| 8 Tasks | built, not approved yet |
| 9 Pipelines and clean-up | built except removing the old page; not approved yet |

## For whoever picks this up

- Phase 2's rules: `wb_ticket_branch.py` (which MR is the ticket's, merged, the base), and in the review part `wb_compare.py` (levels,
  reviewed, merged) and `wb_position.py` (a line's place in the MR's diff); git is in `wb_review_git.py`.
- All changes and Since I reviewed are one answer from the server; the page leaves out reviewed files. A file whose reviewed change was
  taken back (`undone`) shows only at Since I reviewed.
- Renames are found at 30% alike, as GitLab does, so plain `git diff` can count a file more than the page.
- Not built: choosing the base by hand (the design has no control for it). One reply's changes are phase 9.
- Checked on ten real tickets on 2026-12-10: the files match GitLab's. Commenting on GitLab from the diff was only tried on a fake GitLab.
- Phase 3, where things are: the frame `modules/tickets/web/ui/frame.js` and `state/frame-store.js`; state and next step `server/domain/wb_next_step.py`, kept fresh by
  `wb_my_tickets.py`; the diff and comments in the review part, `web/*/review-*.js`. Who waits for an answer is one rule (`to_answer`), for the counter and for My tickets.
- Trying the page without GitLab: `tests/ticket_page.py`, `tests/my_tickets_page.py` and `tests/review_page.py` serve made-up tickets, take pictures at a size, and press real keys.
- 4b: the part `modules/tickets/parts/merge-request`; one blocker count for every screen in `server/lib/wb_merge_checks.py`. Merging, auto-merge and its cancel were tried on the fork; asking again wasn't. Its spec's "As built" part lists where it differs.
- 5: the part `modules/tickets/parts/git`; one git action at a time per clone (`server/lib/wb_git_turn.py`); core's `folder.busy`. Its rules got sharper while fixing the review: `specs/git.md`.
- Public buttons that change under the pointer ignore a press for a moment (0.6 to 0.7 s), and layouts are built so they don't move. Keep to that in new screens.
- 6: conflicts, abort, undo commit, discard, stash in the git part; `specs/git.md` rules 10-16 say what was sharpened. 7: the `devices` module and `modules/tickets/parts/run` (namespace `WB.tickets.runApp`); shared `server/lib/wb_runs.py`, core `web/log-view.js`. Real devices, flutter and dotnet were only stand-ins in tests.
- Open: git's `useSettled` (`parts/git/web/ui/git-menu.js`) arms buttons from 0 instead of when they appear; fixing it needs the git and merge-request page tests to wait 0.7 s before pressing.
- Every phase so far had two independent bug reviews (server, page) after it was built, finding 7-24 real bugs each: keep doing that.
- 8: `modules/tickets/parts/tasks` (Claude's and the old page's task runs go through it); core's `require_quiet(act=)` asks `folder.busy`. 9: the pipelines screen in `modules/pipelines`; one reply's changes from snapshots under `refs/workbench/replies/` (`parts/review/server/wb_review_replies.py`, a shadow index per git folder, untracked files over 5 MB left out).
- Measured in the test world (phase 9): ★ jobs 3 and 16 are faster on the new page; job 5 (resolve Claude's answer, 4 presses against 1: threads are at their lines) and job 8 (commit and push, about 1.8 s against 1.15 s: the server checks the folder before pushing) are slower by design. The user decides.
- Tried only against stand-ins: real devices, flutter and dotnet; GitLab's deploy detection, `include_retried`, rereview. The Dashboard still works out its own stages (`my-tickets.md`, rule 9).
- 4a, where things are: the ticket's text in `server/wb_ticket_text.py` (its rules `domain/wb_description*.py`, `wb_ticket_save.py`) and `web/state/ticket-text.js`; starting in
  `server/wb_starts.py` (steps and undo in `domain/wb_start_*.py`) and `web/state/start-store.js`. Their made-up pages: `tests/ticket_text_page.py` and `tests/start_page.py`.
- A message goes only to the chat it was written in (`panel.here()` in `web/chat.js`); if you've left for another ticket before there is a chat, it goes back in its box.
- GitLab opens an MR on a branch without commits, but says `has_conflicts` until some seconds after the first commit: `server/lib/wb_mr_conflicts.py`.
- GitLab is 19.6, the free edition. It can't refuse a save over a newer text, so Workbench reads just before it writes. Nothing of phases 3 and 4a has written to the real GitLab yet, and the new draft prompts were never tried with the real Claude.
- Private comments Claude answered stay open until the user resolves them, on the old page too.
- Work in a git worktree outside the main checkout while files move: the user's running page reads the main checkout.
- All specs were checked against each other on 2026-12-10. If two still disagree: `states.md` for states, `design.md` for the rest.

## Waiting for the user

- Nothing.

Answered on 2026-12-10, and in the specs: staging builds are made on the user's Mac, so GitLab can't tell · env files and the signing key are copied into worktrees · an MR without a reviewer may be merged
where GitLab allows it · tests on GitLab only in the Syncfusion fork, by the rules in `plan.md`.

Smaller defaults, taken unless the user says otherwise: testing finds a problem → stays Merged until new work · a plain MR comment waits for an answer · "Waiting for Tom" for a colleague's MR ·
narrow ticket tab with a one-line title · kept copies last 30 days · pull puts unpushed commits on top · clean-up deletes the local branch only when proven merged · one app per ticket · restarting Workbench
doesn't ask about running apps · Claude never replaces another ticket's app, and never runs public or production tasks · Profile builds ask like Prod · one folder for collected builds · no native Android in Run · no screenshots of This Mac.
