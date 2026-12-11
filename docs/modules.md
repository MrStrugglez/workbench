# Modules: how Workbench is put together

Workbench is a small core plus modules. Core is the frame of the page (the bar, the rail, the home of the chat
panel), the Workbench view and its chat, Settings, the chat machinery (chats, scopes, images, questions) and the
plumbing below. Every feature is a module in `modules/<name>/` that can be turned off in Settings → Modules (used from
the next restart) or removed, and the rest keeps working. With every module off, core alone still boots: the
Workbench view and its chat work.

The rules below are enforced by `tests/test_modules.py` (the manifests), `tests/test_boundaries.py` (between modules) and
`tests/test_layers.py` (inside one);
`tests/test_boot.py` and `tests/test_page.py` boot the real server once per module with it (and what needs it) off,
and once with all of them off.

## A module's folder

```
modules/<name>/
  module.json      what the module is (below)
  server/          its Python: one job per file, each listed in module.json
  web/             its scripts, styles and icons.svg, each listed; subfolders (a frame's files) are its own
  tests/           its tests (unittest); run with everything else
```

Its page files are served from `/m/<name>/web/…`. Its server files are imported under unique names
(`wbmod_<name>_<file>`), so two modules can both have a `wb_store.py`; while one module's files load they import each
other by plain name, in the order module.json lists them.

## Parts

A feature that only exists inside another module's is a **part** of it: an ordinary module in its parent's folder, with its
own switch, tests and failures. `modules/tickets/parts/review/` is the module `tickets-review`. It always needs its
parent (no need to say so), and Settings shows it under it.

- The parent never names its parts; it offers slots. A part reaches a sibling only through `needs` or `fills`.
- What two parts both need goes down, never sideways: to `server/lib/`, or to core's shared page parts.
- What something other than the parent uses isn't a part (pipelines, worktrees).

## Layers

New code is written in layers, so a rule can be tested without git, GitLab or a page. Older modules keep their shape until
someone has a reason to work in them; an empty layer has no folder.

```
server/domain/   rules and use cases: what may happen, in what order, what it means
server/data/     git, GitLab, files on disk, processes
server/*.py      routes, fills and the service: passes data/ into domain/ and answers
web/domain/      page-only logic: diff rows, word diff, reading a log line
web/state/       resources, shared signals, actions: the only place that calls the server
web/ui/          components: draw state, call actions
```

| Layer | May use | Never |
|---|---|---|
| `server/domain` | its own domain, plain Python | git, GitLab, files, processes, `app`, `wb_shared`, its `data/` |
| `server/data` | `server/lib`, its domain's plain values | `app`, deciding anything the user would call a rule |
| top of `server/` | both | rules of its own |
| `web/domain` | plain JavaScript | the DOM, the server, components |
| `web/state` | `WB.resource`, `WB.api`, signals, web/domain | components, the DOM |
| `web/ui` | web/state, web/domain, `WB.ui`, shared components | `WB.api`, `WB.resource` |

- **A use case is a function that is handed what it uses**: `push(git, gitlab, branch)`. Tests hand it fakes; nothing is patched.
- **A rule is written once, on the server.** The page shows its answer and never works it out again.
- A refusal in `domain/` is a plain value or a `ValueError`; the top of `server/` turns it into a `Conflict`.
- One job per file, about 300 lines at most. Server files of one module have different names, whatever their folder.

## module.json

```json
{
  "name": "my-module",
  "title": "My module",
  "about": "One line on what it does, shown in Settings → Modules.",
  "needs": ["tickets"],
  "fills": ["dashboard"],
  "server": ["server/wb_ticket_cost.py"],
  "scripts": ["web/my-module.js"],
  "styles": ["web/my-module.css"],
  "icons": "web/icons.svg",
  "views": [{ "id": "board", "label": "Board", "icon": "board", "group": "work", "order": 30, "title": "…" }],
  "routes": ["GET /api/my-module", "POST /api/my-module/do"],
  "offers": [],
  "data": [],
  "config": []
}
```

- `name`: the folder's name, lower case with dashes (a part's: `<parent>-<folder>`). Pick one that isn't a plain word core already says (`branch`,
  `review`, `context` were taken: the boundary test counts any quoted mention in core as naming the module).
- `needs`: modules that must be on; it's turned off with them, and loads after them. No cycles.
- `fills`: modules whose slots it fills or whose service it uses **if they're on**; never required.
- `server`, `scripts`, `styles`, `icons`: every file of the top of `server/` and `web/` and of their layers' folders, in load order.
- `views`: rail entries, each `{ id, label, icon, group (top, work, watch), order, title }`, optionally `hash`
  (other address prefixes it answers, like `["t/"]`), `heading`, `home`, `keepAlive`. A view's script registers it
  with `WB.registerView(id, { mount(element), unmount(element) })`.
- `routes`: every route its server files serve, as `"GET /api/x"` (a trailing `*` is a prefix).
- `offers`: the slots it owns, so fillers can be checked against it.
- `data`: paths inside `data/` it keeps. They're never deleted with the module: Settings lists them as "left behind"
  once it's off or gone, with Move to Trash. A new module uses `data/modules/<name>/`.
- `config`: the config.json keys it owns (no two modules may claim one).
- `was`: names it had before. It stays off if it was off under one of them. A renamed module goes on using its old data
  folder, and what an installed module declares in `data` is never offered for the Trash.

## Server files

Each file may define, all optional:

```python
def routes(app):   # {'GET /api/x': handler(query), 'POST /api/y': handler(body)}; every one listed in module.json
def fills(app):    # {'slot name': function}
def service(app):  # an object other modules get with app.service('<name>'); at most one file per module
def stop(app):     # called when the server stops
```

A handler answers a JSON value, `wb_shared.Raw(bytes, type)`, or raises (`wb_shared.Conflict` for a refusal the
user should see, `ValueError`/`LookupError` for a bad request). `app` is a handle on the core App (config,
`write_config`, chats, `send`, `waiting`, `slots`, `tracker`, …) plus `app.service(name)`, allowed only for modules
in `needs` (always there) and `fills` (None while that module is off). Make a service once per start
(`the_repos(app)` style) when routes and fills share it.

A module's Python imports only `server/lib/` (wb_git, wb_gitlab, wb_mr_conflicts, wb_merge_checks, wb_agents, wb_chat_log, wb_setup, wb_trace,
wb_usage), `wb_shared` and its own files. Never core's other files, never another module's: that goes through
`app.service`. A module that fails to import, or claims a route already taken, is marked failed (shown in red in
Settings with why) and the rest start without it and what needs it.

## Page scripts

**`docs/state.md` is the standard for the page**: components (Preact + htm through `WB.ui`), server data through
`WB.resource`, and how loading, results, empty states, errors and actions look. New scripts follow it;
`tests/test_state_rules.py` checks what it can.

Scripts are plain synchronous scripts, put in after core's in dependency order, so `WB.on('ready', …)` works as in
core. A module's scripts use `WB.*` names from core, from themselves and from modules in `needs`; one from a module in
`fills` only behind `?.` (`WB.palette?.whenView(…)`), since it may be off. Define what others may use as `WB.<name>`, and
nothing that clashes with core's.

Its CSS uses core's tokens (`var(--accent)`, …) and shared components (`.button`, `.chip`, `.badge`, `.seg`,
`.link-button`, `.form-control`, `.diff`, `.tree`, `.thread`, `.card`, …) from `web/workbench.css`, which holds only
tokens, shared components and core's own parts. A class of its own must not be a plain word core's text uses: prefix
it (`ticket-card`, `general-room`, `tc-cost`).

**Shared page parts** (core): `Chips`, `GitLabLink`, `PublicButton` and `data-line` (parts.js), `Arm` and `Hand`, Gloop's buttons (gloop-arms.js),
`WB.sidePanel` (side-panel.js), `WB.onEscape` and `useEscape` (escape.js: Escape closes one thing at a time), `WB.toast(html, kind, { undo })`,
and a log's lines read and drawn the way VS Code's debug console shows them: `WB.logRead(text)` (log-read.js) and `WB.ui.LogEntries({ entries, menu, ask })`,
`WB.logTokens`, `WB.logCopy`, `WB.logTokenClick` (log-view.js). On the server, `server/lib/wb_runs.py` (a command with its log and facts on disk,
stopping, tidying, recovering after a crash), `wb_tasks_json.py` (tasks.json as VS Code reads it) and `wb_build_errors.py` (a failed build's own words).
What's kept per ticket goes through `WB.tickets.kept(key, name)`; text the user writes through `WB.tickets.keptWords(key, name)`, which other windows show too and which is never dropped.

Events go through `WB.emit(name, detail)` / `WB.on(name, listener)`; each listener runs guarded, so one module's error
is reported once as a toast and the others still run.

## Slots

A slot is a named place where its owner lets others add to it, so the owner never names who fills it. A fill has an
`id` and an `order`, plus what the slot asks for.

Page (`web/slots.js`):

```js
WB.fill('ticket.header', { id: 'my-chip', order: 20, component: ({ ticket, ws }) => html`…` });
WB.slotItems('rail')                               // the fills, in order, for the owner
WB.renderSlot('ticket.header', container, ...args) // each fill draws into its own child, guarded
WB.callFill(slot, item, 'method', ...args)         // calls one fill's method, guarded
```

Server (`server/wb_slots.py`): fills come from `fills(app)`; the owner calls `app.slots.call(name, …)` (every answer),
`merged` (dicts merged), `flat` (lists joined) or `each` (every fill with its answer and whether it failed). A fill that raises is logged and skipped, except `Conflict`.

### Slots core offers

| Slot | Side | A fill gives | Filled by |
|---|---|---|---|
| `rail` | page | a view: from manifests' `views`; `restore()` for where its bare `#id` goes back to | every module with a view |
| `bar` | page | `{ id, order, render(element), end?, always? }`: header bar items (`data-for-view` for one view's; `always`: at the top of the sidebar while a view has a bar of its own) | tickets, palette, devices |
| `settings.sections` | page | `{ id, label, icon, order, open(kit) }`: a Settings section (settings.js says what `kit` is) | repos |
| `settings.rows.notifications` | page | a row in Notifications: `{ id, order, html(…) or open(kit) }` | popups |
| `settings.rows.chats` | page | a row in Chats | general |
| `chat.places` | page | where a chat lives: `{ id, view, label, about, icon, newLabel, placeholder, … }`, and components of its own for an empty chat (`Welcome`) and over the messages (`Above`); all in chat.js | core (Workbench), general, tickets |
| `chat.sending` | page | `{ id, order, refs(textarea) → [ref] }`: what a message carries besides text and images | palette (@ mentions) |
| `chat.userText` | page | `{ id, order, html(text, refs) → string }`: how a sent message is drawn; first answer wins | palette (@ mentions), tickets (the hand-over) |
| `chat.scopes` | server | `() → {name: spec}`: kinds of chat (label, purpose, folder, told, GitLab access; see wb_scopes) | general, tickets |
| `chat.told` | server | `() → {scope: words}`: more words for a kind of chat's prompt | tickets-review, tickets-run |
| `chat.incoming` | server | `(body) → {…}`: what a message carries along | palette (@ mentions) |
| `chat.replied` | server | `(chat, text)`: hears Claude's reply | tickets-review |
| `chat.turn` | server | `(chat, 'start' or 'end') → {…}`: hears a reply start and end (from the first word streamed, or the message sent, to the result); `'end'` is called off the reader thread after the `turn_end` event, and what it answers goes out as a `turn_changes` event (`of`: the turn_end's seq) that the page joins to it | tickets-review (the files before and after each reply) |
| `chat.turnEnd` | page | `{ id, order, component({ event, place }) }`: more at a reply's end in the chat, for a `turn_end` event with `changes` | tickets-review (See what changed) |
| `files.roots` | server | `() → [folder]`: folders a chat's file links may read | repos |
| `folders.shown` | server | `() → [folder]`: folders Settings may show in Finder | repos, general |
| `settings.values` | server | `() → {…}`: what Settings shows besides config.json | repos, general |
| `settings.save` | server | `(changes, config)`: puts its own keys into config; may answer a function to run after | repos, general, agents, worktrees |
| `agents.hidden` | server | `() → [id]`: Claude's agents to leave out | agents |
| `folder.busy` | server | `(folder) → [{ what, kind, refuses }]`: what's running in a folder, in words (`what`), and what can't be done there meanwhile (`refuses`: `pull`, `merge`, `lend`, `handBack`, `remove`, `switch`; core's `require_quiet` asks it too); asked by `app.busy_in`; also `run` (the run's id) and, for a Flutter debug app, `reloads` (the device's name) | tickets-run, tickets-tasks |

### Slots modules offer

| Owner | Slot | A fill gives | Filled by |
|---|---|---|---|
| tickets | `ticket.top` | old page only: `{ id, order, component({ ticket, ws }) }`: a bar above the ticket's title, seen from every tab | tickets-run |
| tickets | `ticket.header` | old page only: `{ id, order, component({ ticket, ws }) }` or `render(element, ticket, ws)` | pipelines |
| tickets | `ticket.band` | old page only: `{ id, order, component({ ticket, ws }) }`: a band between the header and the tabs, seen from every tab | tickets-merge-request |
| tickets | `ticket.tabs` | old page only: `{ id, label, order, paneClass?, opensFirst?(ws) }`; its pane is `#ws-<id>` | tickets-review, tickets-run |
| tickets | `ticket.panels` | the new page's tabs and screens: `{ id, order, label, press, screen, useTab({ ticket, ws }), tab?, beside?, size?, always?, plain?, was? }` (web/ui/frame.js says what each is) | tickets, tickets-git, tickets-merge-request, tickets-run, pipelines |
| tickets | `ticket.centre` | the new page's centre, once there's something to show: `{ id, shows({ ticket, ws }), component, useBack({ ticket, ws }), comments?(key, kind), was? }`; `comments` opens its comments at the one My tickets names (`answer`) or the first Claude answered (`answered`) | tickets-review |
| tickets | `ticket.facts` (server) | `(tickets) → {ticket key: facts}` for each ticket's next step: plain numbers, never a state or a line; a ticket left out, or a fill that throws, is not known (`wb_tickets_here.py` lists the facts) | tickets, tickets-git, tickets-review, tickets-run |
| tickets | `ticket.keys` | `{ id, order, keys: [{ press, label?, show?, command?, beside?, run(event) }] }`: single keys on the new page (`beside`: also while a log or the list of tickets lies over the centre); with `command` one pressed with ⌘ or ⌃, also while typing | tickets, tickets-run |
| tickets | `ticket.context` (server) | `(ticket, workspace) → text` for a ticket chat's first message | tickets (related context) |
| tickets | `ticket.pushed` (server) | `(project path, branch, MR iid or None)`: hears a branch pushed from Workbench | pipelines |
| dashboard | `dashboard.ticketRow` | `{ id, order, load?(), html?(ticketKey, { stage }) }` | tickets, tickets-review |
| dashboard | `dashboard.attention` (server) | `(tickets) → [item]`: what needs you besides chats' prompts | tickets, tickets-review |
| palette | `palette.sources` | `{ id, order, items() → [item] }` (palette.js says what an item is) | tickets |
| palette | `palette.actions` | `{ id, order, items() → [{ id, label, hint, icon, run(palette) }] }` | tickets |
| board | `board.writes` | `{ id, newTicket(…), closeTicket(…) }` | tickets |
| repos | `settings.rows.repos` | a row under Settings → Repos | worktrees |
| devices | `devices.users` (server) | `() → {device id: { label, about, since, starting, ticket, href }}`: whose app is on which device, for the rows and the bar's count | tickets-run |
| devices | `devices.release` (server) | `(device id)`: stops the app on that device before it's shut down, wiped or deleted; raises `Conflict` when it can't, and then nothing is done | tickets-run |
| devices | `devices.shot` (server) | `(device id, png bytes) → { path, … } or None`: keeps a screenshot for whoever has the device; None: only copied | tickets-run |

A slot is offered only when something fills it. Fill a module's slot only if it's in your `needs` or `fills`.

## Rules, in short

1. Core (everything outside `modules/`) never names a module: not its name or view ids, routes, files, `WB.*` names,
   CSS classes or slots. Core can't know whether one is on.
2. A module reaches only core, `server/lib/`, `wb_shared` and the modules in its `needs` (and `fills`, which may be
   off): through `app.service()`, their `WB.*` names and their slots. Never `app.<module>`.
3. Every file, route, data path, config key and slot is declared in module.json and claimed once.
4. Data is never deleted with a module, and nothing in `data/` is moved or rewritten.
5. Turning modules on or off takes effect on restart. Changes to a module's server files or module.json need
   Restart; changes to its `web/` need Reload.

## Adding a module

1. Make `modules/<name>/module.json` and the files it lists; give it tests in `tests/`.
2. Reach other modules only as above; offer a slot rather than calling into whoever might use it. Its page keeps to
   `docs/state.md`: data through resources, drawn by components, writes through `useAction`.
3. Run `python3 -I -m unittest discover -s tests -t .` (several minutes: each module is booted off once, with a page
   check) and fix what the manifest, boundary, boot and page tests say.
4. Restart Workbench. The module shows in Settings → Modules.

Removing one: delete its folder in a Workbench chat (it's in git, so it can come back), then Restart. Its data stays
and shows under "Left behind".
