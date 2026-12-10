# Spec: the page

The frame around every screen: rail, top bar, opening and closing screens, side panels, keys, Tokens, and the shared parts. Phase 3a.

## Looks like

| State | Mockup | Picture |
|---|---|---|
| As it opens | `e-ticket.html#355` | [1512](../screens/review-all.jpg), [1280](../screens/review-all-1280.jpg) |
| A screen open | `#355/git` | [Git](../screens/git.jpg) |
| Rail open | `#355/rail` | [rail](../screens/rail-open.jpg) |
| A side panel | `#355/log` | [run log](../screens/run-log.jpg) |
| Tokens | `#355/tokens` | [tokens](../screens/tokens.jpg) |
| My tickets, merge request, Pipelines, inside the page | `#355/tickets`, `/mr`, `/pipelines` | [list](../screens/my-tickets.jpg), [merge request](../screens/mr.jpg), [pipelines](../screens/pipelines.jpg) |
| Claude asks a question | the chat, as today | [question](../screens/chat-question.jpg) |
| Keys | `#355/keys` | [keys](../screens/keys.jpg) |
| Gloop's buttons | `gloop.html` | open it: they move |

## Shows

Each tab has three lines: its name, the fact that matters, a detail. First match wins.

| Tab | Fact | Detail |
|---|---|---|
| My tickets, ticket | `my-tickets.md` | |
| Merge request | Merged · Can merge (reviewer assigned, nothing blocks) · Open · No reviewer | into develop · approvals, as chips when more than one is needed. With a branch but no MR: "None yet", and it opens the form. Without a branch the tab isn't there |
| Git | No branch · Merged · Conflicts · Merge to commit · 2 uncommitted · 1 to push · All pushed · Branch ready | from develop · In your clone · "1 to push · 3 behind" · up to date |
| Run | Not running · Starting · Didn't start · the device | the configuration; "choose a device" |
| Pipelines | None yet · Running · Failed · Passed · Canceled | stages as chips; "starts on push" |
| Tasks | None run · Step 2 of 5 · Passed or Failed with the time · Stopped | steps as chips while running; the task's name |
| Tokens | cost | tokens, or "not used" |

While the app runs, the Run tab also has Reload, Log and Copy a screenshot. Reload is there only for a Flutter debug run; the screenshot only where the device can give one (`devices.md`, rule 24).

**Devices** is a phone button in core's own bar, on every view, with its panel: `devices.md`. It belongs to the Mac, not to the ticket, so it isn't one of these tabs.

## Does

- **Pressing a tab** opens its screen; pressing it again, Escape or "Back to the changes" closes it. That button reads "Back to the comments" when the list was
  open, "See the 2 changed files" the first time a ticket has changes, "Back to the ticket" without changes. Beside it: the file and line you'll return to.
- **A screen** is as tall as its content up to the full height. It grows while open and never shrinks under the pointer.
- **The rail** opens beside the page while code keeps 600px, else over it for one press. Collapsed by default; the choice is remembered.
- **A side panel** opens from the right over the chat. Escape closes it first, then the screen. Handing work over from it closes it, so the chat shows.
- **Run, Git and Pipelines** are off until the ticket is started, and say "Start the ticket first". Run is off once merged.
- **Address:** `#t/<ticket>/<screen or level>`. Back and Forward return to the same line.

### Keys

| | |
|---|---|
| `1` `2` `3` | All changes, Since I reviewed, Uncommitted |
| `J` `K` · `X` · `S` | next and previous file · mark reviewed and go on · side by side |
| `↑` `↓` · `C` | choose a line · comment on it |
| `N` `⇧N` · `V` · `A` · `E` | next and previous comment · all comments · answer · resolve a private one |
| `I` `M` `G` `D` `P` `T` `U` | ticket, merge request, Git, Run and devices, Pipelines, Tasks, Tokens |
| `O` · `B` · `Y` | My tickets · the last ticket · the next one stuck on you |
| `R` `⇧R` · `L` | hot reload, hot restart · log |
| `⌘↩` | add the comment; with none open, send the review |
| `/` · `Esc` · `?` | write to Claude · back · this list |

Single keys do nothing while typing or with ⌘, ⌃ or ⌥.

## Rules

1. **Kept per ticket:** level, line at the top, half-written comment, replies, the overall note, the chat message, the open screen and its
   scroll, the place in the comments list. Leaving and coming back changes none of it.
2. **The place is a line, not a scroll position:** file, line and its distance from the top. If the line is gone, the nearest one in that file; if the
   file is gone, the first file left to review.
3. **Redrawing keeps** focus, caret, selection and scroll.
4. **Escape closes one thing,** in this order: the list or rail, the side panel, typing, the screen, the comments list, "came from the list".
5. **Every screen shares one set of facts** about the ticket. After a push, the Git tab, pipeline, merge request and next step agree without a reload.
6. **Undo** shows for 7 seconds, other messages for about 4.

### Shared parts (core)

| Part | Rule |
|---|---|
| Chips | one per named thing, 2 to 12. `done`, `run`, `bad` (red, taller, square), waiting (outlined), `off` (skipped). Name and result on hover and focus. From pipelines' `Stagebar` |
| GitLab link | fox mark and reference, 24px high, right end of the title; "Open !177 on GitLab" |
| Public button | purple with a globe. Nothing private is purple |
| Gloop's button | `arm(job, about, line)`: the arm, what it's about for screen readers, the line on hover and focus. Reacts under a second, still with reduced motion. Drawing in `mockup/gloop-parts.js`; `web/gloop.js` needs a hook for limbs |
| Side panel, message with Undo | as above |

## When it goes wrong

- One tab's facts fail: that tab shows its last known fact, dimmed, with the time. The rest work.
- A part is turned off: its tab isn't there, and its key does nothing.
- A part throws: "This part failed" in its own screen.

## Already there / new

- There: the chat panel, rail, `WB.ui`, resources, the connection banner, the job drawer (`pipelines/web/job-drawer.js`) and run drawer (`app-run/web/ar-drawer.js`)
  to make one shared panel from, `ticket-cost` facts (`wb_ticket_cost.py`).
- New: the frame, top bar, `ticket.panels` and `ticket.centre`, keeping the place, the chips in core.

## Mockup only

- The Devices button is missing from `e-ticket.html`, and a ticket with a branch but no merge request has no merge request tab. Both are needed.
- Screens are iframes that post messages to each other. In the app they're components reading the same resources: copy no `postMessage`.
- Tokens' numbers are invented. The list of today's cost per ticket should come from what the dashboard already knows.
- The arms are Apple's emoji, drawn to a canvas: fine on a Mac.
