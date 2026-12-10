# Ticket revamp: the architecture

Clean Architecture, cut to what pays off here. The names match the user's Flutter app (domain, data, presentation), so one way of
thinking covers both. Phase 1 builds this and moves it into `docs/modules.md`, which is then the one place it's written.

## Three decisions

1. **Clean Architecture: yes, the dependency rule, without the ceremony.** Rules know nothing of git, GitLab, files or the page. No
   interfaces, no dependency container, no mapping between three versions of the same object.
2. **The page from scratch, the engine kept.** The ticket page's frame and screens are written new, beside the old page. What has
   proved itself is moved into the layers, with its tests: git and GitLab calls, carrying a review over a merged-in develop, the
   review rounds, the diff rows and word diff, the app runner, the launch.json and tasks.json readers. Saved data keeps its format.
3. **Tickets gets parts.** Features that only exist on a ticket live inside `modules/tickets/parts/`.

## Parts

A part is an ordinary module that lives in its parent's folder, so it keeps its own switch, tests and failure isolation, and there's no
second system to learn. `modules/tickets/parts/git/` is the module `tickets-git`. It always needs its parent. Settings shows it
under Tickets.

| Where | What | Comes from |
|---|---|---|
| `tickets` | The frame, My tickets, states and next step, the ticket screen, starting, the ticket's chat, tokens | tickets, rewritten page |
| `tickets/parts/review` | The centre: tree, diff, map, threads, all comments | code-review |
| `tickets/parts/merge-request` | The merge request screen: approvals, blockers, reviewers, merging | mr-health, MR parts of tickets |
| `tickets/parts/git` | The Git screen | git parts of tickets, mostly new |
| `tickets/parts/run` | Run and the app's log | app-run |
| `tickets/parts/tasks` | Tasks and their log per step | app-run's tasks, mostly new |

**Not parts**, because something other than a ticket uses them: `pipelines` (its rail view, packages, general), `devices` (new: the Mac's
devices, whatever the ticket), `worktrees` (loose work), `board`, `dashboard`, `repos`. Pipelines and devices add their screens to the
ticket through its slots.

- The parent never names its parts; it offers slots. A part reaches a sibling only through `needs` or `fills`, as modules do now.
- What two parts both need goes down a level, never sideways. Each part must work with its siblings turned off:

| Goes to | What | Because |
|---|---|---|
| `server/lib` | `wb_runs.py`: one command with its log, its facts on disk, stopping, tidying up | Run and Tasks |
| `server/lib` | the `tasks.json` reader; finding the error in a build's output | Run needs both for `preLaunchTask` |
| core's page | chips, side panel, GitLab link, public button, Gloop's buttons; reading and drawing log lines | every screen; both logs |

- Claude's way in (`wb_run_agent.py`) splits: Run and Tasks each have their route and tell the chat about their own.

### The ticket's slots

| Slot | Side | A fill gives |
|---|---|---|
| `ticket.panels` | page | `{ id, order, widget, screen }`: a top-bar tab and the screen it opens |
| `ticket.centre` | page | the centre once the ticket has changes; without one, the ticket's text |
| `ticket.facts` | server | `(tickets) → {ticket: facts}`: plain facts for the state and next step (files to review, uncommitted, to push). What GitLab knows, tickets asks itself |
| `ticket.context`, `ticket.pushed` | server | as today |

Slots of others that the parts use:

| Slot | Offered by | A fill gives |
|---|---|---|
| `folder.busy` | core, asked by `require_quiet` | `(folder) → what runs there, and which git acts it refuses`. Filled by Run and Tasks, so Git and worktrees needn't know them |
| `devices.users`, `devices.release`, `devices.shot` | devices | who uses a device, stop it, keep its screenshot. Filled by Run |

`ticket.top`, `ticket.header`, `ticket.band` and `ticket.tabs` go with the old page.

## Layers

```
modules/tickets/parts/git/
  module.json
  server/
    domain/    rules and use cases: what may happen, in what order, what it means
    data/      git, GitLab, files on disk, processes
    api.py     routes, slots, the service: passes data/ into domain/ and answers
  web/
    domain/    page-only logic: diff rows, word diff, reading a log line
    state/     resources, shared signals, actions: the only place that calls the server
    ui/        components: draw state, call actions
  tests/
```

| Layer | May use | Never |
|---|---|---|
| `server/domain` | its own domain, plain Python | git, GitLab, files, subprocess, `app`, its own `data/` |
| `server/data` | `server/lib`, its domain's plain values | `app`, deciding anything the user would call a rule |
| `server/api.py` | both | rules of its own |
| `web/domain` | plain JavaScript | the DOM, `WB.api`, components |
| `web/state` | `WB.resource`, `WB.api`, web/domain | components, HTML |
| `web/ui` | web/state, web/domain, `WB.ui`, shared components | `WB.api`, `WB.resource` |

- **A use case is a function that is handed what it uses**: `push(git, gitlab, branch)`. Tests hand it fakes; nothing is patched.
- **A rule is written once, on the server.** The page shows the state, the next step and what blocks a merge; it never works them out.
- An empty layer has no folder. One job per file, about 300 lines at most.
- Other modules keep their shape until someone has a reason to work in them.

`tests/test_layers.py` reads the code and fails on a broken rule, as `test_boundaries.py` does for modules.

## Does this mean fewer UI bugs?

Fewer, and different ones for each piece:

| Bug | What prevents it |
|---|---|
| Lost text or scroll, flicker, stale or double-sent data | the state standard (`docs/state.md`), already in place |
| Two places disagreeing about a ticket | one rule, one resource, on the server |
| Wrong diff, state or next step | domain tests on plain values: fast, and no GitLab needed |
| One broken screen taking the page down | parts and their error boundaries |
| Cut-off text, wrong sizes, awkward clicks | **nothing above.** Page checks at 1280 and 1512, and the user trying each phase |

## What the loader needs (phase 1)

- Find `modules/*/parts/*/module.json`. The name must be `<parent>-<folder>`; the parent is an implied need.
- Look a module's folder up instead of joining it from its name (`wb_modules.py`, the boundary, module and state tests, `wb_control.py`).
- Check that files in the layer folders are listed in module.json, not only the top level.
- **Renaming a module must not endanger its data.** Today `left_behind()` would list `data/reviews` under the old name
  `code-review`, with Move to Trash beside it. A path claimed by any installed module is never left behind. Test this first.
- A renamed module keeps its old data folder: `tickets-run` goes on using `data/modules/app-run/`. Nothing in `data/` is moved.
- A module the user turned off stays off under its new name (`modulesOff`).
