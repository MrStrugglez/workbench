# Pipelines & Packages: the plan

Agreed 2026-12-07. Each phase is built in its own chat, from this file; tick a phase off here when it's done.

## Principles
1. Start from the work: the pipeline you care about is the ticket's. Ticket → pipeline → job → log in one click each.
2. Show the failure, not the log: a failed job opens on its failing tests and its first error line; the rest is folded.
3. Claude is the fixer: an **Ask Claude** button beside each failing test and the first error line (plus "Ask Claude why
   this failed" in the job's header when no error was found). It sends to the ticket's chat at once; a pipeline with no
   ticket starts a general Chat. Never automatic.
4. Calm: the rail badge counts only *your* red MR pipelines; polling only while you look or something runs.

## Modules
- `pipelines` (needs repos; fills tickets, general): the Pipelines view (rail, Watch group), a Pipeline tab on
  tickets, the ticket header's pipeline pill opens that tab, the rail badge.
- `packages` (needs repos, pipelines): its own Packages view (rail, Watch group), on the Pipelines view's projects.

GitLab is reached only through `wb_gitlab.api`, `api_json`, `graphql` and `glab` from the module's own server files.
Pipelines list: one GraphQL query for every cloned project (aliases p0, p1, …). Details, jobs, logs, test reports and
actions: REST. Logs: the server fetches the whole trace and sends the page only what's new (`from` = characters
already shown). Runners from 17+ prefix each line with `<time> <stream><O|E><+| >` ('+' continues the previous line;
E is stderr, a good hint for the error line).

## Phases
1. **Ticket loop and the view** — Pipeline tab (latest pipeline's stages and jobs, earlier runs on the branch as
   dots), job drawer (live log with folded sections, colours, find, jump to error; failing tests from the test report;
   artifacts), retry / cancel / play, the pill opening the tab, Ask Claude at errors, rail badge; Pipelines view
   listing every pipeline in your cloned projects (All | Mine, project picker), opening the same pipeline page.
2. **Overview** — default-branch health strip per project (last 10 runs on the default branch as dots, "red since 2h
   · since <who>'s <sha>"), Run pipeline (ref + variables), play manual jobs with variables, watch a pipeline and get a
   Mac notification when it ends (pipelines you push from Workbench are watched by themselves; `data/modules/pipelines/watched.json`).
3. **Packages** — the `packages` module: package registry per project (type, latest version, published when and by
   which pipeline; versions, files, sizes, download, copy install snippet), container registry (repositories → tags,
   size, age, digest, copy `docker pull`), delete a version or tag behind a confirmation naming exactly what goes.
4. **Environments** — what's deployed where (environments, their last deployment, who, which commit, how long ago),
   with the manual deploy job's Play button and a link to the environment's URL.

## Status
- [x] Phase 1 (2026-12-07)
- [x] Phase 2 (2026-12-07)
- [x] Phase 3 (2026-12-07)
- [x] Phase 4 (2026-12-07, as a tab of the Pipelines view) — removed 2026-12-07: only one project used environments.
- [x] Redesign (2026-12-07): one project at a time from a remembered toolbar dropdown (like the Board) shared by the
  Pipelines, Packages and Environments tabs; default-branch health card with run bars, running-now cards, recent runs
  by day; pipeline page as a connected stage graph with a failure callout; restyled job drawer and log.
- [x] 2026-12-07: Environments removed; Packages moved out to its own rail view (the `pipelines.sections` slot went
  with them); both list the Board's projects (tickets assigned to you + clones GitLab still has), not only clones.
