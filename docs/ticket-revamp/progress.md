# Ticket revamp: where we are

Read this first; `plan.md` says what else. Keep it short: replace what's out of date instead of adding to it.

**Now:** phases 0 to 2 are done (the user's go of 2026-12-10 covered those) and on main. The user tries the diff.
**Next:** phase 3a, in a new chat, once the user says the diff is right.

| Phase | State |
|---|---|
| 0 Clear the ground | done |
| 1 Foundations | done |
| 2 The diff, right | done: needs a Restart |
| 3 The new page (a, b, c, d) | not started |
| 4 Ticket, merge request, starting | not started |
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
- Work in a git worktree outside the main checkout while files move: the user's running page reads the main checkout.
- All specs were checked against each other on 2026-12-10. If two still disagree: `states.md` for states, `design.md` for the rest.

## Waiting for the user

- Is the diff right? Then go for phase 3.

Answered on 2026-12-10, and in the specs: staging builds are made on the user's Mac, so GitLab can't tell · env files and the signing key are copied into worktrees · an MR without a reviewer may be merged
where GitLab allows it · tests on GitLab only in the Syncfusion fork, by the rules in `plan.md`.

Smaller defaults, taken unless the user says otherwise: testing finds a problem → stays Merged until new work · a plain MR comment waits for an answer · "Waiting for Tom" for a colleague's MR ·
narrow ticket tab with a one-line title · kept copies last 30 days · pull puts unpushed commits on top · clean-up deletes the local branch only when proven merged · one app per ticket · restarting Workbench
doesn't ask about running apps · Claude never replaces another ticket's app, and never runs public or production tasks · Profile builds ask like Prod · one folder for collected builds · no native Android in Run · no screenshots of This Mac.
