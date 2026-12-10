# Ticket revamp, round 2: the user's feedback

The user tried `d-combined.html` and likes it ("a nice vibe"). This is what they want changed. Where it disagrees with
`brief.md` or `plan.md`, this wins.

## What they said

**Frame**
- Workbench's own side rail stays as it is today: it's the module drawer. It can be collapsed, as today.
- The ticket list keeps today's style, grouped by project, and collapses. Collapsed: the number, no title, with the
  ticket's state still easy to see.
- They like the top bar with the fat widgets that open into big dropdowns. Each should open almost full size, sized to its content,
  so it houses a whole screen and it's easy to swap between screens.
- **Workbench is a layer over GitLab.** What mirrors GitLab should look like GitLab, for sanity and reference, with
  Workbench's help laid over it.
- One standard way to open the GitLab version of anything: same look, same place, everywhere. No icon here and link there.

**Top tabs:** Ticket, Git, Run (with the device), Pipelines, Tasks, tokens.
- **Ticket** mirrors GitLab's issue page, plus Workbench components to change and improve it easily.
- **Git** is git alone: branch, worktree, history, commit, push, merging, conflicts, lending the branch to the clone. The
  most needed git functions, in a standard, practical git look. The last one looked strange. No pipelines in it.
- **Pipelines** is its own tab, laid out like GitLab and like Workbench's Pipelines view today.
- **Tasks** is a top tab of the ticket, not a rail view: tasks run on the ticket's repo. The last one had a lot going on; it
  must be easy to use.
- **Devices** gets a designer alone: easy, standard, practical, comfortable. Easily choose a platform and the usual
  devices, and manage emulators when needed.

**Logs** are side panels, as the app's run log is today. Tasks' log too.

**Review**
- Only three diff levels: **All changes** (pushed to uncommitted at once; used most), **Since I reviewed** (what changed
  in each file since they last reviewed it), **Uncommitted**. No Not pushed, no On GitLab.
- The map of files on the right, with its coloured blocks, stays.
- The file tree is always there on the left, the traditional way: they track what's checked in it and read the folder
  structure visually. Never hidden behind a button.

**Starting**
- A ticket with no work: the GitLab-like ticket in the centre, and on the right the chat's "Let Claude handle this one",
  as today, with the ways to start.
- Make branch, worktree and MR and have Claude start, in one easy go. Sometimes only the branch and MR, just as easily.

They also asked: review my opinion, and say if you have something better.

## How to treat it

- Draw what they asked for. If you think something else is better, say it in your report, at most three points, each with
  why. If it's small, show it as a variant beside, never instead.
- Still settled: two comment channels that never look alike; Claude never posts to GitLab; nothing is saved to GitLab
  without a press; buttons only, no automatic prompts; nothing typed or scrolled to is ever lost; the faults listed in
  plan.md under "Required by the retest"; the chat on the right as it is.
- Real tickets are often pasted emails (see `now/notstarted.png`), so the Ticket tab can't assume a template.
  Template sections are something Claude can turn a description into, not something every ticket has.

## Measures to watch

At 1512 wide the rail (196, collapsed about 56), tickets (about 280, collapsed about 64), file tree, code, map and chat
(about 424) compete. Code should keep at least 640px in the default state, and the page must say nothing it doesn't need to.

## Files

Each tab's screen is its own self-contained file, so designers can work at once. The frame shows it in an iframe.

| File | What |
|---|---|
| `e-ticket.html` | The frame: rail, ticket list, top bar, review, chat, starting, and the Ticket tab inside it |
| `panel-git.html` | Git |
| `panel-run.html` | Run and devices (also the device picker's other states) |
| `panel-tasks.html`, `panel-task-log.html` | Tasks, and its log side panel |
| `panel-pipelines.html` | Pipelines |

- A panel fills its window (about 1030×820 in the frame at 1512×945; about 800×680 at 1280×800), with background `#0d1117`,
  no title bar or close button of its own (the frame has them), and one scroller per column. Its states have `#hash`es.
- Panels talk to the frame with `parent.postMessage({ wb: … }, '*')`: `{ wb: 'close' }`, `{ wb: 'tab', tab: 'git' }`,
  `{ wb: 'drawer', src: 'panel-task-log.html#failed' }` (a side panel from the right, over the chat, as today's run log),
  `{ wb: 'drawer', src: null }`, `{ wb: 'say', text: '…' }` (the message a "Handle it, Claude" button sends to the chat),
  `{ wb: 'toast', text: '…' }`. Opened on its own, a panel shows what it would have sent as a small toast.
- Tokens and controls come from `d-combined.html`, so the parts look like one product.
- **The GitLab link** is the same everywhere: a small quiet button with GitLab's fox mark drawn in one colour and the
  item's own reference (`#355`, `!177`, `e93d5b8`, a pipeline's `#84757`), always at the right end of the item's title line,
  title "Open … on GitLab". Class `gl-link`. The frame's designer owns its look; others copy this one:
  `<a class="gl-link" title="Open !177 on GitLab"><svg width="13" height="13" viewBox="0 0 24 24" fill="currentColor"><path d="m12 21 4-12H8zM2 13l10 8L5 9zm20 0-10 8 7-12zM5 9h3L6 3zm14 0h-3l2-6z"/></svg>!177</a>`
  with `display:inline-flex;gap:5px;align-items:center;height:24px;padding:0 8px;border:1px solid #30363d;border-radius:6px;color:#8d96a0;font-size:12px`.
- Today's app, captured: `/tmp/wbshots/now/` (`notstarted`, `start-dialog`, `pipelines`, `pipeline-one`, `run`, `ticket-text`,
  `tickets`, `changes`).
- The mockup rules and `snap` in `brief.md` still hold. Write only your own files.

## After round 2: the user's answers

- The MR is made straight away when a ticket starts, and **not as a draft**. The user assigns a reviewer when ready for a review.
- Builds without a ticket stay in VS Code. The "run a task first" choice goes. One app per device.
- Claude's commit button: "Commit sensibly and push, Claude" only.
- Comments only in the main diff; the Git tab's diff is for looking.
- **The ticket list leaves the left side.** No collapsed strip either. It becomes another component that drops down from the
  top bar, the size the list on the left was: a quick panel for swapping tickets and seeing the list. The user isn't a fan of how
  tickets look today and wants this designed "to be perfect".
- The states must be very clearly defined, shown simply and easy to understand, and so must the logic for when a ticket
  changes state: `states.md`.
