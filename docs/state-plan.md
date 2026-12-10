# State on the page: the plan

Agreed 2026-12-07. It moves every part of Workbench onto the standard in `docs/state.md`: Preact
components, `WB.resource` for server data, one way of showing waiting, results, emptiness and failure. Along the way
it merges the small ticket modules into tickets, mentions into palette and the office into agents, and removes review lessons. Each phase is
built in its own chat, from this file; tick a phase off here when it's done.

## Decided (2026-12-07)

1. **Preact + htm + Signals**, vendored in `web/vendor/` as plain scripts: no build step, no Node. It replaces the
   hand-written redraws and gives keyed diffing, effects with cleanup and shared signals for free.
2. **`WB.resource`** (our own, ~200 lines) for server data: shared asks, stale answers dropped, cache, polite polling
   that never dies, backoff. No global store; each piece of data has its own key, which suits modules turned off.
3. **Errors by kind**, one connection banner for server / VPN / login; data you have is never wiped by a failure.
4. **Optimistic only for small toggles**; everything else waits with a busy button.
5. **Merges**: branch-health, ticket-cost and related-context into **tickets**; mentions into **palette**.
   office into **agents** (a Map | Office switch in the Agents view, `#agents/office`). **Lessons removed.**
   19 modules became 13.
6. **Polling stays for now**; one push channel is the last phase, to decide then.
7. **Converted one file at a time**: old `mount`/`render(element)` code keeps working beside components until phase 8.

## Why

An audit of every page script (2026-12-07) found the same causes behind the visual bugs:

1. **Polls redraw everything, changed or not** (twenty-odd `innerHTML` rebuilds on 3–15 s timers): menus and dropdowns
   close, focus and selection go, Gloops restart, busy buttons come back enabled. Worst: Agents (3 s), the pipeline
   page (5 s, because "x ago" text changes the markup), the job drawer (3 s), the chat picker (rebuilt every 3 s by
   General's poll), the ticket header (every chat turn), the Changes file tree (scroll jumps to the top).
2. **One failed request wipes good data**: a VPN blip during the ticket list's poll replaces the list and the open
   ticket with an error screen; Board, Loose, Packages, Pipelines and Agents' trace do the same.
3. **Polls die after one error** (Pipelines, the Pipeline tab, the job drawer): after a restart a "Running" page is
   frozen and doesn't say so.
4. **Silent failures and endless spinners**: 24 empty `catch {}`; Dashboard cards and "Looking for agents…" spin
   forever after an error; Repos' GitLab rows say "Loading…" forever; Worktrees says "None yet" when it failed.
5. **Actions without busy states** (Allow/Deny, Send answer, thread actions, local comments, Hand back, moving a
   branch): no feedback, double clicks send twice.
6. **Races**: answers landing after you switched ticket or view draw the old data; timers pile up.
7. **Every module solves it differently**; good answers exist once each (pipeline-store's cache, Board's optimistic
   moves, Changes' fingerprint check, palette keeping old results, popups' keyed updates).

## Phases

### 1. Foundations (core)

- **Vendor** Preact, preact/hooks, htm and @preact/signals as UMD scripts in `web/vendor/`, pinned, with source URLs
  and SHA-256s in `web/vendor/README.md`; loaded first by `index.html`. `web/ui.js` puts them on `WB.ui`.
- **`web/resource.js`**: `WB.resource` and `useResource`.
- **`web/ui/`**: `Loaded`, `ErrorPanel`, `Empty`, skeletons, the Stale note; `useAction` and `ActButton`; `Ago` and
  `Since` on one shared clock; `Html`; `useEvent`, `useEvery`, `useHash`; error boundaries for fills.
- **`web/connection.js`**: the connection banner.
- **`web/app.js`**: `WB.api` timeout, signal, error kinds, readable messages; `WB.off`; `WB.quiet`; `WB.dialog`
  actions on the shared action machinery.
- **`web/views.js`, `web/slots.js`**: views may register `{ component }`, fills may give `component`; both rendered
  inside error boundaries and unmounted properly.
- **`web/workbench.css`**: the waiting visuals in `docs/state.md`.
- **`server/workbench.py`**: a catch-all in `run()` answering any unexpected exception as 500 JSON (logged), and
  `LookupError` as 404 as `docs/modules.md` says.
- **Docs and rules**: `docs/modules.md` points to `docs/state.md`, slot tables name each slot's props;
  `server/wb_control.py`'s description of `web/` ("no build step or libraries") becomes "no build step; Preact, htm
  and Signals vendored in web/vendor/"; `tests/test_state_rules.py` added with every current script on an allow-list
  that only shrinks; `tests/test_boundaries.py` treats `WB.ui` as core.
- **Proof**: the Workbench view's "Server log" card converted as the first real component; page check boots clean.

### 2. Merges and removal

Done before the conversion, so each file is converted once. For each merge: the files move into the target module
(server files keep their names unless they clash), and its `module.json` takes over the routes, `data` paths (never
moved on disk), `config` keys, fills and tests. Slots that only existed between the two become plain calls.

- **tickets** ← branch-health (the header chip and Fetch), ticket-cost (header chip, Dashboard rows),
  related-context (the `ticket.context` fill becomes a direct call; the slot stays for others).
- **palette** ← mentions (the @ menu, `chat.sending` and `chat.userText` fills, its routes).
- **agents** ← office: no rail entry of its own; the Agents view gets a Map | Office switch in its toolbar
  (remembered), and `#office` / `#agents/office` open it. The office engine stays generated by
  `tools/port-office.js`, whose output path moves to `modules/agents/web/office/engine/`.
- **lessons removed**: its folder deleted (it's in git); its data shows under "Left behind"; code-review stops
  offering `review.top` (lessons was its only filler).
- Old names in a saved `modulesOff` are ignored, and turning tickets or palette off turns off what was merged in.
  Check `wb_modules` copes with a `modulesOff` naming a module that no longer exists.
- Tests: the merged modules' tests move with them; boot and page checks with each module off still pass.

### 3. Core's own panels

- `chat.js` split (log, composer, picker, header) into components: a waiting state while a chat's history replays;
  EventSource `onerror` → "Reconnecting…" and resume from the last `seq`; Allow / Deny / Send answer through
  `useAction` (questions locked while sending); Stop and the mode select report failure and revert; the picker
  redraws only when its chats change.
- `chats.js`: `WB.resource('core chats', { every: 4000 })`, `WB.state.chats` its mirror.
- `questions.js`, `scope.js`, `images.js`, `viewer.js` (error reset per item), `file-links.js` (readable errors),
  `menu.js`, `dropdown.js`, `rail.js`.
- `settings.js`: waiting state; a second open focuses the first; sections as components (typed text in other forms
  survives); clipboard failures reported.
- `workbench.js`: info and log as resources; checks and rebuild through `useAction`.

### 4. Tickets (with what was merged in)

- `tickets.js`: `'tickets list'` resource (every 120 s); a failed poll is a Stale note, the error panel only on a
  first load; keyed list (an open branch select stays open); zero tickets empties the workspace properly; projects
  as a resource.
- `workspace.js` split (header, actions, tabs, setup) into components: `'tickets workspace <key>'` resource; header
  chips no longer reload or blink on each refresh; `tab-shown` only when the tab really changes; ↻ shows refreshing;
  a failed reload keeps the header with a Stale note; setup polling via `every`; Hand back, Open worktree, move
  branch and MR target through `useAction`; branch lists report failures.
- `ticket-writes.js`: a failed reload after a save is a Stale note, not a wiped page.
- Branch health and cost chips: resources per ticket, drawn from cache with their space kept; Fetch via `ActButton`.

### 5. Code review

- `changes.js` split (toolbar, file tree, file, comments): resources for changes, review, MR threads and the full
  diff, keyed by ticket, keeping the fingerprint check as the poll; the tree keeps its scroll and the diff its
  selection and find highlights; ↻ shows progress; local comments and Reviewed (optimistic) through `useAction`;
  marking a folder reviewed is one request, or shows progress and locks the box.
- `threads.js`: every thread action through `useAction`; a failed refresh after a post isn't the post's error.
- `review.js`: keyed list keeps the focused card, so j/k work after r/e/h.
- `compare.js`, `diff-view.js`, `word-diff.js`, `diff-matches.js`, `review-states.js` (a resource).

### 6. Watch views

- `agents.js`, `agent-map.js` split: agents and trace as resources (one ask at a time, stale answers dropped); Gloops
  keep moving, trace text stays selectable; errors never stuck on "Looking for agents…".
- Pipelines (`pipelines.js`, `pipeline-tab.js`, `pipeline-graph.js`, `pipeline-health.js`, `pipeline-run.js`,
  `job-drawer.js`, `job-log.js`): `WB.pipelineStore` becomes resources; times as `Ago`/`Since`; polls never die;
  errors keep the cached page; Cancel stays busy; a failed run pick un-dims; the rail badge keeps its last count.
- `packages.js`: resources; "Ask GitLab again" refreshes open tags and files too.
- `dashboard.js`: each card its own resource with its own failure and empty state; Allow/Deny through `useAction`.
- `boards.js`, `board-ages.js`: resources; columns keep scroll and drags; a failed refresh keeps the board.

### 7. Everything else

- `general.js` (stops rebuilding the chat picker), `loose.js` (Check again via `useAction`; errors keep the cards),
  `repos.js` (error state for setup; removing a root or repo asks first), `worktree-settings.js` (refreshed, not
  cleared, after saves; failure isn't "None yet"), `palette.js` + the merged mentions (stale searches dropped; no
  writes to `WB.state` it doesn't own), `popups.js` (waiting list as a resource), `office.js` (wrapper only; the
  engine is generated).

### 8. Lock it in

- Allow-list in `tests/test_state_rules.py` empty. It checks every page script: no `innerHTML`, no `setInterval`, no
  empty `catch`, no `mount`/`render(element)` registrations, files under 400 lines.
- Core drops the old `mount`/`unmount` and `render(element)` paths and the `*-loaded` events nothing listens to.
- Walk-through, view by view, with the server stopped, the VPN off and glab logged out.

### 9. Push instead of poll (decide then)

One `GET /api/changes/events` stream saying which resource keys changed (chats, tickets, a workspace, review state,
watched pipelines), so the page asks only then; polling stays as the fallback. Only `resource.js` and the server
change.

## Status
- [x] Plan reviewed (2026-12-07)
- [x] Phase 1: foundations (2026-12-07)
- [x] Phase 2: merges and removal (2026-12-07)
- [x] Phase 3: core's panels (2026-12-07)
- [x] Phase 4: tickets (2026-12-07)
- [x] Phase 5: code review (2026-12-07)
- [x] Phase 6: watch views (2026-12-07)
- [x] Phase 7: everything else (2026-12-07)
- [x] Phase 8: lock it in (2026-12-07): ALLOWED is empty (gloop.js, a drawing engine, is a standing exception
  beside the core pieces). Kept on purpose: `render(element, …)` fills (pipelines' header pill, Settings rows' html) and
  the `*-loaded` events, which tickets fires on every answer because code-review and review-states use them as
  refresh triggers. Still to do by hand: the walk-through with the server stopped, the VPN off and glab logged out.
- [ ] Phase 9: push (decide)
