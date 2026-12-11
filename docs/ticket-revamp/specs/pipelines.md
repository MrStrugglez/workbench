# Spec: Pipelines, and the job log

The branch's pipelines as GitLab draws them. Most of it exists. The `pipelines` module stays its own and fills the ticket's slots. Phase 9; until then the old tab shows.

## Looks like

| State | Mockup | Picture |
|---|---|---|
| Failed | `panel-pipelines.html#failed` | [picture](../screens/pipelines-failed.jpg) |
| Running | `#running` | [picture](../screens/pipelines-running.jpg) |
| Passed, a manual job waits | `#passed` | [picture](../screens/pipelines-passed.jpg) |
| None yet | `#none` | [picture](../screens/pipelines-none.jpg) |
| An earlier one | `#one` | [picture](../screens/pipelines-one.jpg) |
| Run a pipeline | `#run` | [picture](../screens/pipelines-run.jpg) |
| Run a manual job | `#play` | [picture](../screens/pipelines-play.jpg) |
| Log of a failed job | `panel-job-log.html#failed` | [picture](../screens/pipelines-log-failed.jpg) |
| Log of a running job | `#running` | [picture](../screens/pipelines-log-running.jpg) |
| Log of a passed job | `#passed` | [picture](../screens/pipelines-log-passed.jpg) |
| Log of a worktree's setup | `#setup` | [picture](../screens/pipelines-log-setup.jpg) |

The newest pipeline in full, then "Earlier on this branch", by day. The log opens in the side panel, over the chat.

## Shows

| Fact | From |
|---|---|
| The branch's pipelines | GitLab: those of the branch and of its merge request (`refs/merge-requests/177/head`), newest 12 |
| State, commit, title, who, when, how long | GitLab. "pushed it" when the source is a push, "started it" when by hand, else "merge request", "schedule" |
| Stages, jobs, job times | GitLab, GraphQL and REST, as today |
| "2 of 4 stages done" | counted from the stages (rule 2) |
| "about 7m left" | rule 3. Not there when it can't be known |
| Why it failed | the first failing test, else the first error line of the log, else GitLab's reason in plain words |
| "1 newer commit isn't pushed" | Git's shared "to push". Only on the newest pipeline |
| Log | GitLab's job trace, asked for from where it left off |
| Setup's log | `workbench-setup.log` in the worktree's git folder |

**Shared with the rest of the page:** the newest pipeline's state, its stages, its failed job and reason. Used by the Pipelines tab, the merge request's box and the next step. One resource, so they can't differ.

Asked again every 5 seconds while one runs, else every 60; a running job's log every 3. Only while it's on screen; after a push at once.

## Does

| Control | What it calls | Off or asks | Then |
|---|---|---|---|
| A job | opens its log | a job that hasn't run has none: "deploy-staging hasn't run, so it has no log" | focus in the panel; closing it returns to the job |
| Show the log | the failed job's log, at its error | | |
| 💪 | tells the ticket's chat the job, stage, pipeline, reason and the end of the log: find out why; fix it if the cause is in this branch; if it's flaky or the runner, say so instead. Don't commit or push | Claude is working; the branch isn't checked out | the panel closes, the chat shows |
| Retry failed | `POST …/pipelines/:id/retry` | asks if a failed job deploys (rule 4) | "Retrying" |
| Retry (a job) | `POST …/jobs/:id/retry` | same | |
| Cancel; a job's Cancel | `POST …/pipelines/:id/cancel`; `…/jobs/:id/cancel` | asks if a running job deploys | "Cancelled" |
| ▶ on a manual job | **always asks**, naming the job, with variables; `POST …/jobs/:id/play` | | "Started deploy-staging" |
| Watch | a Mac notification when it ends. Pipelines you start here, and those of your pushes, are watched already: then it reads "Watching" | finished | |
| Run pipeline | asks, with variables; `POST …/pipeline?ref=<branch>` | the branch isn't on GitLab: "Push the branch first" | it's the newest one at once, and watched |
| An earlier pipeline | shows it in full, in place. `Esc` or "This branch's pipelines" goes back | | the same scroll, focus on its row |
| Go to Git; #84757 | Git; GitLab | | |

In the log:

| Control | What it does |
|---|---|
| A section, `Enter` or `Space` | folds or opens it |
| Go to error | opens its section, with the line in the middle |
| Find | as you type; `Enter` next, `⇧Enter` previous, "2/7"; opens folded sections with a hit |
| Copy | the whole log, without colour codes |
| Retry or Cancel, 💪 | as above. For setup: "Run again" runs the setup command |
| `Esc` | clears Find, then closes the panel |

Dialogs open with focus on the first variable, or on Cancel when the job deploys. No single key starts, retries or cancels anything.

## Rules

1. **The newest** is the one made last, of the branch's and the merge request's together. A push that started both shows both; the tab follows the merge request's, since that's the one GitLab wants passed.
2. **A stage's state,** first that's true of its jobs: failed · running · pending · preparing · waiting for a resource · waiting · manual · scheduled · canceled · passed · skipped (today's `STATUS_ORDER`).
   A failed job that's allowed to fail counts as passed, and has "allowed to fail" on it.
3. **Time left:** the median duration of the branch's last five passed pipelines, or the base's when there are fewer than two, minus the time so far. Under a minute or over: "nearly done". With none to compare: nothing.
4. **A job deploys** when GitLab gives it an environment, or it's a manual job, also after it was started. Starting, retrying or cancelling one asks first.
5. A finished pipeline can run again (retry), so it isn't kept as final for longer than a minute while it's on screen.
6. Variable names: letters, digits and `_`, not starting with a digit. Empty rows are ignored. Values are never stored or logged by Workbench.
7. **Which line is the error:** in the last section that has one, its first line that says error outright ("Error:", an exception, a failing test); else the same for one that only sounds wrong
   ("could not", "denied"); else the script's last line. Runner preparation, clean-up and "Job failed" never count. Today this is in the page (`job-log.js`); it moves to the server, since the reason is shown in four places.
8. The log opens at the error when it failed, at the end when it runs, else at the top. It follows the end only while you're at the end. The runner's own sections start folded; yours and the failing one are open.
9. Lines added while you read change neither your place, your selection, nor what you folded.
10. A long log loads its last part first (1.5 million characters) and says "The start isn't shown", with the GitLab link.
11. A merged ticket shows its last pipelines. Run pipeline is gone if the branch is.

## When it goes wrong

| What | Says |
|---|---|
| GitLab can't be reached | the last known pipelines, dimmed, with their time; buttons that change something are off |
| No CI in the project | "This project has no pipelines." No button |
| The branch isn't on GitLab | "No pipeline yet. One starts when you push the branch." Go to Git |
| Pushed, none started | the same, with Run pipeline |
| GitLab refuses the run | its own words ("no stages / jobs for this pipeline") in the dialog; the variables stay |
| Not allowed to play or retry | "You can't run deploy-staging. Ask a maintainer." |
| The job changed meanwhile (someone else pressed Play) | the pipeline is read again: "It's already running" |
| The log was erased or is empty | "GitLab no longer has this log" / "Nothing yet" |
| The log stops coming | what's there stays: "Stopped updating", Try again |

Nothing here can lose work on this Mac. A deploy can't be taken back, hence rule 4. Its tests: play, retry and cancel of a job with an environment each make no call before the answer; pressing twice makes one.

## Already there / new

| There | Where (`modules/pipelines/`) |
|---|---|
| The branch's pipelines, one, a job, its log, failing tests | `server/wb_pipelines.py`: `branch`, `one`, `job`, `log`, `failed` |
| Run, retry, cancel, play, variables checked | `wb_pipelines.run`, `act`; `server/wb_ci_gitlab.py`: `run`, `act`, `variables`, `stage_status` |
| Watching, and looking at once after a push | `server/wb_ci_watch.py`; `wb_pipelines.watch`, `pushed` (`ticket.pushed`) |
| Handing a failure over | `wb_pipelines.ask`, `server/wb_ci_ask.py`: `message` |
| The log in parts | `server/wb_ci_log.py`: `Logs.since`, `excerpt` |
| Head, callout, graph, stages, jobs | `web/pipeline-graph.js`; chips: `Stagebar` in `pipeline-parts.js`, which moves to core |
| Dialogs | `web/pipeline-run.js`: `open`, `playWith` |
| The log panel | `web/job-drawer.js`, `job-head.js`, `job-log.js`. Also has failing tests, artifacts, fold all and raw: keep them |
| How often it asks | `web/pipeline-store.js` |

**New:**

- `ticket.panels` in place of `ticket.tabs` and `ticket.header` (`web/pipeline-tab.js`).
- Earlier pipelines as rows instead of chips. `wb_ci_gitlab.for_ref` gives no stages, title, person or duration: ask GraphQL by `ref` with `LIST_FIELDS`, as the branch health query does, and for the merge request's own pipelines too.
- Why an earlier one failed: only for failed ones on screen, one request each, then kept: a finished job's log doesn't change.
- Whether a job deploys: today's job has no environment. To check: GraphQL's job fields (`manualJob`, an environment), else the project's deployments.
- Time left; "newer commit isn't pushed"; asking before a deploy is retried or cancelled.
- The log panel for a worktree's setup, which is a file, not a GitLab job, and has no sections: one, named after the command.

## Mockup only

Don't copy:

- "This puts the branch's build on staging, where others use it" is written for one job. Say "Runs the manual job deploy-staging (stage deploy)", and "It deploys to staging" when GitLab names that environment.
- Run pipeline and Run job are green. Others see what they start, so they're the public button: purple, with a globe.
- Retry on a passed deploy runs at once, and Cancel never asks: rule 4.
- None yet offers only Git, also when the branch is already pushed.
- Each command is a section of its own there. Real logs have one section for the whole script, unless the project marks more.
- One variable row; the app adds more, as today.
- Everyone is "You", the first failed job is the only one named (with more: "2 jobs failed", one line each), and all times are invented.
- A stage with a canceled and a manual job shows canceled there; the app's order is rule 2.
- Stages are joined as if each waits for the one before. Jobs with `needs` don't; keep drawing stages, as today.

Nothing is open for the user.

## As built (phase 9)

- Server: the rules are `server/domain/wb_ci_rules.py` (rules 1–4, why a job failed) and `wb_ci_error.py` (rule 7, the first error line, from
  `wb_ci_log.sectioned_lines`); the ticket's reads are `server/wb_ci_ticket.py` (`branch`: rows from GraphQL by `ref` and the merge request's own
  pipelines, newest 12; `full`: who, progress, time left, the failed jobs with why; `about_job`; `why` for an earlier row). New route
  `GET /api/pipelines/why`. Finished pipelines are kept 60 s (rule 5).
- Whether a job deploys: an environment from the project's deployments changed since the pipeline was made (REST, `updated_after`, paged), or
  `manualJob` from GraphQL. When GitLab can't say, it isn't kept and every job of that pipeline asks first ("GitLab couldn't say whether it deploys").
  Only tried against the fake GitLab in `tests/offline/fake_pipelines.py`; not yet against a real one.
- The head's Retry failed and Cancel act on the whole pipeline; when a job among them deploys, the question names it. An earlier pipeline is read
  like the newest (`/branch?id=`), so its deploys ask too, and it's asked again after a write and once a minute after it ended.
- A write isn't done until what's on screen has been asked again: its button stays busy meanwhile. After any write nothing of that project's
  jobs and logs is kept. Stages keep their place when a job is retried (ordered by each stage's first try, `include_retried`).
- Page: `web/state/ci-ticket.js` (`WB.pipelines.ticket`: writes one at a time per project, the 650 ms guard), `web/ui/ci-*.js` (screen, head,
  graph, earlier rows, asks, log panel), `web/ui/pipeline-panel.js` (the tab), `web/pipelines-ticket.css`. The old page's Pipeline tab
  (`web/pipeline-tab.js`) stays until the old page goes.
- Differs from above:
  - The log panel's "Go to error" still finds the error with `job-log.js`'s own patterns; the server's rule 7 gives the panel's "First error" box and
    the reason under a failed job. The same patterns, so they agree.
  - Each line of the log keeps the old sparkle for Ask Claude; the panel's First error has the arm.
  - Cancel is the public outline button (purple border), not a filled one: it stops others' work, but isn't a run.
  - The log panel for a worktree's setup isn't built: the setup log still opens where it did.
  - Ask Claude about a failure adds "Don't commit or push." when the page asks hands off.
