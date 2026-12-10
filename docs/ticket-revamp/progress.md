# Ticket revamp: where we are

Read this first; `plan.md` says what else. Keep it short: replace what's out of date instead of adding to it.

**Now:** phases 0 to 3 and 4a (the ticket screen, starting a ticket) are on main. The new page is behind a switch ("Try the new page" in the old one's bar; "Old page" in My tickets' footer goes back). 4b is being built.
**Next:** phase 5, once 4b is right.

| Phase | State |
|---|---|
| 0 Clear the ground | done |
| 1 Foundations | done |
| 2 The diff, right | done |
| 3 The new page (a, b, c, d) | done |
| 4 Ticket, merge request, starting | 4a done, 4b under way |
| 5 Git, everyday | not started |
| 6 Git, the rest | not started |
| 7 Run and devices | not started |
| 8 Tasks | not started |
| 9 Pipelines and clean-up | not started |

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
- Still the old screens inside the new frame: merge request, Git, Run, Tasks, Pipelines. The Dashboard still works out its own stages (`my-tickets.md`, rule 9).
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
