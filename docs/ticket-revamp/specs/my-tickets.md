# Spec: My tickets

The square tab with its dropdown, the large ticket tab beside it, and the state and next step every screen shares. Phase 3b.

The rules of states, next steps, their order and the board, with 50 test cases: **`states.md`**. This file says where the facts come from, how they're shown and what the controls do.

## Looks like

| State | Mockup | Picture |
|---|---|---|
| In the page, 1512 | `e-ticket.html#355/tickets` | [picture](../screens/my-tickets-page.jpg) |
| A usual day | `panel-tickets.html#typical` | [picture](../screens/my-tickets-typical.jpg) |
| The user's real tickets | `#real` | [picture](../screens/my-tickets-real.jpg) |
| Nothing needs you | `#quiet` | [picture](../screens/my-tickets-quiet.jpg) |
| 25 tickets: it scrolls | `#many` | [picture](../screens/my-tickets-many.jpg) |
| One project: no project names | `#one` | [picture](../screens/my-tickets-one.jpg) |
| Filtering | `#filter` | [picture](../screens/my-tickets-filter.jpg) |
| Nothing found | `#nothing` | [picture](../screens/my-tickets-nothing.jpg) |
| GitLab can't be reached | `#offline` | [picture](../screens/my-tickets-offline.jpg) |
| First load | `#loading` | [picture](../screens/my-tickets-loading.jpg) |
| Merged, unfolded | `#testing` | [picture](../screens/my-tickets-testing.jpg) |
| Handing several to testing | `#hand` | [picture](../screens/my-tickets-hand.jpg) |
| How states work | `#how` | [picture](../screens/my-tickets-how.jpg) |
| Closed: only the two tabs | `#closed` | [picture](../screens/my-tickets-closed.jpg) |
| Both tabs in every state and width, the chips, the Dashboard's rows | `#language` | [picture](../screens/my-tickets-parts.jpg) |
| The large tab at 1280, as it must become | none | [picture](../screens/my-tickets-narrow-proposed.jpg); the mockup's is [this](../screens/my-tickets-narrow.jpg) |

### Sizes

| Part | Size |
|---|---|
| Square tab | 76 × 64px. With the amber strip: 40px for My tickets, 24px for the strip |
| Large tab | 64px high, takes the width the other tabs leave, at least 150px |
| Dropdown | 392px wide, left edge on the square's, directly under the bar. As tall as its content, at most the window less 85px |
| State chips | four, 8px high: 9px wide in lists and the bar, 13px on screens and the Dashboard. Before: dim. Here: bright. Ahead: outlined. The word is always beside them |

Colours: Assigned grey, In progress blue, In review teal, Merged purple. The chips' shape alone tells them apart.

## Shows

### The square tab

List icon, small arrow, "My tickets". Under it, only when **another** ticket is stuck on you, the amber strip: an icon for the reason, `#14`, and `+1` for how many more are stuck.
Icons: question (line 1), two arrows (3, 4), cross (5), speech bubble (6, 7). On hover: every stuck ticket with its line, and the key.

### The large tab

State chips and word · the next step with "+5", amber when stuck · number and title. With unsaved text on the ticket screen, "Text not saved" stands in place of the next step.
On hover: the whole title and every line of the next step.

| Width of the tab | Layout |
|---|---|
| over 255px | state on the left and next step at the right of line 1; the title on lines 2 and 3 |
| 255px or less | state; title on **one** line, cut with "…"; next step on line 3 |

The second row is new: the mockup hides the next step there, which is every day at 1280 with the app running (177px). Measure the tab, not the window. Nothing else in the bar changes.

### The dropdown

Filter · groups · Merged, folded · New ticket, Board, How states work.

| Group, in this order | Holds | A row |
|---|---|---|
| Your turn | next step is yours; Assigned tickets only when stuck | state, project; number and title on up to two lines; next step; the device its app runs on |
| Claude's turn | Claude is working | the same, with Gloop's dot |
| Waiting | next step is someone else's, or empty | the same |
| Assigned | not started | number, title, project |
| Merged | merged, unless Claude asks or works: then it's in the groups above | number, title, project, next step |

- Each group has its count and is left out when empty. Headings stay at the top while scrolling. Order inside: `states.md`, part 4.
- The project's last path part shows only when your tickets are in more than one project.
- The open ticket is marked blue. If it's in folded Merged, its row shows anyway.
- "Nothing needs you." stands on top when Your turn is empty and you aren't filtering.
- Beside Merged: "Hand 3 to testing…" when three can be handed over. "All handed over" when every one is waiting for testing. Otherwise nothing.

### Where each fact comes from

"GitLab: list" and "GitLab: MRs" are the two calls under Keeping it fresh.

| Fact | Source |
|---|---|
| number, title, project, labels, description, assigned to you, open | GitLab: list |
| which MRs are the ticket's | GitLab: related MRs per ticket, only when needed (below), then `states.md` part 1 |
| MR: state, draft, author, assignees, branches, when merged, merge status, conflicts, set to merge by itself | GitLab: MRs |
| reviewers and what each said, approvals | GitLab: MRs (`reviewers.mergeRequestInteraction`, `approvedBy`) |
| newest pipeline | GitLab: MRs (`headPipeline`) |
| open threads: who started each, who spoke last and when | GitLab: MRs (discussions and their notes) |
| pushed since changes were asked for | GitLab: MRs: the reviewer's "requested changes" system note is older than the last "added … commits" one |
| board columns | `wb_gitlab.board`, per project |
| the card's column | the ticket's labels and the board's columns |
| has testing steps | the description (`wb_testing.current`) |
| branch, its commits, checked out where | git, in the clone |
| you | `wb_gitlab.me` |
| Claude asks, Claude works | Workbench's chats (`chat.waiting_requests`, `chat.state`) |

The other facts come from parts, through the server slot **`ticket.facts`**: `(tickets) → {ticket key: facts}`. A fill gives only its own facts, as plain numbers, and never a state or a line.

| Fill | Fact | Meaning |
|---|---|---|
| review | `filesToReview` | files in All changes not marked Reviewed as they are now |
| | `answered` | private comments whose last word is Claude's, not resolved |
| git | `uncommitted` | files, new ones included, where the branch is checked out; 0 when it's nowhere |
| | `unpushed` | commits |
| | `conflicts`, `behind` | against the last fetched target; `behind` in commits |
| | `changed` | false when the branch has no commits of its own and no changed files |
| run | `running` | the device, or nothing |

A fact is a value, or `None` for not known. A ticket the fill leaves out: not known. A part that isn't there: none of its facts exist, and they count as 0.
Until the git part is built (phase 5), tickets fills git's facts itself.

## Does

### The bar

| Control | What happens | Key |
|---|---|---|
| My tickets | opens the dropdown with focus in an empty filter; again closes it | `O` |
| The amber strip | opens the ticket it names, where you left it | `Y` |
| The large tab | opens or closes the ticket screen | `I` |
| none | back to the previous ticket | `B` |

- Keys: not while typing, not with ⌘, ⌃ or ⌥ (`page.md`).
- With nothing to go to: `Y` says "No other ticket is stuck on you", `B` says "No other ticket was open yet".
- With the dropdown open, the bar stays lit. Pressing anything in it closes the dropdown and does its own job at once. Pressing elsewhere only closes it.

### The next step on the ticket screen

Only there is the line its own button. It opens what `states.md` lists under "Opens". In the bar and the list it's part of the bigger button, which opens the ticket.

| Opens | Exactly |
|---|---|
| the chat | closes the screen; focus on the waiting question, else the message box |
| the start buttons | focus on the first |
| Git, Pipelines, the merge request | that screen |
| all comments | the list in the centre, at the first colleague to answer, or the first comment Claude answered |
| Since I reviewed | closes the screen, shows that level |
| the ticket, at a button | stays, focus on Hand it to testing or Close |

### The dropdown

| Control | What happens |
|---|---|
| A row | opens that ticket where you left it. The open one: only closes the dropdown |
| `↓` `↑` | move the choice through the rows shown, round at the ends. When the chosen row is scrolled out of sight, the first row |
| Pointer moving over a row | chooses it. A row sliding under a still pointer doesn't |
| `Return` | opens the chosen row |
| `Esc` | from a sub-page back to the list; else clears the filter; else closes, focus on the square |
| The fold at Merged | shows or hides them; folded again at each opening |
| Hand 3 to testing… | the page below |
| New ticket | the New ticket form. From "Nothing found", titled with what you typed |
| Board | the Board. Not there when the board module is off |
| How states work | the journey, with the open ticket's place and its project's columns |

- **On opening,** the previous ticket is chosen, so `O`, `Return` switches back. The filter says so: "Filter, or Return to go back to #353". Without one, nothing is chosen.
- **After opening a ticket,** focus goes to the diff; without changes, to the square.

### Handing several to testing

Every ticket whose next step is "Hand it to testing", all ticked, the one merged longest ago first. Each says when it was merged, where its card is, and "No testing steps yet" if so.
The line under them names the testing columns. The purple button counts: "Hand 3 to testing"; off at none.

It moves one card after another and waits for GitLab. Then: the list, Merged unfolded, "3 tickets handed to testing". Merging never moves a card.

## Rules

States, next step, order, stuck, "+5", board: `states.md`.

1. **The strip** names the first stuck ticket in list order, without the open one. It doesn't change while the pointer or focus is on it, so a press opens what you read. `Y` opens the one shown.
2. **The previous ticket** is the last other one that was open, however it was opened. Going back swaps the two. Remembered between visits (`workbench.tickets.previous`). One that left the list is no previous ticket.
3. **Filtering.** Split what's typed at spaces. Every word must be somewhere in the ticket's text, without regard to capitals. That text is: `#355`, title, project's last part, state's word, every line
   of the next step, "your turn", "claude" or "waiting", and "running" with the device. Found text is highlighted in what's shown.
4. **While filtering,** groups and order stay, Merged is unfolded, and the choice is the first match that isn't the open ticket. If one word is exactly a ticket's number (`14` or `#14`), that ticket is chosen.
5. **From two characters on,** "On the Board, not yours" follows your own matches: open tickets nobody has, from your projects, matched on number, title and project, at most five. "Assign to me"
   assigns it on GitLab and it appears under Assigned, chosen. They're reached with Tab, not the arrows, and never hold up your own matches.
6. **Nothing moves under you.** While the dropdown is open, new facts change a row's chips and words in place. Rows change places at the next opening, when you type, or after your own press.
7. **Two tickets can share a number.** Everything is kept by project and number (`projectId-iid`), never by number alone.
8. **A ticket that leaves the list while it's open** stays open on the page. Closed here: its next step says "Closed", and Undo opens it again.
9. The Dashboard, the palette and notifications take state and next step from the same service. None works out its own.

### Keeping it fresh

| What | When | Cost |
|---|---|---|
| GitLab: list | every 2 minutes while the page is visible; on opening the dropdown if older than 30 seconds; after any write by Workbench; Try again | one call |
| GitLab: MRs | with each of those | one GraphQL request for every known MR that's open or merged and still listed, and your own open MRs, which finds new ones |
| Related MRs of one ticket | a ticket not seen before, or whose `updated_at` changed; at most once in 10 minutes for the same `updated_at` | one call per such ticket, 8 at a time. Usually none |
| Board columns | every 10 minutes per project, and fresh before moving a card | one call per project |
| Chats | when a chat starts, stops, asks or is answered | none |
| Git, files to review | after a reply, review mark, commit, push, pull or fetch; else every 15 seconds while visible, In progress and In review only | a fingerprint per ticket; the diff only when that changed |
| Tickets not yours | on the second character typed, kept 2 minutes | up to 3 calls per project |

`GET /api/my-tickets` answers at once from what's known and never asks GitLab; with `refresh=1` it asks first. It gives, in list order:

```
{ at, problem: null | {kind, message}, tickets: [{ key, projectId, iid, project, title, mr, mergedAt, column, columns: null | {progress, review, testing}, hasSteps, running, group,
  webUrl, state, next: {who, stuck, lines: [{text, kind, opens}]} }] }
```

With `look=1` it reads this Mac first (git and the parts' facts), without GitLab. A ticket past testing comes too, with `group: null`: off the list, but its page can be open.

`POST /api/tickets/hand {tickets: [key]}` answers per ticket: moved, or why not. `GET /api/my-tickets/free` gives the tickets nobody has, `POST /api/tickets/take {projectId, iid}` is Assign to me, and
`POST /api/tickets/reopen {projectId, iid, column}` is Undo after closing.

### As built, where it differs

- Related MRs of a ticket without any MR of its own are asked again every 10 minutes, or a colleague's new one would never show.
- Claude's "fixed" replies still resolve themselves, because the old page shares that code. `answered` counts the open ones.
- "Text not saved" in the large tab waits for phase 4: nothing can be written on the ticket screen before.
- The dropdown's footer also has a quiet "Old page" until the old page goes.
- The Dashboard still works out its own stages; its rows change with its redesign. The palette shows state and next step from here on the new page. Notifications show neither.

## When it goes wrong

| What | Then |
|---|---|
| First load | "Getting your tickets from GitLab" and grey rows. The large tab shows the number from the address. No strip |
| Some facts still loading | the rows with their states; a grey bar where the next step isn't known. Such a ticket is under Waiting until it is |
| GitLab can't be reached, tickets known | everything stays. "Can't reach GitLab. States are from 14:02, 26 min ago." with Try again. States are dimmed, with a crossed-out cloud in the large tab. Claude, git and review lines stay live. Hand to testing and Assign to me are off and say why |
| GitLab can't be reached, nothing known | what failed, what to do, Try again (`ErrorPanel`). New ticket is off |
| Not logged in to GitLab | the same two, with the command to run |
| No open tickets | "No open tickets assigned to you.", New ticket, Board. The large tab says "No ticket" |
| The MR request fails, the list works | the last known MR facts. Never seen: the state comes from what "related MRs" says, whose reviewers are included; the next step is empty |
| A board can't be read | merged tickets of that project: next step empty, can't be handed over |
| A part's fill throws | its facts aren't known; the rest works |
| No clone | no git or review facts: they count as 0. The row is normal |
| Some cards didn't move | the moved ones leave the page. The others stay ticked, each with GitLab's words. The button becomes "Try 1 again" |
| The testing column was renamed meanwhile | nothing moves: "The board changed", and the page is read again |
| Assign to me, but someone was faster | "#349 is already assigned to Tom Baker", under the row |

## Already there / new

| There | Where | Use |
|---|---|---|
| Your open tickets with MRs and pipelines, kept in memory | `wb_gitlab.tickets`, `ticket_summary`, `merge_request_summary`, `open_mr_pipelines` | keep the list call. It asks for related MRs of **every** ticket each time: change as above. Widen the MR request. When that request fails it answers "no pipelines", which must become "not known" |
| Reviewers, approvals, threads open, merge checks for one MR | `wb_mr_health.QUERY`, `shape` | the same fields, for all MRs at once |
| Threads with who spoke last | `wb_gitlab.mr_discussions`; `threads.js` (`needsYou`) | the rule moves to the server. Plain comments are new |
| Clone, branch, folder of a ticket | `Tickets.locate`, `existing_branch`, `workspace` | gives uncommitted and unpushed. `locate` takes the first open related MR: use the main one |
| Conflicts and behind without touching files | `wb_branch.health`, `compare` (kept per pair of commits) | as it is |
| Files still to review | `Review.states` in `wb_review_tabs.py`, `wb_compare.compare` (with `fingerprint_only`), `approval_of` | counts instead of "approved" and "awaiting", which go. Also for tickets without an MR |
| Claude's answers on private comments | `wb_reviews.apply_replies` | done in phase 3d: what he calls fixed stays until you resolve it (`comments.md`), so it's counted |
| What chats wait for | `app.waiting`, `ChatManager.for_ticket`, `T.chatLook` | as it is |
| Running app | `Runner.app_facts` in `wb_app_run.py` | one app today, one per device in phase 7. Match its folder to the ticket's |
| Columns, moving, closing, taking | `wb_gitlab.board`, `move_ticket`, `take_ticket`, `board_tickets`; `wb_board.move`; `wb_ticket_writes.close` | handing over is a new use case on top of `move_ticket` |
| Page: the list as a resource, 2 minutes, filter, New ticket | `tickets.js` (`T.list`), `ticket-list.js`, `WB.newTicket`, `<Loaded>` | the resource pattern. `WB.newTicket` needs a title to start with |

**New:** `domain/` for the ticket's MRs, state, next step, order and board columns; `ticket.facts`; the two routes; the dropdown and both tabs; previous ticket; state chips as a use of core's chips.

**Goes, once nothing reads it:** `wb_dashboard.ticket_stages` and the stages in `dashboard-needs.js`, `review-states.js` with `/api/review-states`, `mr_attention` and `MR_TROUBLE`, the list's badges. Until the old page is deleted,
it keeps `/api/tickets`.

## Mockup only

**Don't copy**

- State and next step are worked out in the page, twice, from one flat object. `COLS` is a fixed list of columns. The panel is an iframe.
- `#by-project` was rejected. "14:02, 26 min ago" is fixed text.
- It keeps tickets by number alone, except the chosen row.

**Wrong in the mockup**

| It does | Should be |
|---|---|
| "Conflicts" stays although the merge is done and only needs a push | `states.md`, example 10 |
| "Answer Lena" names who started the thread | who spoke last |
| any column starting with "Testing" counts as handed over, also the production one | only the first. Later ones take it off the list |
| tickets past testing never leave the list | they do |
| "All handed over" also when the rest only need closing | nothing is said |
| an Assigned ticket on which Claude asks stays under Assigned | Your turn |
| the next step disappears under 255px | the one-line title above |
| no "Behind develop", "Mark it ready" or "See what blocks it" | they're needed for what GitLab really answers |
| every redraw sorts the open list again | rule 6 |
| the handing page doesn't say when a ticket was merged | it does: that's how you know whether the build has it |

**Checked on 2026-12-09** (reading only, on the user's GitLab: 19.6.1, the free edition)

1. Every field is there. The limit is a complexity of 250. Your own open MRs, assigned ones included, with reviewers, approvals, pipeline and threads score 111 in one request of about a second. Asking for
   MRs by number costs about 75 and up per project, so a colleague's MR or one just merged takes a second request; merged ones aren't asked again.
   Never ask `diffStatsSummary` beside `detailedMergeStatus`: GitLab then answers CONFLICT for MRs that are only behind. `commitCount` does the job.
2. "Added commits" notes are reliable (action `commit`). "Requested changes" was never used in these projects, so its note couldn't be checked. Instead `mergeRequestInteraction.updatedAt` says
   when a reviewer's state was set, and a later push leaves it alone: pushed since means a newer `commit` note.

The questions were:

1. GraphQL on the user's GitLab: are all these fields there, and does one request for about 15 MRs with their threads stay under its complexity limit? If not, one request per project, then threads only for open MRs.
2. Do the system notes tell "requested changes" from "added commits" reliably? If not, remember the MR's newest commit when "changes requested" is first seen; a different one later means pushed since.

**Open, for the user.** Each has a default, so nothing waits.

| Question | Until answered |
|---|---|
| When testing finds something, what happens to the ticket: reopened, card moved back, a comment? | it stays Merged until there's a new branch or MR |
| Does a plain comment on the MR, which can't be resolved, wait for your answer? | yes, until you write on the MR after it |
| When a colleague's MR does your ticket, is "Waiting for Tom" enough? | yes |
