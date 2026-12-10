# State on the page: the standard

How every part of Workbench (core and modules) draws itself, loads data, keeps it fresh, and shows waiting, failure
and emptiness. The goal is a page that feels like a native app: it never blinks, never loses your place, always says
what it's doing, and never sits silently on stale or broken data.

`docs/state-plan.md` is the plan that moves the existing code onto this standard. `tests/test_state_rules.py` checks
the parts of it a test can see; `tests/test_state_core.py` checks the pieces themselves in a real page.

## The pieces

| Piece | What it is for | Where |
|---|---|---|
| **Preact + htm** | drawing: components written as tagged templates, redrawn by diffing, so nothing you're doing is lost | `web/vendor/` (as-is, never edited) |
| **Signals** | state shared between components and modules | `web/vendor/` |
| **`WB.resource`** | data from the server: loaded once, shared, cached, kept fresh, never stale | `web/resource.js` |
| **Core components** | the five states, actions, ticking times, the connection banner | `web/ui.js`, `loaded.js`, `act.js`, `clock.js`, `connection.js` |

There's still no build step and no Node: the vendored files are plain scripts loaded before core's, pinned to one
version, with where they came from and their checksums in `web/vendor/README.md`. Nobody reads or edits them; to
upgrade, replace the files and the README together.

Everything a script needs is on `WB.ui`:

```js
const { html, render, useState, useEffect, useRef, useMemo, signal, computed, effect, batch } = WB.ui;
const { useResource, useAction, useEvent, useEvery } = WB.ui;               // Workbench's own hooks
const { Loaded, ActButton, Ago, Since, ErrorPanel, Empty, Skeleton, Html, Icon, Slot } = WB.ui; // Workbench's own parts
```

## Writing a component

```js
(() => {
  const { html, useResource, Loaded, ActButton, Ago } = WB.ui;

  function PipelinePage({ project, id }) {
    const pipeline = WB.pipelines.one(project, id);           // a WB.resource
    return html`<${Loaded} resource=${pipeline} skeleton="rows"
        empty=${(p) => !p.jobs.length && 'No jobs in this pipeline.'}>
      ${(p) => html`
        <header class="pl-head">
          <h2>${p.ref}</h2> <span class="muted">started <${Ago} at=${p.createdAt} /></span>
          <${ActButton} task=${() => WB.api('/api/pipelines/retry', { project, id })} then=${[pipeline]} busy="Retrying…">Retry<//>
        </header>
        <ul>${p.jobs.map((job) => html`<${JobRow} key=${job.id} job=${job} />`)}</ul>`}
    <//>`;
  }

  WB.registerView('pipelines', { component: PipelinePage });
})();
```

- One component family per file, files under ~300 lines. A file that grows past that splits by part of the screen.
- Lists always have `key=` (the item's id), never the index.
- HTML from `WB.markdown` or the highlighter goes in through `<${Html} html=${…} />` (`innerRef` for its element), never
  `innerHTML`.
- Changing insides of a `WB.dialog` are a component: `WB.mountInDialog(dialog, element, Component, props)`, taken out
  when the dialog closes (`dialog.onClose(fn)` hears that).
- Wrap a `<select>` in its own `<span>`: `dropdown.js` puts its button beside every select, and the span keeps that
  extra node out of what Preact compares.
- Classes are the module's own prefixed ones and core's shared components, as now (`docs/modules.md`).

### Views and slots

- A view registers `{ component }` (it gets `{ hash }` as props); core renders it into its pane when shown and
  unmounts it when you leave (unless `keepAlive`), so every effect's cleanup runs.
- A page slot's fill may give `component` instead of `render(element, …)`. An owner made of components draws the
  slot with `<${Slot} name="owner.place" props=${{ … }} args=${[…]} />`: component fills get `props`, older render
  fills get `render(element, ...args)`. (An owner still on `WB.renderSlot` gives component fills `{ args }`.) Each
  fill is drawn in its own error boundary: one that throws shows "This part failed" in its own place, reported once,
  and the rest still draws.
- `render(element, …)` fills and `mount`/`unmount` views still work while the plan moves everything over; new code
  uses components.

## Where state lives

| Kind of state | Lives in | Example |
|---|---|---|
| From the server | a `WB.resource` | tickets, a workspace, a pipeline, the chats list |
| Only this component's, gone when it goes | `useState` | a menu open, a draft, a fold, the hovered row |
| Shared by components or modules, not from the server | a `signal`, exposed as `WB.<name>.<thing>` | the selected ticket, the chosen project, the Compare base |
| Remembered between visits | a signal saved to `localStorage` by an `effect` (key `workbench.<module>.<what>`) | the chosen project, a panel's width |
| In the address | `location.hash`; read through `WB.ui.useHash()` | the open ticket, the open pipeline |

Rules:

- One owner per piece of state. Others read it; only the owner (or the action that writes it) changes it.
- Never copy server data into `useState`: read it from the resource each time. Derived values are `computed` or
  `useMemo`.
- `WB.state.*` stays as a read-only mirror of core's shared resources, for old code, until the plan ends.
- A module that shares a resource or signal exposes it as `WB.<name>.…`; other modules use it only under the usual
  needs/fills rules.

## Data from the server: `WB.resource`

```js
const pipeline = WB.resource(`pipelines one ${project} ${id}`, {
  url: `/api/pipelines/one?project=${encodeURIComponent(project)}&id=${id}`,  // or load: (signal) => promise
  every: (data) => (data?.running ? 5000 : 60000),                          // optional: keep fresh while watched
  fresh: 30000,                                                               // reuse without asking for this long
});

pipeline.state.value   // a signal: { status: 'idle' | 'waiting' | 'ready' | 'failed', data, error, at, refreshing, stale }
useResource(pipeline)  // the same, in a component, which also counts as watching it
pipeline.load()        // ask now (shared with any ask already out); resolves to the data
pipeline.set(data)     // put data in (a write that answered with it)
pipeline.change(fn)    // optimistic edit: fn(data) → new data; returns undo()
pipeline.forget()      // drop it, so the next watcher loads afresh
```

Calling `WB.resource` again with the same key returns the same resource. Keys are
`'<module or core part> <what> <ids…>'`. What it does, so no module has to:

- **One ask at a time per key**; a second `load()` shares the one out.
- **No stale answers**: an answer older than the latest ask is dropped.
- **Kept between visits**: the last 200 stay after nobody watches them, so coming back draws at once, then refreshes
  if older than `fresh`. Hovering a link may `load()` ahead (pipelines already do).
- **Only changes when the data does** (compared as JSON), so nothing redraws for an identical answer.
- **Asks as soon as something watches it** (and it has nothing fresh): read `state.value` without watching when you
  only want to show what's there.
- **Polls politely**: only while watched and the window is visible, never two at once, again at once when the window
  comes back or the connection returns; after a failure it backs off (×2, up to 5 min) and **never stops**.
- **Feeds the connection banner** with `offline`, `network` and `login` failures and with successes.

## The five states: `<Loaded>`

Anything that loads data shows one of these, always designed, never by chance. `<${Loaded} resource=…>` does it:

| State | When | What you see |
|---|---|---|
| **Waiting** | first load, nothing to show yet | a skeleton the shape of what's coming (`skeleton="rows" | "cards" | "text"` or your own), after 150 ms; nothing before that, so fast answers never flash |
| **Result** | data | the children, given the data |
| **Refreshing** | data shown, you asked again | the data, untouched, plus a thin moving line at the top; only when you asked (↻, a click), never for a background poll |
| **Empty** | `empty(data)` gives a sentence | that sentence, and the action that fills it when there is one ("No pipelines on this branch yet. Push to start one.") |
| **Failed** | no data and the load failed | `<ErrorPanel>`: what failed in plain words, what to do (by kind, below), the command to copy if any, **Try again** |
| **Stale** | data shown and a refresh failed | the data, untouched, plus "Couldn't refresh · 2 min ago · Retry" in the corner. Never a toast, never wiping the data |

**Data you already have is never replaced by a spinner or an error.** Only a first load may show either.

## Talking to the server: `WB.api`

`WB.api(path, body, { signal, timeout })`: as before, plus a timeout (reads give up after 60 s; writes, which may run
Claude, tests or a build, wait as long as they take unless given one), an `AbortSignal`, and every failure an `Error`
with a readable `message` (never `Unexpected token <`) and a `kind`:

| `kind` | Meaning | Comes from |
|---|---|---|
| `offline` | the Workbench server didn't answer | fetch failed |
| `timeout` | no answer in time | the timeout |
| `aborted` | stopped by its `signal` (nobody shows these) | the signal |
| `login` | glab isn't logged in / token expired | 503 from `GitLabError` |
| `network` | GitLab unreachable (VPN) | 503 from `GitLabError` |
| `glab` | glab isn't installed | 503 from `GitLabError` |
| `refused` | the server or GitLab said no, for a reason you should read | 409 `Conflict`, other 503s |
| `notfound` | no such thing | 404 |
| `broken` | a bug, or an answer that couldn't be read | 500 and anything else |

The server answers every failure as JSON, including unexpected exceptions (500, logged), so the page never takes a
server bug for "server down".

## Doing things: `useAction` and `<ActButton>`

Every button, menu item, form submit and shortcut that writes something:

```js
const retry = useAction(() => WB.api('/api/pipelines/retry', { project, id }), {
  then: [pipeline],                    // resources to load again; the action ends only once they have
  done: 'Retried',                     // optional toast on success
  optimistic: () => pipeline.change(…) // optional: change at once, undone if it fails
});
retry.run(); retry.busy; retry.error;  // or <ActButton task=… then=… busy="Retrying…">Retry<//>
```

- Busy at once (`aria-busy`, disabled, a spinner in place of the icon, label kept); a second press, click or
  ⌘Enter does nothing until it's done. `act="<key>"` keeps it busy across a redraw that makes a new button; other
  attributes (`data-*`) go on the button; `optimistic` gets `run`'s arguments.
- The error shows beside it: `<ActButton>` and forms show `retry.error` under themselves; a dialog shows it in its
  error box; a toast only when there's nowhere else. Never silently.
- If the write succeeded but a `then` refresh failed, that's the resource's Stale note, not the action's error, so
  nobody is invited to post twice.
- **Optimistic** only for small, local, nearly-always-fine changes (Reviewed, Watch, moving a board card, filters,
  toggles). **Wait** for anything that creates what others see, talks to GitLab with your name, or can't be undone
  (posting, creating a ticket, pushing, deleting, running a pipeline). Anything that deletes or is seen by others
  asks first, naming exactly what will happen.

`WB.dialog` actions keep working and use the same machinery.

## Errors: where each one goes

| What failed | Where it shows |
|---|---|
| A first load | the panel's `<ErrorPanel>`, with Try again |
| A refresh (yours or a poll's) | the Stale note; the connection banner if it's the connection |
| An action you took | beside it (form, dialog); a toast only if there's nowhere else |
| A refusal (`refused`) | as an action's error, in the server's words |
| A component that threw | its error boundary: "This part failed", reported once as a toast with the file |
| Optional extras (a cost chip, an age badge) | nothing visible; `WB.quiet(error, 'what')` logs it |

No empty `catch {}`: a failure that truly doesn't matter goes through `WB.quiet(error, 'what')`.

### The connection banner

One strip under the bar, owned by core, for trouble that isn't one panel's:

- **Server not answering** (two `offline`s in a row): "Reconnecting…" with when it last answered. When any request
  succeeds it goes, and every watched resource asks again.
- **GitLab unreachable** (`network`): "Can't reach gitlab.example.com. Is the VPN connected?" · Try again.
- **GitLab login** (`login`, `glab`): the server's sentence and the command to run.

Panels failing for one of these say one short line ("Waiting for GitLab") instead of repeating the banner.

## Redrawing: what never happens

Preact's diffing keeps unchanged DOM, so these come for free as long as lists have keys and state lives in the right
place:

- A poll never redraws what hasn't changed; times tick through `<${Ago} at=…/>` and `<${Since} at=…/>` (one shared
  clock signal), not by redrawing whole panels.
- A redraw never loses focus, caret, selection, scroll, an open menu or dropdown, an open fold, typed text, hover, a
  running animation or a busy button.
- Nothing redraws text you're typing in: when its data changes under a draft, the panel shows "Changed: refresh".
- Nothing jumps: skeletons are the size of what replaces them, and late extras keep their space.

## Events

- An event says something **happened** (`review-changed`, `chat-turn-ended`, `pipeline-pushed`); components hear
  one with `useEvent(name, fn)`, removed when they go.
- Data being loaded is not an event: watch the resource. The older `*-loaded` events stay for code that uses them as
  triggers (tickets' fire on every answer; the rest only on a change).
- After a write, the writer names what it changed (`then:`); everything watching those follows by itself.
- Timers in components are `useEvery(ms, fn)` (paused while the window is hidden), never `setInterval`.

## Waiting visuals (`workbench.css`)

`.skeleton` (+ `-row`, `-card`, `-text`), `.is-refreshing`, `.stale-note`, `.error-panel`, `.empty` with an action,
`[aria-busy="true"]` buttons, `.connection-banner`, `.part-failed`. Shimmer and the refresh line respect
`prefers-reduced-motion`. Nothing fades in on a refresh; first-time content may fade in (120 ms).

## A checklist for anything new

1. Components with `html`, files under ~300 lines (the test stops at 400), keyed lists.
2. Server data from a `WB.resource` with a key; `every` only if it changes without you.
3. Drawn through `<Loaded>`, with a skeleton, an empty sentence and wording for failure.
4. Every write through `useAction` / `<ActButton>` / a dialog action, naming what it refreshes.
5. State in the right place (the table above); times as `<Ago>` / `<Since>`.
6. No `setInterval`, no `innerHTML`, no empty `catch`.
7. Turn the server off, the VPN off, and log glab out: the first load, a refresh and an action each say the right
   thing, and it all recovers by itself.
