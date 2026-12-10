# Ticket revamp: where we are

Read this first; `plan.md` says what else. Keep it short: replace what's out of date instead of adding to it.

**Now:** designed and planned (2026-12-10). Nothing is built or committed. Waiting for the user's "go".
**Next:** phase 0.

| Phase | State |
|---|---|
| 0 Clear the ground | not started |
| 1 Foundations | not started |
| 2 The diff, right | not started |
| 3 The new page (a, b, c, d) | not started |
| 4 Ticket, merge request, starting | not started |
| 5 Git, everyday | not started |
| 6 Git, the rest | not started |
| 7 Run and devices | not started |
| 8 Tasks | not started |
| 9 Pipelines and clean-up | not started |

## For whoever picks this up

- Before phase 0, the uncommitted files outside `docs/ticket-revamp/` are the user's earlier work, not the revamp's.
- All specs were checked against each other on 2026-12-10. If two still disagree: `states.md` for states, `design.md` for the rest.

## Waiting for the user

- Go.

Answered on 2026-12-10, and in the specs: staging builds are made on the user's Mac, so GitLab can't tell · env files and the signing key are copied into worktrees · an MR without a reviewer may be merged
where GitLab allows it · tests on GitLab only in the Syncfusion fork, by the rules in `plan.md`.

Smaller defaults, taken unless the user says otherwise: testing finds a problem → stays Merged until new work · a plain MR comment waits for an answer · "Waiting for Tom" for a colleague's MR ·
narrow ticket tab with a one-line title · kept copies last 30 days · pull puts unpushed commits on top · clean-up deletes the local branch only when proven merged · one app per ticket · restarting Workbench
doesn't ask about running apps · Claude never replaces another ticket's app, and never runs public or production tasks · Profile builds ask like Prod · one folder for collected builds · no native Android in Run · no screenshots of This Mac.
