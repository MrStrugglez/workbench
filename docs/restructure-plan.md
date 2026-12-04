# Restructure plan: a small core plus modules

Written 2026-12-04. Built phase by phase: see Progress (section 8).

The goal: every feature is a module you can turn off, or remove completely, while the rest of Workbench keeps working.
The core is the app shell (server, routing, page frame, sidebar, dialogs, look and feel, settings frame), the chat
engine and the Workbench chat. Everything else is a module.

The rule that holds it together: **core never names a module, and a module only names the modules it says it needs.**
Every place where one part reaches into another today becomes a named *slot*: the owner of the place offers it, and
modules fill it.

---

## 1. What exists today

### Server (server/, 1 process, Python 3.9, standard library)

| File | Job | Imports (wb_*) | Used by |
|---|---|---|---|
| workbench.py (1666 lines) | HTTP handler, request guard, static files, **the App** (config, repos, worktrees, ticket workspace, start/switch/commit/push/MR, reviews, GitLab threads, testing steps, board, agents, dashboard, chat_file, scopes) and ~90 routes in one if/elif chain | almost all | – |
| wb_shared | errors, ticket ids, Claude CLI, one-shot drafts | – | workbench, lessons, branch |
| wb_chats | the chat engine (`claude -p`, events, permissions) | scopes | workbench |
| wb_scopes | kinds of chat and what each is told | control, general, reviews | chats, workbench |
| wb_images | pasted images | – | workbench |
| wb_control | control centre, Workbench chat's prompt, tests, syntax check, rebuild | – | scopes, workbench (FEATURE_MODULES) |
| wb_general | general chat folder and prompt | – | scopes, workbench |
| wb_git | git helpers | – | compare, context, loose, branch, worktrees, workbench |
| wb_gitlab | glab: tickets, MRs, boards, uploads | – | context, flow, loose, lessons, workbench |
| wb_setup | GitLab host detection, setup checklist | – | workbench |
| wb_worktrees | ticket worktrees | git | loose, workbench |
| wb_compare | Changes tab diff | git | branch, context, workbench |
| wb_reviews | local reviews, Claude's replies read back | – | scopes, lessons, workbench (`on_assistant_text`) |
| wb_testing | testing steps prompt and section | – | workbench |
| wb_skills | skills for a ticket chat | – | workbench |
| wb_context | related context for a ticket chat | compare, git, gitlab | workbench (`ticket_context`) |
| wb_agents | every agent, from Claude Code's logs | – | usage, office, trace, ticket_cost, workbench |
| wb_trace | one agent's trace; reading files from logs | agents | workbench (agents view **and** core `chat_file`) |
| wb_usage | token usage | agents | ticket_cost, workbench (dashboard) |
| wb_office | the Office's feed | agents | workbench |
| wb_branch | branch health | compare, git | FEATURE_MODULES |
| wb_lessons | review lessons | gitlab, reviews | FEATURE_MODULES |
| wb_loose | Loose ends | git, gitlab, worktrees | FEATURE_MODULES |
| wb_flow | Board card age | gitlab | FEATURE_MODULES |
| wb_ticket_cost | Claude's cost per ticket | agents, usage | FEATURE_MODULES |
| wb_search | chat search for the palette | – | FEATURE_MODULES, mentions |
| wb_mentions | @ mentions | search | FEATURE_MODULES, workbench (`deliver`) |

`FEATURE_MODULES` already gives 8 files their own `routes(app)`. The other ~80 routes still live in workbench.py and
call App methods.

### Page (web/, plain JS, one `WB` namespace, 37 scripts listed by hand in index.html)

| Script | Job | Reaches into (other than app.js helpers) |
|---|---|---|
| app.js | WB, api, helpers, dialogs, toasts, panels, splitters, `#t/` routing, `CHAT_PLACES` (names `workbench` and `general`) | ticket list ids in SIZES |
| views.js | views by #hash | hard-coded TITLES, `t/` and `agents/` prefixes, "tickets stays mounted" |
| rail.js | sidebar badges | knows dashboard, chat, agents, tickets, loose |
| index.html | the frame | hard-codes every rail link, every view pane, the Tickets layout, the chat panel inside it, `for-tickets` header buttons, every script, every icon |
| chat.js | chat panel | `selectedTicket`, `reloadWorkspace`, `runWorkspaceAction`, `WB.mentions`, `WB.images`, scope chip |
| questions.js, scope.js, images.js, viewer.js, file-links.js, dropdown.js, menu.js, gloop.js, highlight.js | shared UI | – |
| tickets.js | ticket list; **also polls `/api/chats` and emits `chats-loaded`** that rail, dashboard and popups rely on | – |
| workspace.js | ticket header, tabs, actions | `WB.flow`, `testingSteps`, `closeTicket`, `mentions`; ad-hoc slots `[data-branch-slot]`, `[data-ticket-cost]` |
| changes.js, compare.js, diff-view.js, diff-matches.js, threads.js, review.js | Changes and Review tabs | `WB.lessons` (review.js) |
| ticket-writes.js | new ticket, close, testing steps | – |
| boards.js + flow.js | Board, card age | `newTicket`, `closeTicket`, `labelChip`, `WB.flow` |
| dashboard.js | Dashboard | `chatBadge`, `mrBadge`, `reviewBadge`, `ticketPlaceIcon` (tickets.js), `WB.flow` |
| agents.js, agent-map.js | Agents view | – |
| office.js + web/office/ | Office | – |
| general.js | general Chat view | – |
| workbench.js | control centre | – |
| loose.js | Loose ends | `reloadProjects` |
| branch.js | branch health chip | `[data-branch-slot]` |
| lessons.js | lessons line and dialog | `[data-lessons-line]` |
| popups.js | pop-ups; **also sets the Dock badge** | – |
| palette.js | ⌘K palette | `newTicket`, `openSettings`, clicks `#chat-new`, reads `.rail a` |
| mentions.js | @ menu | `WB.palette` |
| settings.js | Settings: Notifications, Chats, Repos | `WB.popups`, scope texts, general folder, repos, worktrees |

### Styles

workbench.css (2354 lines): tokens at the top, then shared parts and the Tickets page mixed together up to ~line 1050,
then a section per feature from "Dashboard" on. Some feature sections reuse another's classes (Loose ends uses the
Dashboard's cards).

### Data (data/)

config.json (keys: roots, repos, gitlabHost, generalFolder, scopeTexts, worktreeSetup, hiddenAgents, …), chats/,
images/, reviews/, lessons.json, lent.json, started-from.json, server.log, server.pid, and **inbox.json, left behind
by the Inbox that was cut.**

### Tests (tests/)

Unit tests for agents, compare, control, git, reviews, scopes, testing, trace, usage, and the request guard (which
already runs the real handler on a free port with a stand-in App). Nothing boots the whole App, nothing checks the
page, and nothing checks boundaries.

### The couplings that matter

1. **workbench.py** names every feature: imports, App methods, the route chain, `on_assistant_text` (reviews),
   `deliver` (mentions), `ticket_context` (context), `chat_file` (repos + trace), `dashboard`/`agents` (tickets, repos).
2. **index.html** names every view, script, icon and header button.
3. **The chat panel lives inside the Tickets layout**; other views borrow it. chat.js calls into the ticket workspace.
4. **Chat polling lives in tickets.js** (`chats-loaded`), so the sidebar badges, Dashboard and pop-ups depend on
   Tickets. The **Dock badge lives in popups.js**.
5. **wb_scopes** imports reviews, general and control to build each scope's prompt.
6. **`WB.emit` has no error guard**: one listener that throws stops every listener after it. With modules this turns
   one broken module into a broken app.
7. Settings sections are hard-coded and reach into popups, general, repos and worktrees.

---

## 2. The proposed split

### Core

**Server:** `workbench.py` (start, guard, static, the route table, the module loader), `wb_app.py` (the core App:
data folder, config, chats, images, waiting prompts), `wb_modules.py` (finding, ordering and loading modules),
`wb_slots.py` (server slots), `wb_chats.py`, `wb_scopes.py` (now a registry), `wb_images.py`, `wb_control.py` (control
centre + Workbench chat), `wb_shared.py`.

**Page:** index.html (frame only), app.js (helpers, dialogs, toasts, panels), `slots.js` (new), views.js and rail.js
(both driven by the module list), chat.js, questions.js, scope.js, images.js, viewer.js, file-links.js, dropdown.js,
menu.js, gloop.js, workbench.js (control centre), settings.js (the frame plus Notifications, Chats and **Modules**).

**Moved into core from features:** polling `/api/chats` and emitting `chats-loaded`; the Dock badge (it counts
waiting prompts whether pop-ups are on or not, as already decided); `step_label`; the chat panel's own home.

### Shared libraries: `server/lib/`

Pure code with no routes, no settings, no data and no page: `wb_git`, `wb_gitlab`, `wb_setup`, `wb_agents` (log
reading), `wb_usage`, `wb_trace`. Modules import them freely. The log readers keep one shared instance per process (as
App does today), so several modules reading Claude's logs don't read them twice. Core itself only uses `wb_trace` (for
files a chat links to) and `step_label`.

On the page the shared pieces are the design tokens and shared components in `workbench.css`, plus the core scripts
above.

### Modules

| Module | Has | Needs | Fills slots of (optional) |
|---|---|---|---|
| **office** | Office view, wb_office, web/office/ | – | – |
| **popups** | pop-ups, their switch | – | core settings (Notifications row) |
| **repos** | finding clones, the GitLab server and sign-in, setup checklist, Settings → Repos, `/api/projects`, reveal, open folder | – | core (file roots for chats) |
| **worktrees** | wb_worktrees, worktree routes, lent.json, per-repo worktree setup | repos | repos (a row per repo in Settings) |
| **agents** | Agents view, map, traces, hidden agents | repos | – |
| **general** | Chat view, the `general` scope, general folder | repos | core settings (Chats row) |
| **palette** | ⌘K palette, wb_search (chat search) | – | – |
| **mentions** | @ menu, wb_mentions | palette, repos | core chat (refs on send, links in sent text) |
| **loose** | Loose ends view, wb_loose | repos, worktrees | – |
| **tickets** | ticket list, ticket page frame + Ticket tab, start/switch/commit/push/MR, skills, ticket writes (new, close, testing steps), the `ticket` scope | repos, worktrees | palette (tickets, new ticket), dashboard (failed pipelines) |
| **review** | Changes and Review tabs, compare, diff, threads, wb_compare, wb_reviews, GitLab MR threads, self-review | tickets | dashboard (Claude's questions), core chat (replies read back), ticket scope prompt |
| **context** | wb_context: related tickets/MRs in a ticket chat's prompt | tickets | – |
| **branch-health** | branch health chip | tickets | – |
| **lessons** | review lessons | review | – |
| **ticket-cost** | Claude's cost per ticket | tickets | dashboard |
| **board** | Board view, card age (the board half of today's flow.js + wb_flow) | tickets | – |
| **dashboard** | Dashboard | tickets | – |

Splitting **review** out of **tickets** is an open decision (D2); I recommend it. flow.js is split: card age goes to
board, cost goes to ticket-cost.

```
            core  (shell, chat engine, Workbench chat, settings frame, slots, lib/)
             │
  office  popups  palette ── mentions
             │                 │
            repos ─────────────┘
          ┌───┼──────────┬───────────┐
       agents general worktrees      │
                     ┌───┴───┐       │
                   loose   tickets ──┘
          ┌──────┬────────┼─────────┬───────────┬──────────┐
       review  context  branch  ticket-cost   board   dashboard
          │
       lessons
```

---

## 3. The plumbing

### 3.1 Folder layout

```
server/            core server
server/lib/        shared libraries
web/               core page (index.html, app.js, …, workbench.css = tokens + shared components + core parts)
modules/<name>/
  module.json      what the module is
  server/          its Python (one job per file, as now)
  web/             its scripts, styles and icons.svg
  tests/           its tests
docs/modules.md    how to write a module (written in the last phase)
```

### 3.2 module.json

```json
{
  "name": "board",
  "title": "Board",
  "about": "Every ticket in a project, how it's moving, and tickets to pick up.",
  "needs": ["tickets"],
  "fills": ["dashboard"],
  "server": ["server/wb_board.py", "server/wb_flow.py"],
  "scripts": ["web/boards.js", "web/board-age.js"],
  "styles": ["web/board.css"],
  "icons": "web/icons.svg",
  "views": [{ "id": "board", "label": "Board", "icon": "board", "group": "work", "order": 30,
              "title": "Board: every ticket in a project, how it's moving, and tickets to pick up" }],
  "routes": ["GET /api/boards/projects", "GET /api/boards/labels", "GET /api/boards/tickets", "POST /api/board/move",
             "POST /api/boards/take", "GET /api/flow"],
  "offers": ["board.card"],
  "data": [],
  "config": []
}
```

- `needs`: modules that must be on. `fills`: modules whose slots it fills if they're there (never required).
- `routes`, `data` and `config` are declared, so a test can check that no two modules claim the same thing, and
  Settings can say what a module keeps.
- `data`: paths inside data/ it owns. Existing files stay exactly where they are (`"reviews/"`, `"lessons.json"`);
  a new module gets `data/modules/<name>/`. Nothing in data/ is moved or rewritten by the restructure.
- `offers`: the slot names it owns, so a filler can be checked against it.

### 3.3 Finding and loading: server

`wb_modules.py`, at start-up:

1. Read every `modules/*/module.json`; skip any that's malformed (logged, shown in Settings).
2. Drop the ones turned off in config (`modulesOff: [...]`), then any whose `needs` aren't on (repeat until stable).
3. Order them so a module loads after what it needs; a cycle is an error for every module in it.
4. Import each server file under a unique name (`wbmod_board_wb_flow`) with its own folder on the path, so two
   modules can't clash. If importing or `routes(app)` raises, that module is marked failed with the error, its
   routes are not added, its dependents are dropped, and the rest of Workbench starts normally.
5. Each server file may define (all optional, extending today's `routes(app)` convention):
   - `routes(app)` → `{'GET /api/x': handler(query), 'POST /api/y': handler(body)}`
   - `fills(app)` → `{'slot name': function}`
   - `service(app)` → an object other modules reach with `app.service('repos')` (only allowed for names in `needs`;
     `app.service` checks it)
   - `stop(app)` → called when the server stops
6. The route table is the union of core's and every loaded module's; a route claimed twice stops start-up with a
   clear error (this is a bug, never a user's doing).

Modules import `wb_shared` and `server/lib/` directly; they never import core's `workbench`/`wb_app`, and never
another module's files (that goes through `app.service`).

### 3.4 Finding and loading: page

The server serves `index.html` with the module parts filled in for the modules that are on:

- `<link>` for each module's styles after workbench.css;
- each module's icons.svg symbols inside the shared `<defs>`;
- `<script>` tags in load order (core scripts first, then modules in dependency order, each in its manifest's
  order), still plain synchronous scripts, so `WB.on('ready')` keeps working as now;
- `window.WB_MODULES = [{name, title, views, …}]` for the rail, views and Settings.

Module files are served from `/m/<name>/<file>` with the same path checks as `web/`.

`WB.emit` gets a guard: each listener runs in its own try/catch; an error is logged with the module it came from (a
script's module is known from its URL) and shown once as a toast, and the other listeners still run. Slot fills get
the same guard.

### 3.5 Slots

One mechanism, two halves.

**Page** (`slots.js`):

```js
WB.fill('ticket.header', { id: 'branch-health', order: 20, render(element, ticket) { … } });
WB.slotItems('dashboard.cards')                 // what's been filled, in order, for the owner to draw
WB.renderSlot('ticket.header', container, ticket) // gives each fill its own child element, guarded
```

**Server** (`wb_slots.py`): `app.slot('chat.replied')` returns the fills in load order; core and module code call
them, guarded the same way.

Slots core offers (the only names core knows):

| Slot | Side | Filled by (today's code) |
|---|---|---|
| `rail` | page | built from manifests' `views`; badges via `WB.rail.count(view, …)` / `WB.rail.gloop(view, …)` |
| `bar` | page | header buttons shown for one view (Tickets' filter, refresh, list toggle) |
| `settings.sections` | page | Repos (repos); core's own: Notifications, Chats, Modules |
| `settings.rows.<section>` | page | pop-ups switch (popups), general folder (general), worktree setup per repo (worktrees, in repos' section) |
| `chat.places` | page | where a chat lives: Workbench (core), Chat (general), the selected ticket (tickets); replaces `CHAT_PLACES` and chat.js's calls into the workspace |
| `chat.sending` | page | extra fields for a message (mentions' `refs`) |
| `chat.userText` | page | drawing what you sent (mentions' links) |
| `chat.scopes` | server | kinds of chat: `workbench` (core), `general`, `ticket`; each with its label, prompt, folder and GitLab rules (replaces `SCOPES`, `KEPT_FROM_GITLAB`, `ASKS_FOR_GITLAB`) |
| `chat.told` | server | extra prompt for a scope (review's `HOW_TO_ANSWER` for ticket chats) |
| `chat.incoming` | server | what a message carries (mentions' note) |
| `chat.replied` | server | Claude's reply text (reviews' replies and suggestions) |
| `files.roots` | server | folders a chat's file links may read (repos' clones) |
| `settings.values` | server | what Settings shows (repos' GitLab host, detected host, …) |
| `setup.checks` | server | the setup checklist (repos: glab, clones) for the start-up wizard to come |
| `agents.hidden` | server | ids of Claude's agents to leave out of `app.agents()` (agents: the ones you hid) |

Slots modules offer (named in their manifest's `offers`):

| Owner | Slot | Filled by |
|---|---|---|
| tickets | `ticket.header` | branch, ticket-cost |
| tickets | `ticket.tabs` | review (Changes, Review) |
| tickets | `ticket.menu` | (testing steps and close stay in tickets; room for more) |
| tickets | `ticket.context` (server) | context |
| review | `review.top` | lessons |
| dashboard | `dashboard.cards`, `dashboard.ticketRow`, `dashboard.attention` (server) | ticket-cost, tickets (failed pipelines), review (Claude's questions) |
| palette | `palette.sources`, `palette.actions` | tickets (tickets, New ticket), general and core (New chat) |
| board | `board.card` | (card age stays inside board; room for more) |

This turns today's ad-hoc `[data-branch-slot]`, `[data-ticket-cost]`, `[data-lessons-line]` and `WB.flow?.…` into the
same named thing, and the memory note on mentions still holds: the @ menu uses `palette.sources`, so there's one
search and reference engine.

### 3.6 Views

`WB.registerView` stays. views.js takes titles, hash prefixes (`"hash": ["t/", "tickets"]`) and "stays mounted while
hidden" (`"keepAlive": true`, Tickets only) from the manifests instead of its hard-coded table. The home view (empty
#hash) is Tickets when it's on, else the Workbench view. A hash for a view that's off opens the home view.

The chat panel gets its own home in the frame; Tickets borrows it like the Chat and Workbench views already do
(`WB.borrowChat`), so the chat works with Tickets off.

### 3.7 Turning a module on or off

Settings gets a fourth section, **Modules**: each module with its title, one line on what it does, a switch, and
"Keeps: reviews/ (2.1 MB)". Turning one off that others need lists them and turns them off too, after you confirm;
turning one on turns on what it needs.

The choice is saved in config.json as `modulesOff`, and takes effect on restart: the section shows "Restart to
apply" with the same Restart button (and the same "Claude is working in a chat" check) as the control centre. The page
reloads itself after the restart. No live switching (see 3.9).

A module that failed to load shows here in red with its error, so the app never just silently loses a feature.

### 3.8 Uninstalling and data

- **Off** keeps everything: code, data, config keys.
- **Uninstalled** means its folder is gone from modules/ (done in a Workbench chat, or by you; it's in git, so it can
  come back). Settings doesn't delete code.
- **Data is never deleted with a module.** Settings → Modules lists "Left behind" data of modules that are off or
  no longer installed (from the manifests, and for uninstalled ones from a small record core keeps of what each
  module declared). Each has **Move to Trash**, which asks first and moves to ~/.Trash, so it can be got back.
  Config keys a module owned are left in config.json (harmless) and listed the same way.
- data/inbox.json (from the cut Inbox) is the first "left behind" item.

### 3.9 Restarting or reloading one module

The server is one process, so a module can't be restarted on its own: re-importing Python code in a running process
leaves old threads, caches and objects behind, which is worse than a restart. So:

- server code of any module changed → **Restart** (whole server; chats stop and carry on with `--resume`, as now);
- page code changed → **Reload**;
- the control centre's "what changed" names the module ("Board: server changed → Restart"), by checking each
  module folder's files instead of only server/*.py and web/**.
- each module's `stop(app)` runs on shutdown, so its background work ends cleanly.

### 3.10 What the control centre and the Workbench chat need

- tests: run `tests/` and every `modules/*/tests/` (one unittest discovery each, or one loader);
- syntax check: web/**/*.js and modules/*/web/**/*.js;
- the Workbench chat's prompt (`wb_control.CONTEXT`) describes the new layout and the boundary rules, and no longer
  says the folder isn't a git repo.

---

## 4. Migration, phase by phase

Each phase ends with every test passing, a page check with no errors, and one local commit. It's me doing it in
Workbench chats; you Restart/Reload when I say. The Mac app doesn't change at all.

**Tests added once and run in every phase after:**

- `tests/test_boot.py` — starts the real server (`workbench.py serve`) on a free port with a throwaway data folder
  and `WORKBENCH_OFFLINE=1` (glab answers from fixtures, never the network), then asks `/`, `/api/version`,
  `/api/modules`, and every module's GET routes that don't need a ticket; all must answer without a 500.
  **`test_boot_each_off`** repeats it once per module with only that module (and what needs it) turned off, and
  checks its routes are gone, its scripts aren't in the page, and everything else still answers.
- `tools/page-check.swift` (built like the Mac app, run from tests) — loads a Workbench page in an off-screen
  WKWebView and reports script errors, failed requests and whether `ready` ran. `test_page_each_off` runs it against
  the same throwaway servers: the page must boot clean with each module off, and with all of them off.
- `tests/test_modules.py` — every manifest is valid; needs exist and have no cycles; files listed exist and every
  file in a module folder is listed; no route, data path, config key or slot is claimed twice; every slot a module
  fills is offered by core or by a module it needs or fills.
- `tests/test_boundaries.py` — reads the code: core files name no module (no module names, no module `WB.*` names,
  no module routes); a module's scripts use only `WB.*` from core or from modules in `needs` (and from `fills`
  modules only behind `?.`); module Python imports only lib/, wb_shared and its own files. While the migration runs it
  has an allow-list of not-yet-moved code, which must shrink each phase and be empty at the end.
- `tests/test_routes_snapshot.py` — the full list of routes from before the restructure; every one must still exist
  (with a module on) after each phase, so no route is lost in a move.

**Phase 0. Git.** `git init` (no remote), `.gitignore` for data/, Workbench.app/, `__pycache__/`, .DS_Store;
commit everything as it is; tag `before-restructure`. Proven by: current tests pass; `git status` clean.

**Phase 1. Safety net, nothing moved.** Offline mode for glab; `test_boot.py`; `page-check`; route snapshot;
`WB.emit` listener guard. Proven by: the new tests pass on today's code.

**Phase 2. Split workbench.py in place.** The App's feature methods and their routes go into per-feature files in
server/ (tickets, worktrees, repos, review, board, dashboard, agents) with `routes(app)`, as wb_branch etc. already
do; workbench.py becomes start-up, guard, static and the route table; libraries go to server/lib/. Same behaviour.
Proven by: route snapshot, boot, guard tests, all unit tests.

**Phase 3. Core plumbing, still no feature moved.** wb_modules, wb_slots, manifests read from modules/ (none yet),
index.html filled by the server, `slots.js`, data-driven rail and views, chat polling and Dock badge into core, the
chat panel's own home, `chat.places`, scopes as a registry, Settings → Modules. Today's features fill the new slots
from where they are. Proven by: test_modules with fake modules in a temp folder (broken import, missing need, cycle,
duplicate route — each must leave the rest running), boot, page-check, snapshot.

**Phases 4–19. One module each**, in this order (smallest and most self-contained first). Each: write module.json,
replace its direct reaches with slots, move its files, move its CSS section into its own file, move its tests.
Proven each time by: test_modules, test_boundaries (allow-list shrinks), snapshot, **test_boot_each_off and
test_page_each_off now including this module**, and its own tests from the new place.

| # | Module | Notes |
|---|---|---|
| 4 | office | web/office/ moves; tools/port-office.js writes to the new place |
| 5 | popups | badge already in core |
| 6 | palette | chat search with it; tickets/chats as sources; actions slot |
| 7 | mentions | needs palette; repos part waits on repos (fill added in 8) |
| 8 | repos | the foundation; Settings → Repos becomes its section; `files.roots` |
| 9 | general | `general` scope, Chat view, folder row in Settings → Chats |
| 10 | agents | Dashboard gets its own agent list route so it doesn't need Agents |
| 11 | worktrees | lent.json, worktree setup row |
| 12 | loose | its badge via `WB.rail.count`; its own copy of the card styles it borrowed |
| 13 | ticket-cost | fills `ticket.header` and `dashboard.ticketRow` (offered by tickets/dashboard while they're still in place) |
| 14 | branch-health | fills `ticket.header` (named `branch-health`, see Progress) |
| 15 | dashboard | the slots it offers; failed pipelines and questions become fills |
| 16 | board | with the card age half of flow.js |
| 17 | context | fills `ticket.context` |
| 18 | lessons | fills `review.top` |
| 19 | review | Changes and Review tabs via `ticket.tabs`; `chat.replied`; prompt via `chat.told` |
| 20 | tickets | last; the ticket list, page frame and its layout leave index.html |

Until tickets moves (phase 20), modules that need tickets name it in `needs`, and a temporary
`modules/tickets/module.json` marked `"inPlace": true` points at its current files, so the loader, Settings and
test_boot_each_off already treat it as a module. Same for review before phase 19.

**Phase 21. Finish.** Allow-list empty; workbench.css holds only tokens, shared components and core parts; index.html
is the frame; `wb_control.CONTEXT` rewritten; docs/modules.md (how to write a module, the slot list, the rules);
memory notes updated. Proven by: the whole suite, boot and page check with **every** module off (core alone: the
Workbench view and its chat work), and with every module on.

At the ends of phases 3, 8, 15 and 20 I'll ask you to use the app for a few minutes before going on, since those
change the most.

---

## 5. Risks

| Risk | What could go wrong | How the plan handles it |
|---|---|---|
| One module breaks all | an error in a listener or slot stops others | emit and slot guards (phase 1), failed modules marked, not fatal |
| Hidden couplings | DOM ids (`#chat-new` clicked from the palette), shared CSS classes, `WB.state` fields | boundary test reads for module ids/classes too; palette uses a `newChat()` per place instead of clicking; shared components named in core CSS |
| The chat panel move | the hardest core change (chat.js calls into the ticket page) | its own step in phase 3, with a page check of every view's chat |
| Chats of a module that's off | old chats with scope `general` or `ticket` | core shows them read-only with "from a module that's off"; never drops them |
| config.json is shared | two modules writing it at once, or one writing another's key | one core `save_config` with a lock; keys declared in manifests; test checks no key is claimed twice |
| Load order | a script needing another's `WB.x` at load time | dependency order + manifest order; boundary test flags load-time use of a `fills` module |
| Ticket page regressions | review/tickets are ~4000 lines across server and page | they go last, with the route snapshot, page check and a pause for you to try it |
| Restart stops chats | turning modules on/off needs a restart | same check and wording as the control centre's Restart |
| Network in tests | glab calls during boot tests | `WORKBENCH_OFFLINE=1` |
| My own data rule | moving data would break "never edit data/" | data stays where it is; manifests point at it |
| Over-engineering | slots nobody fills | a slot is only offered when something fills it today |

---

## 6. Decisions

Decided by you on 2026-12-04: D1 `server/lib/`, D2 split Tickets + Review, D3 keep data with Move to Trash on
request, D4 one local commit per phase. D5–D9 follow the recommendation unless you say otherwise.

- **D1. Shared libraries (git, GitLab client, Claude-log readers): core `server/lib/`, or their own always-on
  modules?** Recommend `server/lib/`: they have no screen, route, setting or data, so turning them off means nothing;
  keeping them as libraries keeps the module graph small.
- **D2. Tickets as one module, or Tickets + Review (Changes and Review tabs)?** Recommend splitting: it's the biggest
  feature, lessons and the dashboard only need the review half, and the tabs become a clean `ticket.tabs` slot.
- **D3. Uninstalling and data.** Recommend: data is never deleted with a module; Settings lists data left behind,
  with Move to Trash (asks first). Code is removed in a Workbench chat, not from Settings.
- **D4. Commits.** Recommend: I commit to the local repo at the end of every phase (one commit per phase, plain
  message, no remote), so any phase can be undone.
- **D5. Palette: module or core?** Recommend module, as you listed it; mentions needs it, and tickets/chats are
  sources, so it stays the one search engine.
- **D6. Turning on/off: on restart, or live?** Recommend on restart (safe; live switching can't unload page code).
- **D7. Pop-ups: module or core?** Recommend module; the Dock badge moves to core so it counts with pop-ups off.
- **D8. Repos: module or core?** Recommend module (repos), needed by most others; core alone runs only the Workbench
  chat, which doesn't need your clones.
- **D9. Settings → Modules as a fourth section.** You asked for on/off in Settings; this is the one new section.

---

## 7. Running the phases

Each phase runs in its own Workbench chat, one at a time. A phase chat:

1. reads this plan (Progress below first) and the memory note `restructure-modules`;
2. does only its phase, then runs every test the phase names;
3. commits to the local repo (one plain commit, no attribution lines) and updates Progress: done, what changed in
   the slot list or rules, anything the next phase should know, and what the user must press (Restart/Reload);
4. starts the next phase's chat itself, **except** after phases 3, 8, 15 and 20: there it stops and asks the user to
   try the app, and the user says when to go on. It also stops, rather than starting the next, if a test fails that it
   can't fix or a decision is needed.

It never restarts the server itself (that stops the running chat); it tells the user to press Restart at the end of its
turn. Starting the next chat, with the next phase's number filled in:

```
curl -s -X POST http://127.0.0.1:47824/api/workbench/chat -H 'Content-Type: application/json' -H 'X-Workbench: 1' \
  -d '{"text": "Restructure, phase N: do phase N of docs/restructure-plan.md. Read its Progress section and the memory note restructure-modules first, follow section 7, and keep to this phase only."}'
```

## 8. Progress

| Phase | State | Commit | Notes |
|---|---|---|---|
| 0 | done 2026-12-04 | tag `before-restructure` | Local repo on branch `main`, no remote. `.gitignore`: data/, Workbench.app/, `__pycache__/`, .DS_Store, .claude/settings.local.json. 82 tests pass. No slot or rule changes. Next phase should know: run tests with `python3 -I -m unittest discover -s tests -t .`; `wb_control.CONTEXT` (the Workbench chat's prompt) still says the folder isn't a git repo, which is left for phase 21. Nothing to press. |
| 1 | done 2026-12-04 | "Restructure phase 1: safety net" | 89 tests pass (3 runs in a row). Added: `WORKBENCH_OFFLINE=1` makes `wb_gitlab.glab_program()` return `tests/offline/glab`, a stand-in answering from `tests/offline/answers.json` (one ticket, group/app#7, project 101); `tests/boot.py` (`BootedServer`: real server, free port, throwaway data **and HOME**, offline); `tests/test_boot.py` (page files + every GET route without a chat/agent/file id, asked with `projectId=101&iid=7&project=group%2Fapp`: no 500, no router 404); `tools/page-check.swift` (built by the test into `tools/build/`, git-ignored) and `tests/test_page.py` (every sidebar view + `#t/101/7`, 3 at a time: more overflows the server's backlog); `tests/routes-before-restructure.txt` (89 routes) + `tests/test_routes_snapshot.py`; `WB.emit` guard in app.js (`WB.listenerFailed`: logs, one toast per script+event). No slot or rule changes. Next phase should know: `current_routes()` in test_routes_snapshot.py reads the handler's `get`/`post` with `ast` plus `FEATURE_MODULES`: **phase 2 must change it to read the new route table** (never edit the snapshot). Static routes (`/`, `/office/…`) aren't in the snapshot; test_boot asks for them. test_page takes its views from index.html's rail links; phase 3 should switch it to the module list. `/api/modules` isn't asked yet (doesn't exist until phase 3). User presses: Reload (app.js) and Restart (wb_gitlab.py; no behaviour change without the env var). |
| 2 | done 2026-12-04 | "Restructure phase 2: split workbench.py" | 89 tests pass. workbench.py (309 lines) is now start-up, guard, static files and the route table: `core_routes(app, holder)` + each file in `FEATURES` (its `routes(app)`); `route_table()` stops start-up on a route claimed twice; a route ending in `*` is a prefix (rest in `query['*']`). Handlers return JSON values, `wb_shared.Raw(bytes, type)` or `workbench.Stream` (chat events). `wb_app.App` (core): config + `write_config` (locked), `_load/_save`, chats, images, `deliver`/`send`/`answer`, `waiting`, `chat_file`, Workbench chat, scopes, and the shared log readers (`tracker`, `traces`, `usage`). `build_app()` hangs features on it: `app.repos` (wb_repos: clones, GitLab host, Settings values and `save_config`, setup, reveal, open folder, pick folder), `app.general` (wb_general.General), `app.worktrees` (wb_worktree_actions: open/lend/remove/list, lent.json, `switch_to`, `require_quiet`), `app.tickets` (wb_tickets: list, projects, locate/workspace, branches, start, switch, checkout, chat/new, `ticket_chat`, upload; `ticket_context`, `ticket_for`, `clean_description`), `app.review` (wb_review_tabs: changes, review store as `app.review.store`, states, submit, self-review, MR threads, GitLab replies; `on_reply` for Claude's text). Function-only feature files: wb_commits (commit, push, MR), wb_ticket_writes (new ticket, labels, testing steps), wb_board, wb_dashboard, wb_agents_view; wb_office got `routes(app)`. server/lib/: wb_git, wb_gitlab, wb_setup, wb_agents, wb_usage, wb_trace (`tests/__init__.py` and workbench.py put lib/ on the path). test_routes_snapshot reads `workbench.route_table(MagicMock(), {})` + `GET /`; snapshot untouched, no route added or lost. Control centre: "server changed" now also sees server/lib/. One behaviour change: an unknown GET path answers 404 "Not found" (it used to answer 409 "Bad ticket." when it had no ticket ids). No slot or rule changes. Next phase should know: features still reach each other through `app.<feature>` (mutual: tickets ↔ worktrees; core App names `review` in `on_assistant_text`, `tickets` in `send`, `repos` in `chat_file`, `general` in `scopes`, mentions in `deliver`) — phase 3's slots and `app.service` replace these. `/api/projects` and `checkout` sit in tickets, not repos as section 2 says (they need tickets and worktrees). wb_agents_view and wb_dashboard import `ticket_for` from wb_tickets (phase 10/15). User presses: Restart. |
| 3 | done 2026-12-04 | "Restructure phase 3: core plumbing" | 112 tests pass (twice in a row). **Server:** `wb_slots.py` (`app.slots`: `fill`, `call`, `merged`, `flat`; a fill that raises is logged and skipped). `wb_modules.py` (`app.modules`): reads `modules/*/module.json` (folder overridable with `WORKBENCH_MODULES`, for tests), checks them (unknown keys, missing files, bad routes), drops those in `modulesOff` and then any whose needs aren't on, fails every module in a needs cycle, loads the rest after what they need. Server files import under `wbmod_<module>_<file>`; a file can import a sibling **listed before it** in `server` by its plain name. `routes/fills/service/stop` as in 3.3; `app` there is a `Handle` (core App + `service(name)`, refused for names not in `needs`). **Rule change:** a module claiming a taken route (or serving one not listed in its manifest) fails on its own and the rest start (core/feature clashes still stop start-up). Feature files in `FEATURES` may also have `fills(app)`, registered by `build_app`. index.html has four markers (`<!-- modules: styles/icons/list/scripts -->`) the server fills; `window.WB_MODULES` lists modules that are on. Module page files are served at `/m/<name>/web/…` (only for loaded modules). `/api/modules`, `POST /api/modules/switch` (cascades needs), `POST /api/modules/trash` (left-behind data only, to ~/.Trash). Core writes `data/modules.json` at start (what each module declared; seeded with the cut Inbox's `inbox.json`). Scopes are a registry: `wb_scopes.SCOPES` starts with core's `workbench`; `app.collect_scopes()` fills it from `chat.scopes` + `chat.told`; a scope spec may have `folder()`, `check_send(chat)`, `gitlab: 'kept' \| 'asks'` (replaces `KEPT_FROM_GITLAB`/`ASKS_FOR_GITLAB`); an unknown scope gets a stand-in. wb_app no longer names a feature: `chat.replied` (review), `chat.incoming` (mentions: answers `(refs, note)`), `files.roots` (repos), ticket's `check_send` (tickets). Control centre: changes and the syntax check include `modules/`. **Page:** `slots.js` (`WB.fill`, `WB.slotItems`, `WB.callFill`, `WB.renderSlot`, `WB.modules()`). `rail` slot: each view's script fills its link (`id, label, icon, group: top/work/watch/bottom, order, title`, optional `hash` prefixes, `heading`, `home`, `keepAlive`, `restore()`); modules' manifest `views` fill it too. rail.js draws it; badges via `WB.rail.count/gloop/mark` set by each view's owner. views.js makes panes on demand (only the Tickets layout is in index.html); home = the `home` view, else workbench; bar items with `data-for-view="<id>"` show only with that view (replaces `.for-tickets`). `chats.js` (core) polls `/api/chats`, emits `chats-loaded`, sets the Dock badge. Chat panel's home is `#chat-home` in the frame; `chat.places` slot (fills: workbench.js, general.js, new `ticket-chat.js`); Tickets holds the panel whenever no other view does (`chat-returned`). chat.js names no ticket code. `WB.CHAT_PLACES` is now a getter over places without `many`; new `WB.newChat()` (palette uses it), `WB.chatVisible()` (pop-ups use it), `WB.connectChat`, `WB.restartServer`. Settings → Modules (list, switches with confirm for cascades, restart to apply, failed in red, keeps + sizes, left behind with Move to Trash). page-check takes an optional probe expression and reports the page's views; test_page takes views from the page and checks where the chat panel sits in each. New `tests/test_modules.py` (real manifests valid and unclaimed twice; fake modules: bad manifest, failing import, missing need, cycle, taken route, unlisted route, service outside needs, dependent of a broken one, off with left-behind data and Move to Trash; and a real server booted on them). Not yet offered (no filler yet, per 5): `bar` (Tickets' bar items still in index.html, phase 20), `settings.sections/rows` (phases 5, 8, 9, 11), `chat.sending/userText` (7), `settings.values`, `setup.checks` (8). Next phase should know: test_boundaries, test_boot_each_off and test_page_each_off aren't written yet: write them with the first module (phase 4), and have the control centre's tests run `modules/*/tests` then. Core still names `ticket` in `wb_scopes.UNSCOPED` (old chats had no scope) and keeps ticket helpers in app.js/views.js (`WB.route`, `WB.select`, `WB.openTicket`, list/chat panel sizes): allow-list them until phase 20. User presses: Restart (the page reloads itself after). |
| 4 | done 2026-12-04 | "Restructure phase 4: office" | 123 tests pass (twice). `modules/office/`: module.json (view in `views`, so office.js no longer fills `rail`; no needs, fills, data or config), server/wb_office.py, web/office.js, web/office.css (its CSS section), web/icons.svg (`i-office`), web/office/ (the frame, now at `/m/office/web/office/index.html`; relative paths unchanged), tests/test_wb_office.py (new: the feed from fixture logs). Core lost wb_office, the `/office/…` static route, the icon, the script tag and the CSS. tools/port-office.js writes to modules/office/web/office/engine. `wb_control.CONTEXT` names modules/ and the new engine path (the git-repo line is still for phase 21). **Rule changes:** a module's server/ files and the top level of its web/ must all be listed in module.json; tests/ and web/'s subfolders are its own (test_modules). The control centre's page check now parses core's web/*.js plus each manifest's `scripts` only (a frame's ES modules can't parse as scripts). **New tests:** `tests/test_module_tests.py` runs every `modules/*/tests` (their server/ is put on the path; core helpers import as `tests.*`), so the control centre's Run tests covers them unchanged. `tests/test_boundaries.py`: nothing outside modules/ names a module (name or view id as a string, routes, server file imports, `WB.*` names its scripts define, its CSS classes not in workbench.css); module scripts use `WB.*` only from core, themselves, needs (fills behind `?.`), never from a not-yet-moved feature; slots filled must be core's (`CORE_SLOTS`) or offered by needs/fills; module Python imports only lib/, wb_shared and its own files, and `app.service` only for needs. Its `NOT_YET_MOVED` (feature files still in server/ and web/) must lose each phase's files; `REACHES` ((file, thing) a not-yet-moved file may name of a moved module) is empty and fails on stale entries. test_boot: `test_boot_each_off` (each module + dependents off: shown off, page parts and GET routes gone, the rest answer) and every module's scripts/styles in the page and served. test_page: `test_page_each_off` (each off set, plus all off: every view boots clean, none of theirs shows). Next phase should know: page-check's `requests` only lists fetches, so a 404'd frame or script file isn't caught there (test_boot checks module files are served). The suite takes ~50 s; the control centre stops tests at 180 s (`TESTS_TIMEOUT_SECONDS`), and each module adds two boots and a page check: raise it when it gets close. User presses: Restart (the page reloads itself after). |
| 5 | done 2026-12-04 | "Restructure phase 5: popups" | 123 tests pass (twice). `modules/popups/`: module.json (page only: no server, routes, needs, fills, data or config; its switch stays in localStorage), web/popups.js, web/popups.css (its CSS section; `.popup.leaving` renamed `.popup-leaving` so the class is its own). Core lost the script tag and the CSS; images.js no longer looks for `.popup` (no pop-up has an image box). **Slot change:** core now offers `settings.rows.notifications` (settings.js; in `CORE_SLOTS`): a fill is `{ id, order, html({ row, toggle }), change(target) }`; settings.js draws a section's fills with `filledRows(section)` and passes every change in the open section to its fills' `change`, so later `settings.rows.<section>` slots (chats, repos) work the same. `WB.popups` is gone (only Settings used it). Mac notifications stay core's (chat.js notifies for the open chat; pop-ups for the others, as before when turned off). **Test fix:** tests/log_fixtures.py stamped its logs at import, and with the suite now ~95 s the agents tests ran past the 3-minute idle cut-off; `LogsTestCase` now winds `time.time` back to the stamping moment (and `stamp()` follows that clock). Next phase should know: the suite takes ~95 s against the control centre's 180 s limit (`TESTS_TIMEOUT_SECONDS`); each module adds two boots and a page check, so raise it within a phase or two. User presses: Restart (the page reloads itself after). |
| 6 | done 2026-12-04 | "Restructure phase 6: palette" | 126 tests pass. `modules/palette/`: module.json (no needs or fills; offers `palette.sources`, `palette.actions`; route `GET /api/search/chats`), server/wb_search.py, web/palette.js, web/palette.css (its CSS section), tests/test_wb_search.py (new). `read_messages` (a chat's said messages as plain text) moved to new `server/lib/wb_chat_log.py`, so wb_mentions no longer imports wb_search. **Slots:** palette offers `palette.sources` (`{ id, order, items() }`; views 10, actions 20, tickets 30, chats 40) and `palette.actions` (`{ id, order, items() → [{ id, label, hint, icon, run(WB.palette) }]}`; `WB.palette.whenView(view, run)`). Its own sources are views and chats; New chat actions come from `chat.places` (any place may give `newLabel`; hint is its placeholder text). tickets.js fills the Tickets source and Reload tickets, ticket-writes.js New ticket in…, ticket-chat.js New chat for #N. **Core changes:** core now offers `bar` (`{ id, order, render(element) }`, drawn by views.js at ready into `#bar-fills`, `display: contents`); the palette's button is its first fill, so index.html lost `#open-palette`. `chat.places` gained optional `keyOf(chat)` and `where(chat)` for a place with `many` (ticket-chat.js fills them), so the palette names no ticket code. `WB.palette` is now `{ source(id), rank, rowsHtml, whenView }` (was `tickets()`/`chats()`); mentions.js uses `source('tickets'/'chats')` and opens no menu without the palette. **Rule change:** test_boundaries counts a module's offered slot names (quoted) as naming it, so a not-yet-moved file filling a module's slot needs a REACHES entry; REACHES now lists mentions.js (`WB.palette`, `.palette*` classes) and the three tickets files' palette slots (they become `fills: [palette]` when those move). agent-map.js's local `palette` variable renamed (the word is the module's class). Control centre test timeout raised to 300 s (suite ~117 s). Next phase should know: phase 7 (mentions) needs palette; take its sources from `WB.palette.source`, move `.mention-menu` CSS (it still uses `.palette-list` in workbench.css) and remove mentions' REACHES. User presses: Restart (the page reloads itself after). |
| 7 | done 2026-12-04 | "Restructure phase 7: mentions" | 130 tests pass. `modules/mentions/`: module.json (needs palette; route `GET /api/mentions`; no data or config), server/wb_mentions.py (fills `chat.incoming`), web/mentions.js, web/mentions.css (its CSS section; class `mention` renamed `mention-link`, since the plain word turned up in prompt text), tests/test_wb_mentions.py (new: finding files, checking refs and the note). Core lost the import, the `FEATURES` entry, the script tag and the CSS. **Slots:** core now uses `chat.sending` (`{ id, order, refs(textarea) → [ref] }`; core's `WB.sendingRefs(textarea)` gathers them, used by chat.js and workspace.js's Start dialog) and `chat.userText` (`{ id, order, html(text, refs) → string }`; the first string wins, else plain escaped text). `refs` stays core's generic word for what a message carries (the server already collects them from `chat.incoming`). `WB.mentions` is gone. **Rule change:** test_boundaries has `APP_REACHES`: a module's Python may use `app.repos/general/worktrees/tickets/review` (features not yet moved, hung on the core App) only as listed; it lists mentions → repos and mentions → tickets, and fails on stale entries. Next phase should know: **phase 8 (repos)** must add `repos` to mentions' `needs`, give repos a `service(app)` with `by_project()`, switch wb_mentions to `app.service('repos')`, and drop `('mentions', 'repos')` from APP_REACHES. The tickets reach (ticket notes for `@app#7`) stays until tickets moves (phase 20; mentions should then fill it optionally or ask through a slot). The suite takes ~140 s (limit 300 s). User presses: Restart (the page reloads itself after). |
| 8 | done 2026-12-04 | "Restructure phase 8: repos" | 134 tests pass (twice). `modules/repos/`: module.json (no needs; routes `GET /api/setup`, `POST /api/folder/open`; offers `settings.rows.repos`; config `roots`, `repos`, `gitlabHost`; no data), server/wb_repos.py (`Repos` is its service; default roots moved here from wb_app; fills `files.roots`, `folders.shown`, `settings.values`, `settings.save`), web/repos.js (Settings → Repos as a `settings.sections` fill), web/repos.css (`.set-inline`, `.set-light`, `.set-command`), tests/test_wb_repos.py (new). **Core now owns** `GET/POST /api/config` (`App.settings()` = config + `settings.values`; `App.save_settings()`), `POST /api/reveal` (Workbench, data, Claude's logs + `folders.shown`), `POST /api/pick-folder` (`wb_setup.pick_folder`). `App.config()` no longer fills in `roots`/`repos`. **Slots:** new core server slots `settings.save` (`fill(changes, config)` puts its own keys into config or raises Conflict, nothing saved; may answer a function run once it's written) and `folders.shown`; `wb_slots` now lets Conflict through (a fill refusing the user). Page: core now offers `settings.sections` (`{ id, label, icon, order, open(kit) }`); any section or row fill may have `open(kit)` answering its part for that window (`html, change, submit, click, saved, alert`; the kit is described at the top of settings.js; popups' row needed no change). Settings emits `settings-saved` (changes) instead of calling ticket functions (tickets.js, workspace.js listen). Repos offers `settings.rows.repos`. Fills: wb_general (`settings.values` generalFolderNow, `settings.save` generalFolder, `folders.shown`), wb_agents_view (`settings.save` hiddenAgents), wb_worktree_actions (`settings.save` worktreeSetup). **Features not yet moved** reach repos as `app.repos` = new `server/wb_clones.py` (its service when on; with repos off no clones, `roots()` [] so worktrees fall back to `~/.worktrees`, and the GitLab host stays glab's default gitlab.com). `app.repos.roots()` replaces `config['roots']` in worktrees, loose and general. `wb_worktrees.listing` is now `wb_git.worktree_list` (alias kept). `wb_setup.checklist` dropped its general-folder item (nothing showed it). New not-yet-moved `web/worktree-settings.js` (clones found, their worktrees and setup) fills `settings.rows.repos`: **phase 11 moves it into worktrees**. mentions needs repos and uses `app.service('repos')`; APP_REACHES lost mentions → repos. REACHES gained wb_clones (`"repos"`), worktree-settings.js (slot, `/api/folder/open`), loose.js and workspace.js (`/api/folder/open`). The server's listen backlog is now 64: the page check (3 pages at once, ~45 files each) had a module stylesheet turned away. Next phase should know: **phase 9 (general)** moves wb_general + general.js; its server fills already exist; it needs repos (`app.service('repos')` for `roots()`/`by_project()`), its folder row becomes `settings.rows.chats` (core's Chats section must draw that slot, as Notifications does), and `generalFolderNow` stops being in core's settings.js. The suite takes ~163 s (limit 300 s). User presses: Restart (the page reloads itself after), then tries the app before phase 9. |
| 9 | done 2026-12-04 | "Restructure phase 9: general" | 139 tests pass. `modules/general/`: module.json (title Chat; needs repos; routes `GET /api/general`, `POST /api/general/chat`; config `generalFolder`; no data or offers), server/wb_general.py (one `General` per start, `the_general(app)`, as repos does; folder from `app.service('repos')`; fills `chat.scopes`, `settings.values` generalFolderNow, `settings.save`, `folders.shown`), web/general.js, web/general.css (its CSS section; classes renamed `general-room`, `general-welcome*`, `general-starter*` so none is a plain word core's text uses), tests/test_wb_general.py (new). **View id is now `general`** (the manifest's `views`, with `"hash": ["chat"]` so old `#chat` addresses still open it); the place's `view` and the rail gloop follow. Core lost the import, the `FEATURES` entry, `app.general`, the script tag and the CSS; `WB.state.general` dropped (nothing read it). **Slots:** core now offers `settings.rows.chats` (settings.js draws it under the mode row; in `CORE_SLOTS`); general fills it with the folder row (`open(kit)` → `html`, `click`). **Core changes:** `wb_shared.ROOT` (Workbench's folder; `wb_control.ROOT` is it), so modules needn't import wb_control. A scope spec may say `claimsFolder: true` (agents started outside Workbench in its folder count as its chats; `wb_scopes.claimed_folders()`), used by wb_agents_view instead of naming general. wb_dashboard labels a non-ticket Workbench chat by its scope's label. wb_lessons and wb_ticket_writes draft in `app.repos.spare_folder()` (wb_clones: first clones folder, else home) instead of the general folder. test_boundaries: APP_FEATURES lost `general`. Next phase should know: **phase 10 (agents)** needs repos; wb_agents_view still imports `ticket_for` from wb_tickets (Dashboard needs its own agent list route, per the table), and agents.js/dashboard.js read `WB.CHAT_PLACES[scope]` generically. The suite takes ~185 s (limit 300 s): consider raising `TESTS_TIMEOUT_SECONDS` within a phase or two. User presses: Restart (the page reloads itself after). |
| 10 | done 2026-12-04 | "Restructure phase 10: agents" | 142 tests pass. `modules/agents/`: module.json (needs repos; view `agents` with `"hash": ["agents/"]`; routes `GET /api/agents`, `/api/agents/file`, `/api/agents/trace`; config `hiddenAgents`; no data or offers), server/wb_agents_view.py (fills `settings.save` and `agents.hidden`; projects from `app.service('repos')`, tickets straight from `wb_gitlab.tickets()`, so no tickets reach), web/agent-map.js, web/agents.js (no longer fills `rail` itself), web/agents.css (its CSS section; plain-word classes renamed: `an`→`an-node`, `focus`/`lit`/`panning`/`grabbing`→`amap-*`, `th*`→`an-th*`, `map`/`trace` modes→`ag-mapping`/`ag-tracing`, `sub`→`ag-sub`, `here`→`crumb-here`, `live`→`tr-live`, file glyphs `fg-img/md/txt`), web/icons.svg (`i-agents`), tests/test_wb_agents_view.py (new). `.link-button` stayed in workbench.css (shared). **Core changes:** `App.agents(window_ms)` in wb_app: the tracker's agents minus temporary folders and `agents.hidden`, each marked with its Workbench chat (source, chat, ticket, scope, waiting/working) or claimed scope. lib: `wb_gitlab.ticket_for` (moved from wb_tickets) and `wb_agents.find_work(agents, folders_by_project, tickets)` (project + ticket per agent). Page: `WB.opensView(hash)` (views.js): whether any view answers an address. **Slots:** new core server slot `agents.hidden` (`fill() → [ids]`; in `CORE_SLOTS`). **Dashboard** has its own `GET /api/dashboard/agents` (answers `{list, now}`; the key isn't `agents`, which would name the module) and opens an agent's trace only when `WB.opensView('#agents/…')` (rows get `.traced`, the only clickable ones). Control centre test timeout raised to 480 s (suite ~204 s). Next phase should know: **phase 11 (worktrees)** moves wb_worktrees + wb_worktree_actions + web/worktree-settings.js (fills `settings.rows.repos`, so `fills`/needs repos) and lent.json; `app.worktrees` is reached by tickets (mutual: tickets ↔ worktrees, see phase 2) and loose, so it likely needs a `service(app)` and an APP_FEATURES/`app.worktrees` bridge like wb_clones did for repos. User presses: Restart (the page reloads itself after). |
| 11 | done 2026-12-04 | "Restructure phase 11: worktrees" | 149 tests pass. `modules/worktrees/`: module.json (needs repos; routes `GET /api/worktrees`, `POST /api/worktree/open`, `/lend`, `/remove`; data `lent.json` (stays in data/); config `worktreeSetup`; no offers), server/wb_worktrees.py (git side, unchanged), server/wb_worktree_actions.py (`Worktrees` is its service, one per start via `the_worktrees(app)`; clones from `app.service('repos')`; new `root()`, `place(repo, branch, iid, current)`, `setup_state(path)` so tickets and loose import no worktree file; fills `settings.save`), web/worktree-settings.js (fills `settings.rows.repos`, offered by repos in its needs), web/worktrees.css (`.set-setup`), tests/test_wb_worktrees.py (new: open, place, lend + lent.json, uncommitted refusal, held branch, switch, setup files, remove). **Core changes:** `App.require_quiet(folder, name)` (Claude not working there, nothing uncommitted) in wb_app; lib `wb_git.fetch_for_branch` (answers whether there's something to start from) and `wb_git.switch_branch`. Tickets and loose use `wb_git.worktree_list` directly. Page: new core event `folders-changed` (a clone's branches or worktrees changed elsewhere); worktree-settings.js emits it after a removal instead of calling `WB.reloadWorkspace/reloadProjects`; tickets.js and workspace.js listen. **Features not yet moved** reach it as `app.worktrees` = new `server/wb_ticket_folders.py` (its service when on; off: no root/path/setup, a branch is only ever `'clone'` or nowhere, `switch_to` switches the clone, `open`/`lend` refuse with "Worktrees are turned off…", `set_up` just runs what follows). wb_loose: no removable worktrees when `root()` is None. test_boundaries: APP_REACHES gained `('worktrees', 'tickets')` (open/lend for a ticket and Settings' ticket titles use `app.tickets`); REACHES gained wb_ticket_folders (`"worktrees"`), wb_tickets (`"worktrees"`: the key of a clone's worktree list in `/api/projects`), loose.js and workspace.js (`/api/worktree/…`); worktree-settings.js's entries went. No slot changes. Next phase should know: **phase 12 (loose)** needs repos and worktrees: use `app.service('worktrees').root()` and `app.service('repos')`, drop its `/api/worktree/remove` REACHES; it still uses `app.tickets.loaded` (an APP_REACHES entry). **For phase 20:** worktrees reaches tickets (open_for_ticket, lend_for_ticket, listing's titles) while tickets will need worktrees: move those ticket halves into tickets (or a slot) then. With worktrees off, workspace.js still shows Open worktree / Lend buttons (they answer 404 or the refusal). The suite takes ~230 s (limit 480 s). User presses: Restart (the page reloads itself after). |
| 12 | done 2026-12-04 | "Restructure phase 12: loose" | 153 tests pass. `modules/loose/`: module.json (needs repos, worktrees; view `loose` (group top, order 20, icon `pulse`); routes `GET /api/loose`, `POST /api/loose/delete-branches`; no data, config or offers), server/wb_loose.py (clones from `app.service('repos')`, worktrees folder from `app.service('worktrees').root()`, your tickets straight from `wb_gitlab.tickets()` like agents, so no tickets reach and no APP_REACHES entry), web/loose.js (no longer fills `rail` itself; emits `folders-changed` after removing a worktree instead of `WB.reloadProjects`), web/loose.css (its CSS section plus its own copy of the Dashboard's card and row styles: `.dash`, `.dash-card`, `.dash-calm`, `.card-head`, `.card-sub`, `.need*` became `.loose`, `.loose-card`, `.loose-calm`, `.loose-head`, `.loose-sub`, `.loose-row/mark/text/what/where/actions`; unused `kind-stale` dropped), web/icons.svg (`i-pulse`), tests/test_wb_loose.py (new: unfinished work and reviews from a real clone with a bare origin and GitLab stubbed; only an old, fully pushed branch is a leftover; delete_branches deletes only leftovers). Core lost the import, the `FEATURES` entry, the script tag, the icon and the CSS. test_boundaries: NOT_YET_MOVED lost wb_loose.py and loose.js; REACHES lost loose.js's two entries. wb_ticket_folders' docstring now says it goes when tickets move. No slot or rule changes. Next phase should know: **phase 13 (ticket-cost)** fills `ticket.header` and `dashboard.ticketRow`, which tickets and the dashboard offer while still in place (they need `inPlace` manifests per section 4, or the fills wait). `.dash-card` and `.dash-calm` are also used by core (workbench.js, file-links.js) and agents, so phase 15 should make them shared components in workbench.css rather than moving them. The suite takes ~250 s (limit 480 s). User presses: Restart (the page reloads itself after). |
| 13 | done 2026-12-04 | "Restructure phase 13: ticket-cost" | 159 tests pass. `modules/ticket-cost/`: module.json (title Cost per ticket; needs tickets, fills dashboard; routes `GET /api/flow/ticket-cost`, `/api/flow/ticket-costs` (paths kept, per the snapshot); no data, config or offers), server/wb_ticket_cost.py (unchanged), web/ticket-cost.js (the cost half of flow.js; class `fl-cost` → `tc-cost`), web/ticket-cost.css, tests/test_wb_ticket_cost.py (new: a ticket's chats and subagents from fixture logs, replies once, active time, other chats left out). Core lost the import and `FEATURES` entry; flow.js is now only Board card age (`WB.flow = { boardAges, ageHtml }`). **In-place modules:** `modules/tickets/module.json` and `modules/dashboard/module.json` (dashboard needs tickets) are `"inPlace": true`: no files, only `offers`, so modules can name them in `needs`/`fills`. wb_modules keeps an in-place module on even if it's in `modulesOff`, and turning one off turns nothing off (`switched`); Settings → Modules shows it with a "Built in" tag instead of a switch. test_boot/test_page skip in-place modules in their off sets; test_boundaries counts their `offers` as reachable slots (it still ignores them otherwise). When tickets/dashboard really move (phases 15, 20) drop `inPlace` and list their files. **Slots:** tickets offers `ticket.header` (`{ id, order, render(element, ticket, ws) }`, drawn by workspace.js into `[data-header-fills]` after the branch chip; `.ws-fills` and its fills are `display: contents`); dashboard offers `dashboard.ticketRow` (`{ id, order, load() → promise, html(ticketKey) → string }`; dashboard.js calls every `load` on each refresh and redraws the rows as each settles). ticket-cost fills both at order 30. `[data-ticket-cost]` is gone. Next phase should know: **phase 14 (branch)** fills `ticket.header` (order 20, before cost) and replaces workspace.js's `[data-branch-slot]`/`.ws-branch`; branch needs tickets (in place). The user said on 2026-12-04 to carry on through every phase without stopping or asking (see the memory note): don't pause after 15 and 20. The suite takes ~270 s (limit 480 s). User presses: Restart (the page reloads itself after). |
| 14 | done 2026-12-04 | "Restructure phase 14: branch-health" | 165 tests pass. **Module named `branch-health`**, not `branch`: the plain word is everywhere in core (the `branch` icon, `.branch` class, JSON keys), which test_boundaries counts as naming the module. `modules/branch-health/`: module.json (title Branch health; needs tickets (in place); routes `GET /api/branch-health`, `POST /api/branch-health/fetch`; no data, config or offers), server/wb_branch.py (reaches `app.tickets.locate`: APP_REACHES gained `('branch-health', 'tickets')`), web/branch.js (fills `ticket.header`, id `branch-health`, order 20, only when the ticket has a clone; loads on each header render instead of listening for `workspace-loaded`), web/branch.css (its CSS section), tests/test_wb_branch.py (new: up to date, behind, behind with a conflict, missing branch, no clone, the routes). lib: `wb_git.target_ref` and `wb_git.head_ref` (moved from wb_compare, which keeps them as aliases), so the module needn't import review's wb_compare. Core lost the import, the `FEATURES` entry, the script tag, `[data-branch-slot]`/`.ws-branch` and the CSS; `.ws-fills` display rule moved up beside `.ws-where`. slots.js's example fill id is now neutral. No slot or rule changes. Next phase should know: **phase 15 (dashboard)** drops `inPlace` from modules/dashboard/module.json and lists its files; it offers `dashboard.ticketRow` (already filled by ticket-cost), and per the plan `dashboard.cards`/`dashboard.attention` (failed pipelines from tickets, Claude's questions from review become fills); make `.dash-card`/`.dash-calm` shared components in workbench.css (core and agents use them). Don't pause after 15 (the user's standing instruction). The suite takes ~292 s (limit 480 s). User presses: Restart (the page reloads itself after). |
| 15 | done 2026-12-04 | "Restructure phase 15: dashboard" | 168 tests pass. `modules/dashboard/`: module.json (no longer `inPlace`; needs tickets (in place) and repos; view `dashboard` (group top, order 10); routes `GET /api/dashboard`, `/api/dashboard/agents`; offers `dashboard.ticketRow`, `dashboard.attention`; no data or config), server/wb_dashboard.py (repos via `app.service('repos')`, `wb_shared.ROOT` instead of wb_control, tickets via `app.tickets.loaded()`: APP_REACHES gained `('dashboard', 'tickets')`), web/dashboard.js (no longer fills `rail` itself), web/dashboard.css (its CSS section and the ticket-line rules; plain-word classes renamed: `agent`→`dash-agent`, `subagent`→`dash-sub`, `need`→`dash-need`, `strip`→`dash-strip` (cells `busy`/`waiting`), `traced`→`is-traced`, `idle`→`is-idle`), web/icons.svg (`i-dashboard`), tests/test_wb_dashboard.py (new: stages from MRs and a real clone's branches, attention from prompts + fills with a broken fill skipped, work labels). **Shared components:** `.dash-card`/`.dash-calm` are now core's `.card`/`.calm` in workbench.css (used by workbench.js, file-links.js, agents, dashboard), with `.app-tag` and `.state-dot.waiting`; unused `.mr-tag` dropped. **Core:** `App.scope_label(name)` (a kind of chat's label, or None when that kind is off). **Slots:** new server slot `dashboard.attention` (offered by dashboard: `fill(tickets) → [{kind, ticket, title, what, mark?, tone?, at?, link?: {href, label}, tab?}]`, drawn as given; the chats' own prompts stay `app.waiting()`); fills: wb_tickets `failed_pipelines`, wb_review_tabs `Review.questions`. `dashboard.ticketRow`'s `html` now gets `(ticketKey, { stage })`; tickets.js fills it (order 10: place icon, chat badge, review badge or done check, pipeline tag, MR badge; its `load` reloads review states if over a minute old, replacing `WB.reloadReviewStates`, now gone). Stages no longer carry `pipeline` (the fill reads the ticket's MR). REACHES gained wb_tickets/wb_review_tabs (`slot dashboard.attention`) and tickets.js (`slot dashboard.ticketRow`): when tickets/review move they list `dashboard` in `fills`. Control centre test timeout raised to 720 s (suite ~316 s). Not offered (nothing fills it, per 5): `dashboard.cards`. Next phase should know: **phase 16 (board)** moves wb_board + wb_flow + boards.js + flow.js (card age) and the Board CSS section; boards.js uses `WB.newTicket`/`WB.closeTicket`/`WB.labelChip`/`WB.reloadTickets`/`WB.selectedTicket` from tickets (some may be core: check app.js/views.js) (not-yet-moved names a module script may not use: route them through a slot, e.g. tickets filling `board.card`/a board actions slot, or keep them in tickets and have board offer a slot). User presses: Restart (the page reloads itself after). |
| 16 | done 2026-12-04 | "Restructure phase 16: board" | 178 tests pass. `modules/board/`: module.json (needs tickets (in place) and repos; view `board` (group work, order 30); routes `GET /api/boards/projects`, `/api/boards/tickets`, `POST /api/board/move`, `/api/boards/take`, `GET /api/flow/board` (paths kept, per the snapshot); offers `board.writes`; no data or config), server/wb_board.py (projects via `app.service('repos')`; no longer imports wb_ticket_writes), server/wb_board_ages.py (was wb_flow.py, unchanged), web/boards.js (no longer fills `rail` itself), web/board-ages.js (was flow.js: `WB.flow` → `WB.boardAges = { load, html }`), web/board.css (its CSS section, the card × and the age; plain-word classes renamed: `board-dot`→`bv-dot`, `fl-age`→`bv-age`, `old`/`drop`/`dragging`/`mine`/`busy`/`me` → `bv-*`), web/icons.svg (`i-board`), tests/test_wb_board.py (new: move, refused column, close with note, projects, ages from label events and their cache). **Tickets keeps its own writes:** `GET /api/boards/labels` moved into wb_ticket_writes (path kept; the new-ticket dialog uses it), and closing a ticket now has tickets' own `POST /api/tickets/close` (new route; ticket-writes.js used to call the board's `/api/board/move`), tested in new tests/test_wb_ticket_writes.py. **Core:** `WB.labelChip` moved from tickets.js to app.js (a GitLab label chip; tickets, workspace and board use it); new core event `tickets-changed` (a ticket changed on GitLab elsewhere; tickets.js reloads its list), which board emits instead of calling `WB.reloadTickets`. **Slots:** board offers `board.writes` (`{ id, order, newTicket(project, columns, done), closeTicket(ticket, done) }`; the board uses the first fill, and shows no New ticket button or card × without one); ticket-writes.js fills it (REACHES gained `('web/ticket-writes.js', 'slot board.writes')`: tickets lists `board` in `fills` when it moves). `board.card` not offered (nothing fills it, per 5). Next phase should know: **phase 17 (context)** moves wb_context (fills `ticket.context`, a server slot tickets must offer while in place: add it to modules/tickets/module.json's `offers`, and have wb_tickets call `app.slots` instead of importing wb_context). The suite takes ~333 s (limit 720 s). User presses: Restart (the page reloads itself after). |
| 17 | done 2026-12-04 | "Restructure phase 17: related-context" | 184 tests pass. **Module named `related-context`**, not `context`: the plain word is quoted in core (diff line types, chat.js, wb_scopes), which test_boundaries counts as naming the module. `modules/related-context/`: module.json (title Related context; needs tickets (in place); server only: no scripts, styles, views, routes, data, config or offers), server/wb_context.py (fills `ticket.context` with `for_chat`; uses `wb_git.target_ref` instead of review's wb_compare), tests/test_wb_context.py (new: linked issues, earlier merges from a real clone, the block's sections, a failing lookup leaving its section out, the fill's cache). **Slots:** tickets (in place) now offers server slot `ticket.context` (`fill(ticket, workspace) → text`, '' for nothing); `wb_tickets.ticket_context(app, ticket, workspace)` joins the answers with a blank line after the description instead of importing wb_context. NOT_YET_MOVED lost wb_context.py. No rule changes. Next phase should know: **phase 18 (lessons)** moves wb_lessons + lessons.js and fills `review.top`, which review must offer while in place: add an `inPlace` `modules/review/module.json` (needs tickets, offers `review.top`) per section 4, and replace `[data-lessons-line]`. wb_lessons drafts in `app.repos.spare_folder()` (an APP_REACHES entry, or `app.service('repos')` if it needs repos). The suite takes ~357 s (limit 720 s). User presses: Restart (the page reloads itself after). |
| 18 | done 2026-12-04 | "Restructure phase 18: lessons" | 194 tests pass. `modules/lessons/`: module.json (title Review lessons; needs tickets, review (both in place) and repos; routes `GET /api/lessons`, `POST /api/lessons/find`, `/api/lessons/add`; data `lessons.json` (stays in data/); no config, views or offers), server/wb_lessons.py (clones and spare folder via `app.service('repos')`; its own `RESOLVING` copy instead of importing review's wb_reviews; reaches `app.review.store` and `app.tickets.ticket`: APP_REACHES gained `('lessons', 'review')`, `('lessons', 'tickets')`), web/lessons.js (fills `review.top`, id `lessons`, order 10; handles its own Lessons… click; `WB.lessons` is gone), web/lessons.css (its CSS section), tests/test_wb_lessons.py (new: outcomes, a ticket's numbers, CLAUDE.md section, overview, find with Claude stubbed, add once, no clone). **In-place review:** new `modules/review/module.json` (`inPlace`, needs tickets, offers `review.top`). **Slots:** review offers `review.top` (`{ id, order, render(element, ticket, ws) }`, drawn by review.js under its toolbar into `[data-review-top]`; `.review-top` and its fills are `display: contents`); `[data-lessons-line]` and `[data-open-lessons]` handling in review.js are gone. **Repos:** `spare_folder()` moved from wb_clones into the repos service (`Repos.spare_folder`; wb_clones' NoClones answers home). Core lost the import, the `FEATURES` entry, the script tag and the CSS. No rule changes. Next phase should know: **phase 19 (review)** drops `inPlace` from modules/review/module.json and lists its files (wb_review_tabs, wb_reviews, wb_compare, changes.js, compare.js, diff-view.js, diff-matches.js, threads.js, review.js and their CSS); Changes and Review tabs via a `ticket.tabs` slot tickets must offer; `chat.replied` and `chat.told` are already fills; it also fills `dashboard.attention` (REACHES entry goes; add `dashboard` to its `fills`). lessons' `('lessons', 'review')` APP_REACHES entry becomes `app.service('review')` with a service exposing `store`; consider giving review's service `RESOLVING` so lessons can drop its copy. The suite takes ~380 s (limit 720 s). User presses: Restart (the page reloads itself after). |
| 19 | done 2026-12-04 | "Restructure phase 19: code-review" | 194 tests pass. **Module named `code-review`** (title Review), not `review`: the plain word is quoted in core (chat.js's `'review'` message source, tickets.js's `'review'` stage), which test_boundaries counts as naming the module; lessons now needs `code-review`. `modules/code-review/` (no longer `inPlace`): module.json (needs tickets (in place); fills dashboard; routes the 11 review/changes/GitLab-thread routes; offers `review.top`; data `reviews` (stays in data/); no config or views), server/wb_reviews.py, wb_compare.py, wb_review_tabs.py (`Review` is its service, one per start via `the_review(app)`, exposing `store`; reaches `app.tickets`: APP_REACHES gained `('code-review', 'tickets')`; fills `chat.told`, `chat.replied`, `dashboard.attention`), web/compare.js, threads.js, diff-view.js, changes.js, review.js, diff-matches.js, new web/review-states.js (loading `/api/review-states` into core's `WB.state.reviewStates`, moved out of tickets.js; emits `review-states-loaded`; fills `dashboard.ticketRow` with only a `load`), web/code-review.css (every workbench.css rule naming a class only its scripts use; modifiers renamed so none is a plain word core uses: `.end`→`.tg-end`, `.diff.inline`→`.diff-inline`, `.channel.local/gitlab`→`.channel-local/-gitlab`, `.where`→`.thread-where`, `.composer-box.local/gitlab`→`.composer-local/-gitlab`, `.bar-track.handed`→`.bar-handed`, `.seen`→`.thread-seen` (moved after its neighbours so its green check still wins)), tests/test_wb_reviews.py and test_wb_compare.py (moved). Shared parts stay core's in workbench.css: the diff table (`.diff`, chat.js draws edits with it), `.tree`, `.thread`/`.comment-form` frames, `.suggestion`, the `ly-*` layer colours (the header's stages use them). Core lost the import, the `FEATURES` entry, `app.review`, six script tags and the CSS; wb_tickets/wb_commits/wb_ticket_writes use `wb_git.target_ref`. lessons: `app.service('code-review').store` (APP_REACHES lost `('lessons', 'review')`; it keeps its own `RESOLVING`, since `outcome()` has no app). **Slots:** tickets (in place) now offers `ticket.tabs` (`{ id, label, order, paneClass?, opensFirst?(ws) }`): workspace.js draws Ticket then the fills' buttons and panes `#ws-<id>`; a ticket opens on the first fill whose `opensFirst(ws)` is true, else Ticket; a wanted tab that isn't there falls back to Ticket. Core page events replace tickets' helpers for modules: `tab-count` (`{ tab, count, urgent }`, replaces `WB.setTabCount`) and `want-tab` (already there) instead of `WB.showWorkspaceTab`; the header's stage buttons only emit `want-compare` (Changes shows its own tab). `dashboard.ticketRow`'s `load` and `html` are optional. test_boundaries: NOT_YET_MOVED lost the 9 review files, REACHES lost wb_review_tabs' entry, APP_FEATURES lost `review`. Next phase should know: **phase 20 (tickets)** drops `inPlace` from modules/tickets/module.json and lists its files (wb_tickets, wb_commits, wb_ticket_writes, wb_ticket_folders, wb_skills, wb_testing, wb_clones?, tickets.js, workspace.js, ticket-chat.js, ticket-writes.js and the Tickets layout from index.html); its REACHES become `fills: [palette, dashboard, board]`; APP_REACHES' `tickets` entries (branch-health, code-review, dashboard, lessons, mentions, worktrees) become `app.service('tickets')`; worktrees ↔ tickets is mutual (see phase 11). Core still has `WB.state.reviewStates` (app.js) and tickets.js's review badge reads it. User presses: Restart (the page reloads itself after). |
| 20 | done 2026-12-04 | "Restructure phase 20: tickets" | 203 tests pass (tickets' own module tests: 23). `modules/tickets/` (no longer `inPlace`; no module is in place now): module.json (needs repos; **fills worktrees, palette, dashboard, board**; routes: the 23 ticket, start/switch/checkout, chat/new, commit/push/MR, testing, new/close ticket routes, plus `POST /api/worktree/open` and `/lend` (paths kept, moved from worktrees); offers `ticket.header`, `ticket.context`, `ticket.tabs`; data `started-from.json` (stays in data/); no config; its view is filled by tickets.js (it has `restore()`), so `views` is empty), server/wb_skills.py, wb_testing.py, wb_ticket_folders.py (`folders(app)`: the worktrees service or `NoWorktrees`), wb_tickets.py (`Tickets` is its service, one per start via `the_tickets(app)`), wb_commits.py, wb_ticket_writes.py; web/tickets.js (now also makes the Tickets layout (list, `#workspace`, splitters) and fills `bar` with the toggle/filter/status and, `end: true`, refresh/chat toggle; owns `WB.selectedTicket`, routing and `WB.state.selectedKey`; registers the `list` width), workspace.js, ticket-chat.js, ticket-writes.js, web/tickets.css (every workbench.css rule naming a class only tickets (and modules needing it) use; renamed so none is a plain word core uses: `.ticket`→`.ticket-card`, `.project`→`.ticket-project`, `.workspace`→`.ticket-page`, `.checked-out`→`.ticket-place`, `.pipeline`→`.ticket-pipeline` (dashboard.css follows), `.stage`→`.ws-stage` with `.has`→`.has-layer`, `.load-error .command`→`.load-command`), web/icons.svg (`i-tickets`), tests/test_wb_tickets.py (new: locate with no clone / clone / nowhere with worktrees off, worktree open/lend refused while off, ticket.context joined, check_send, started-from, failed pipelines, routes), test_wb_testing.py and test_wb_ticket_writes.py (moved). **Rule change:** `app.service(name)` now also answers for modules in `fills` (None while that one is off) — wb_modules' Handle and test_boundaries' service check; so tickets uses worktrees optionally and mentions (`fills: [tickets]`) asks it for `@app#7` notes. Worktrees no longer reaches tickets: its service has `open_for(workspace, iid, project)`/`lend_for(workspace)` (tickets' routes call them), Settings' worktree titles come straight from `wb_gitlab.tickets()`. Everyone else: `app.service('tickets')` (branch-health, code-review, dashboard, lessons). **Core:** wb_clones.py gone; workbench.py has no features left but wb_control (`app.repos/worktrees/tickets` gone); `GET /api/upload` (GitLab uploads, which core's Markdown shows) is now core's (`wb_app.gitlab_upload`). index.html lost the Tickets bar items, layout, icon and script tags (it's now the frame: bar with `#bar-fills`, spacer, new `#bar-end`; rail; `#chat-home`). app.js: panels hide generically (any saved `workbench.hide.<name>`), new `WB.resizable(name, { min, max, measureFrom, element, hides })` (core registers `chat`; tickets `list`; code-review's changes.js `tree`); `WB.route`/`WB.select`/`WB.selectedTicket` moved to tickets; core keeps the generic `WB.ticketKey/ticketQuery/ticketBody/labelChip/openTicket` and shared `WB.state.tickets/workspace/reviewStates`. views.js: `bar` fills may say `end: true`. lib: `wb_gitlab.board()` answers its issues under `issues` (was `tickets`; boards.js follows). test_boundaries: NOT_YET_MOVED, REACHES and APP_REACHES are empty. test_page: with Tickets off no view holds the chat panel unless it has its own place, and `#t/…` opens the Workbench view. Next phase should know: **phase 21** — the `inPlace` support in wb_modules, test_boot, test_page, test_boundaries and Settings → Modules ("Built in") is now unused: remove it or keep it documented; `APP_FEATURES` in test_boundaries still guards against `app.repos/worktrees/tickets` coming back. workbench.css still holds shared pieces tickets and others use (`.badge` and its states, `.layout`, `.split`, `.branch-icon`, the review channel tokens); `wb_control.CONTEXT` still to rewrite; docs/modules.md to write. The suite takes ~420 s (limit 720 s). User presses: Restart (the page reloads itself after). |
| 21 | done 2026-12-05 | "Restructure phase 21: finish" | 201 tests pass in 412 s (203 before, less InPlaceTest's 2 and the NOT_YET_MOVED check, plus test_core_alone). **The restructure is finished; docs/modules.md is now the reference** (how to write a module, every slot with what a fill gives, the rules); section 3's slot table above is the original plan and is out of date. `inPlace` is gone everywhere (wb_modules' KEYS/check/plan/switched/describe, Settings → Modules' "Built in" tag, test_boot, test_page, test_boundaries, test_modules' InPlaceTest). test_boundaries: NOT_YET_MOVED, REACHES, APP_FEATURES/APP_REACHES removed; the app-attribute check is now general (a module's Python never uses `app.<another module>` unless the core App has it); `setup.checks` dropped from `CORE_SLOTS` (nothing calls or fills it). New `test_boot.BootEachOffTest.test_core_alone`: every module off, page has no module parts, core routes answer, the only chat scope is `workbench`, `/api/workbench` answers (test_page's all-off set already checks the page boots clean). workbench.css: dead rules removed (task-list-item, review-counts, tool-icon, field-row, field.narrow, clones, more-options, start-config/config-field, setting-toggle), misleading section titles fixed; tickets' `.skill`/`.commits` moved to tickets.css as `.ticket-skill`/`.ticket-commits`; code-review's tree folders (`.tree .dir`), `.s-A/D/M/R`, `.diff .sign`, `.diff td.blank`, `.legend`, the `ly-*` tree dots moved to code-review.css. Kept as shared components (renaming ~300 uses of plain-word classes wasn't worth the risk): the diff table, `.tree`, `.thread`/`.comment-form`, `.compare`, `.progress`, `.reply`, `.files`, `.counts`, `.author`, `.badge`, `.seg`, `.chev`, `.link-button`, `.form-control`, `.field`, `.state-dot`, `.app-tag`, `.branch-icon`, and the review channel/layer tokens. `wb_control.CONTEXT` rewritten (local git repo, core + modules, docs/modules.md, the test command). wb_slots' docstring no longer mentions features not yet moved. No slot or rule changes beyond those. User presses: Restart (server files changed), then Reload. |
