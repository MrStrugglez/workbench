# Usability results

**B, the desk, is the one to build from.** It is the only layout that isn't slower than today at any ★ job. It still needs a conflict flow, a merge request form and a better "needs you" signal. A is a good second. C has good ideas, but as drawn it loses your place and your text.

| | Score out of 63 | Slower than today at a ★ job |
|---|---|---|
| A, stations | 41 | Job 4, by one press |
| **B, desk** | **56** | **None** |
| C, timeline | 34 | Jobs 3, 4, 5 and 8 |
| Today | 33 | |

## How it was tested

- **Mockups:** I pressed the real controls by script in WebKit and looked at the pictures. Jobs were done at 1512×945. The main screens were checked again at 1280×800.
- **Today:** presses are counted from the code and screenshots. I did not drive the live page, so its numbers are less certain.
- **Measured:** presses, scroll positions, lost text, sizes, contrast, nested scrollers and cut text. Hover-only controls were pressed by script, so the hover itself isn't counted.
- **Judged:** the grades, and how clear a label is.
- **Score:** direct 3, fine 2, slow 1, broken or not shown 0. ★ jobs count double. If half of a job isn't shown, it gets slow at best. The score is a summary of my grades, not a measurement.

## The jobs

Presses leave out typing.

| Job | A, stations | B, desk | C, timeline | Today |
|---|---|---|---|---|
| 1★ Find the ticket that needs you | 2, fine | 1, fine | 1, direct | 1, slow |
| 2★ Only Claude's last reply | 1, direct | 1, direct | 1, direct | broken |
| 3★ Review five files in a row | 5, direct | 5, direct | 5, broken | 5, slow |
| 4★ Comment, then send the review | 4, fine | 3, direct | 3, slow | 3, fine |
| 5★ Read Claude's answer, resolve | 1, fine | 1, direct | 2, fine | 1, fine |
| 6 Answer a GitLab comment / hand one over | up to 5 / 3, slow | 3 / 1, direct | 2 / 1, fine | 2–3 / 2, fine |
| 7 Say what the diff compares | 0, direct | 0, direct | 0, direct | 0, fine |
| 8★ Commit and push | 4, fine | 2 with Claude or 3, direct | 3 or more, slow | 3–4, fine |
| 9 Bring develop in | 2, slow: conflicts not shown | 2, slow: conflicts not shown | 2, slow: conflicts not shown | 2, direct |
| 10 Open the MR, see what stops it | not shown | 2, slow: form not shown | 2, fine | 2 or more, fine |
| 11 Run, reload, log, back to the line | 8, slow | 6, direct | 7, broken | fine, not counted |
| 12 Why the pipeline failed, hand it over | 3, fine | 2, direct | not shown | 3, fine |
| 13 Rewrite one section and save | 5, fine | 4, fine | 4, fine | broken |
| 14 Start a ticket with no branch | 3, not shown | 2, direct | 3, fine | 2, direct |
| 15 Read all five facts at once | 0, direct | 0, direct | 0, fine | slow |

### What decided the grades

- **Job 1.** C's amber dot means "your move". B's tile for #355 says a green "In review" while two threads and a failed pipeline wait for you. A's home page is the clearest list, but you have to go there.
- **Job 2.** Going back to Whole ticket loses your scroll in A (900 to 30) and B (900 to 0). C also starts at the top after a change of view.
- **Job 3.** In A and B the next file lands at its top and the button stays under the pointer. In C that only works from the top of a file. After scrolling 560px and pressing Reviewed, the next file opened with its first 560px hidden. You could mark code you never saw.
- **Job 4.** In B an always visible line number opens the comment. A and C use a `+` that only shows on hover. In C a half-written comment was wiped when Claude answered.
- **Job 8.** Only B has a button for exactly "commit sensibly and push". "Handle it" in A and C also brings develop in. B's sheet kept the scroll at 700.
- **Job 9.** Today lists the conflicting files and offers "Resolve with Claude". All three layouts are behind it.
- **Job 10.** B's list of what stops the merge is the best: pipeline, open thread, conflicts and approvals, with links for the first two. C has the form, but its reasons are less complete.
- **Job 11.** B came back to the same line (700). A came back near the top (30 instead of 1500). C came back to 0, and has Restart but no hot reload. Today's slim bar reloads and opens the log without leaving the diff.
- **Job 12.** C's only failed run is an old, fixed one. Nothing shows how you would hand over a new failure.

### Keyboard

- **A:** `⌘K` finds tickets, `j` and `k` move, `r` marks Reviewed.
- **B:** number keys change the level, `x` marks Reviewed, `N` goes to the next thread, `⌘Return` sends the round.
- **C:** no review keys.
- I didn't do every job from start to finish by keyboard, so full keyboard use is unproven for all three.

## Hard failures

| Check | A | B | C | Today |
|---|---|---|---|---|
| Scrolling inside scrolling | none | none | none | **three deep** |
| Contrast under 4.5:1 | **red "−80" in the level picker, 4.27:1** | none found | none found | not measured |
| Hover-only control for a ★ job | **comment `+`, 20×20** | none, the line number works too | **comment `+`, 18×18** | **comment `+`** |
| Other ★ controls under 24px | "See what this turn changed" link | **line number 44×20, Resolve 23 high** | "See them" link | not measured |
| Text cut too short | **title: 115 of 528px at 1280** | title: 250 of 475px at 1280 | title: 214 of 471px, and file names, at 1280 | not measured |
| Breaks at 1280×800 | no | no, but tile words touch the edges | no, but the diff is narrow | not measured |

The ticket number, or the folder under a file name, still tells the cut texts apart. Contrast inside phone pictures and on gradients was not measured.

Room for the diff, line numbers included:

| | Width at 1512 | Width at 1280 | Diff starts at |
|---|---|---|---|
| A | 1054 | 890 | 98px down |
| B | 986 | 828 | 122px down |
| C | 900 | 724 | 157px down |
| Today | code only, about 310 | not measured | about 500px down |

## A, stations

1. **Changing station loses your place.** Fix: keep scroll, open file and half-written comment per ticket and level, and restore them on return.
2. **Shipping has gaps.** There is no way to open a merge request, and "Make the branch" only shows a message. Fix: add today's merge request form to Ship, and show the branch name and base before making it.
3. **Comments take the long way.** The `+` is hover-only, sending takes an extra press, and "Handle it" on a GitLab thread only queues it. Fix: open comments from the line number, send straight from the bar, and make "Handle it" send.

**Take from it:** the home page, grouped by "Your move" with the next action on each ticket. Also the widest diff.

## B, desk

1. **The tiles don't say who needs you.** They show a number and a GitLab state, grouped by repository. Fix: put "your move" tiles first and let the word be the reason, such as "2 threads" or "Failed". Show the title on keyboard focus too.
2. **Conflicts and the merge request form are missing.** The sheet only says Claude can handle conflicts. Fix: use today's conflict list with "Resolve with Claude", and today's form inside the git sheet.
3. **Changing level loses your scroll and your half-written comment.** Opening a sheet keeps both. Fix: keep the comment until you send or delete it, and remember the scroll per level.

Smaller fixes:

- After a push, bringing develop in still reads "All pushed". Count the merge as not pushed. A has the same fault.
- Make Resolve and the line's press area at least 24px high.
- Move the red Remove link away from Terminal.
- Stop the send bar from covering the last lines of code.

**Take from it:** sheets over the diff, the always visible levels, the git sheet with its merge checklist, and the pipeline opening on the failed log.

## C, timeline

1. **It loses your place and your text.** See jobs 3, 4 and 11. Fix: scroll to the top of the next file after Reviewed, and never redraw an open comment box.
2. **One green button changes its meaning.** It went from "Send round 4" to "Bring develop in" to "Push", in overlapping spots, and each acts at once. A second press can make work public. Fix: give public actions their own fixed place and colour.
3. **The history takes the room the work needs.** The line pushes the code down, and a run or a pipeline is a moment you have to find. There is no hot reload. Fix: fold the line into a history view, and give Run and Pipeline fixed places.

**Take from it:** "See them" on every Claude reply, the amber "your move" mark, and bringing develop in before the push.

## Tasks and Devices

| Job | Presses | Grade |
|---|---|---|
| Run a composite task | 1 | direct |
| Find the failed step and why | 1, then 1 to hand it to Claude | direct |
| Add a step, move it, save | 5 | fine |
| Know which tasks a change affects | 0 for a command, not shown for steps | slow |
| Pick a device | 1 in the open list | fine |
| Screenshot the running app | 1 in the open panel, copied at once | direct |

No nested scrollers, no low contrast, and nothing broke at 1280×800. The `+` between steps is 20×20.

Worst problems:

1. **Play on the grid skips the warning.** The task's own page warns that Flutter Clean stops hot reload for the running app. The grid's play button starts at once, for Prod too. Fix: when a run would break a running app, ask in place: "Stops hot reload on Pixel 8. Run anyway?"
2. **The grid mixes folders.** With #355's worktree chosen, a card can show the result of a run in another folder. Fix: colour only runs from the chosen folder, and name the folder on any other.
3. **Effects are only named for a changed command.** That part is very good: "This changes 14 tasks", with "Change it only here". When you add or move steps in a task that others use, the page shows a count, but the save window names none of them. Fix: list them there as well.
4. **The device list stayed open after choosing.** This may only be the demo page. The warning "Running #353, yours replaces it" is good, but Run should repeat it. Fix: close on choice, and let the button say "Replace #353 and run".

**Take from it:** the failed run page, "Run again from step 4", and the device picker. Use this one picker everywhere, not a separate list on the ticket page.

## What I would build

B as the frame, with these parts:

| Part | From | Why |
|---|---|---|
| Diff, levels, sheets, top strip | B | Best or equal best at ★ jobs 2 to 5 and 8. Sheets keep your line. |
| Order and words of the ticket tiles | A's "Your move", C's amber mark | Fixes B's only weak ★ job |
| All tickets page | A's home | The next action is on each row |
| "See them" on every Claude reply | C | Reaches older replies, not just the last |
| Git sheet, with develop before push | B, order from C | Two presses to commit and push, and no false "All pushed" |
| Conflicts and the merge request form | Today | The layouts lack one or both, and today's work |
| Hot reload and Log on the top strip | Today's slim bar | Reload without opening a sheet |
| Device picker, failed run page | Tasks and Devices | One device list, and the error comes first |

Leave out A's stations as separate screens, C's line as the main navigation, and C's changing button.

Before building, settle two rules:

- **Nothing you typed or scrolled to is ever lost** by changing level, opening a sheet, or Claude answering. All three layouts break this somewhere.
- **"Not pushed" means one thing.** B leaves out uncommitted files. A, C and today include them. I would keep B's meaning, because Uncommitted sits right beside it.

This mix has not been tested. Run the six ★ jobs and job 9 on it again once it is drawn.

## Retest: D, the combined layout

**D is better than B and can be built, once four faults are fixed.** It scores 62 of 63. B had 56 and today 33. The score is near its top, so it says little about the faults below. Read those instead.

All 15 jobs were driven in `d-combined.html` at 1512×945. Jobs 3, 5, 6 and 8 to 14 were driven again at 1280×800, where every main screen was also checked. Presses and places are measured, grades are judged. Keys were sent by script, and Tab presses are counted from the order of the controls.

| Job | B | D | D in short |
|---|---|---|---|
| 1★ Find the ticket that needs you | 1, fine | 1, direct | The tile gives the reason, such as "Answer Lena" |
| 2★ Only Claude's last reply | 1, direct | 1, direct | Every older reply has it too |
| 3★ Review five files in a row | 5, direct | 5, direct | Next file at its top, button stays in place |
| 4★ Comment, then send the review | 3, direct | 3, direct | |
| 5★ Read Claude's answer, resolve | 1, direct | 1, direct | Has Undo |
| 6 Answer a GitLab comment / hand one over | 3 / 1, direct | 2 / 1 at the comment, fine | `E` resolves in public, see below |
| 7 Say what the diff compares | 0, direct | 0, direct | |
| 8★ Commit and push | 2 or 3, direct | 2 or 3, direct | Scroll stayed at 700 |
| 9 Bring develop in | 2, slow | 2, direct | Conflicts list the files, with "Resolve with Claude" |
| 10 Open the MR, see what stops it | 2, slow | 3, or 4 with a commit, direct | What stops it: 1 press |
| 11 Run, reload, log, back to the line | 6, direct | 6, direct | Reload alone is 1 press. Same line after |
| 12 Why the pipeline failed, hand it over | 2, direct | 2, direct | |
| 13 Rewrite one section and save | 4, fine | 4, direct | Rewrite no longer hides until hover |
| 14 Start a ticket with no branch | 2, direct | 2, direct | |
| 15 Read all five facts at once | 0, direct | 0, direct | |

In job 6 both need up to two more presses to reach the comment. B's 3 above left one of them out, so the two are equal there.

### Is anything lost?

Mostly not. These all came back as they were:

- **A half-written comment:** after Esc, a sheet, another level, another ticket, the home page, side by side, and Claude answering. The cursor stayed in place too.
- **Other text:** replies, the overall note, the chat message, the commit message, the branch name and the MR title.
- **Your line:** after a sheet, another ticket, a push, and files that changed while you were away.

These broke the rule:

| What you do | What happens |
|---|---|
| Mark a file reviewed with a half-written comment in it | The comment folds away. The bar says it is "at another level", and "Go to it" does nothing |
| Edit one section of the ticket, then press Edit on another | The first text is gone, with no warning |
| Press Cancel on a section, or Delete on a reply | The text is gone, with no Undo. Deleting a new comment does have one |
| Go back with the browser | You land at the top, not at line 1500px down |
| Scroll inside another level, then return | You come back to the line you were on there, not where you left |

### Can something public happen by mistake?

- **Yes, with `E`.** It resolves a private thread and a colleague's GitLab thread alike. `N`, `E`, `N`, `E` resolved Lena's question in public without an answer. There is an Undo, but she may already have been told.
- **No, with the mouse, in the jobs tested.** Public buttons are purple with a globe, and the git sheet has a separate GitLab box. No public button moved under the pointer after a press.
- `⌘Return` never posts to GitLab. That is right.
- After Commit, "Bring develop in" lands under the pointer. A double press merges develop, but only on this Mac.

### Keyboard

- **★ jobs 1 to 5 need no mouse:** `Y`, `6`, `X`, then `C` and `⌘Return` twice, then `N` and `E`.
- **`C` can open its box out of sight.** Choose a line, scroll away by mouse and press `C`. The box opened on the old line, about 1460px above the screen.
- **Job 8 works but is slow:** `G`, then 10 Tabs to "Commit sensibly and push".
- **After Commit or Bring develop in, focus leaves the sheet,** so Tab starts again from the top of the page.
- Other sheets need 6 to 13 Tabs to reach their main button.

### Where D is worse than B

| At 1512 | B | D, wide tiles | D, narrow tiles |
|---|---|---|---|
| Controls on the review screen | 64 | 72 | 72 |
| Diff width | 986 | 834 | 962 |
| Code column | 865 | 713 | 841 |
| Lines that wrap, of 143 | 0 | 3 | 0 |
| Title on the strip, of 475px | 368 | 151 | 279 |

- **Denser:** yes, by 8 controls. Four are the run icons. Without the file bars on the right it is 49 against 40.
- **Narrower:** yes, at both widths. At 1280 the diff is 798 wide, against 828.
- **The title is cut more,** to 115px at 1280, and pointing at it shows "The ticket's text", not the title. The tile beside it shows more of it, so this is a small fault.
- **The run icons have no words.** Hot reload, screenshot, log and stop are 27×28 and touch each other. Stop sits beside Log and acts at once, with no Undo.

### Tile width

**Use narrow tiles by default at 1512.** They give the code 128px more, no line wraps, and the strip shows almost twice as much of the title. They still show the number, three lines of title and the reason, so job 1 stays one press. Side by side needs the room most: 43 of 118 rows wrap with narrow tiles, 51 with wide ones.

Make wide the default from about 1680px. That number is an estimate, not tested. Keep the `[` key, and remember the choice.

### Hard failures

- No scrolling inside scrolling, and nothing breaks at 1280×800.
- **Contrast:** line numbers on changed lines are 4.24:1 side by side. With lines selected they drop to 3.01:1. B has the 4.24 too, which the first round missed because it only checked its inline view.
- **Small ★ controls:** the line number is still 44×20, and "See what changed" is 19px high. Resolve is now 26px.

### Fix before building

1. "Go to it" must open the reviewed file and show the comment. Better: ask about the comment before marking the file.
2. Keep the text of a section when you edit another. Give Cancel and Delete an Undo.
3. `E` must only resolve private threads. On a GitLab thread it should move focus to "Resolve on GitLab".
4. `C` must comment on a line you can see.

Also set narrow tiles as the default at 1512, and raise the side by side contrast. Both are small.

### Can wait

- Keep focus in the sheet after an action, and put it on the main button when a sheet opens.
- Move Stop away from Log, or give it an Undo.
- Let the browser's Back button restore your line.
- Remember the place per level.
- Show the full title when you point at the strip.
- Disable "Create MR" until something is committed. Now it refuses after the press.
- Leave room under the last file. After skipping a file, the last one can't reach the top, so `X` marks the skipped one.

### Tasks and Devices

All four fixes work, at both sizes.

| Finding | Now |
|---|---|
| Play on the grid skipped the warning | It asks "Stops hot reload on Pixel 8. Run anyway?". Focus is on "Don't run", and a second press on play starts nothing |
| The grid mixed folders | Only the chosen folder's runs have colour. Others say where, such as "Failed in #355's worktree" |
| Effects only named for a command | Saving a new step in Build Runner lists all 14 tasks it changes |
| The device list stayed open | It closes, and the button says "Replace #353 and run" |

The `+` between steps is no longer too small. The Run button on a task's own page still starts at once, but the warning stands right below it. That is fine.

## Round 2: E, with the rail, the tree and full-size tabs

Tested on `e-ticket.html` and the `panel-*.html` files it loads, at 1512×945, with the ★ jobs again at 1280×800. The
choices in `round-2.md` were taken as settled. Every press was made in the mockup, by script, unless it says otherwise.
Jobs 16 to 20 are new. D and today were not driven again: their grades for the new jobs come from the retest, the pictures
of today's app and its code.

| Job | D | E | What decided it |
|---|---|---|---|
| 1★ Find the ticket that needs you | 1, direct | 1, fine | The collapsed list says who needs you, not why |
| 2★ Only Claude's last reply | 1, direct | 1, direct | "See what changed". "All changes" goes back to your line |
| 3★ Review five files in a row | 5, direct | 5, direct | Button stays in place. At 1280: fine, 25% of lines wrap |
| 4★ Comment, then send the review | 3, direct | 3, direct | |
| 5★ Read Claude's answer, resolve | 1, direct | 1, direct | Has Undo |
| 6 Answer a GitLab comment / hand one over | 2 / 1, fine | 2 / 1 at the comment, fine | Up to 2 more to reach it, see below |
| 7 Say what the diff compares | 0, direct | 0, direct | Goes away when the ticket list is open |
| 8★ Commit and push | 2 or 3, direct | 2 or 3, direct | By keyboard: `G`, type, `⇧⌘Return` |
| 9 Bring develop in | 2, direct | 3, direct | Conflicts are drawn, but not reachable from #352 |
| 10 Open the MR, see what stops it | 3 or 4, direct | 1, direct | Starting opens the MR. What stops it: 1 press |
| 11 Run, reload, log, back to the line | 6, direct | 6, direct | Reload alone is 1 press |
| 12 Why the pipeline failed, hand it over | 2, direct | 2, direct | The log is 1 more |
| 13 Rewrite one section and save | 4, direct | 4, direct | |
| 14 Start a ticket with no branch | 2, direct | 1, direct | |
| 15 Read all five facts at once | 0, direct | 0, direct | |
| 16★ See what's left in the tree, open it | 2, fine | 1, direct | 4 of the 6 files left show without scrolling |
| 17 Run a task, find why it failed | not shown | 2, then 2, direct | The log opens by itself and leads with the error |
| 18 Start with the branch and MR only | slow: no MR | 1, direct | |
| 19 Commit only one of two files | broken | 4, fine | The tick is 15×15px |
| 20 Lend the branch to the clone, take it back | not shown | 3 and 1, fine | Outside Git, nothing says it is lent |

| Score | Today | D | E |
|---|---|---|---|
| The first 15 jobs, of 63 | 33 | 62 | 60 |
| The 5 new jobs, of 18 | 7 | 5 | 16 |
| All 20, of 81 | 40 | 67 | 76 |

Today on the new jobs: 16 slow (the tree cuts names to "developer_s…"), 17 fine, 18 slow (no MR before a commit), 19 broken
(one commit takes every file), 20 fine.

E does more than D and reviews slightly worse. All of what it lost is width and the collapsed list.

### Code width

| 1512 wide | Code column | Lines that wrap |
|---|---|---|
| D, narrow tiles | 841px | 0 of 143 |
| E, as it opens | 613px | 17 of 157 |
| E, ticket list open | 391px | 54 of 157 |
| E, list and rail open | 251px | 90 of 157 |
| Today | about 310px | not counted |

At 1280 E opens at 481px (39 of 157 wrap; D 677px, 7 of 143). With the list open it has 259px, with both open 119px.

- As it opens, E has twice today's width. With list and rail both open it has less than today.
- 613px misses the 640px that `round-2.md` asks for. 27px off the chat, which is 424px, would reach it.
- Side by side leaves 299px a side, and 67 of 127 rows wrap. It is of little use below about 1700px.

### The tree

- At 1512, 13 names take one line, 8 take two and 2 take three. At 1280 two names take four. No name is cut.
- It is readable: reviewed names are grey, the rest white, and the boxes line up on the right.
- It is long: 52 rows for 23 files, 1500px of tree in a 791px pane. Folding folders that are fully reviewed would fix that.
- ".dart" is left off when it would cost a line, so `artifact_repository_impl` sits beside `artifact_url_model.dart`. Drop it
  everywhere or nowhere.
- A folder's box marks every file under it reviewed, unread ones too, in one press. It has Undo, but only for 7 seconds.

### The collapsed ticket list

It answers "which ticket" at a glance: an amber count, a green blob for working, a ring for not started. It does not answer
"why", or which first. #355 with 6 and #14 with 1 look like more and less of the same, yet #14 is Claude waiting for an
answer. The reason needs a hover or the open list. `Y` goes through the tickets that need you. A different mark for "Claude
asks you" would make this job direct.

### The top bar

Dense, but not too dense (judged). Every cell has the same three lines, so one look finds the fact. It holds at 1512 and 1280
as it opens. It does not hold with the list open:

- At 1512 with the list open, the `!177` cell, Reload, Log and screenshot all disappear. Only the keys are left.
- At 1280 with list and rail open, the Ticket and Git cells are drawn on top of each other.

### Is anything lost?

No. An unfinished comment at line 11, scrolled to 688, came back with the same text, line and scroll from all six tabs and the
merge request with the Back button, and from Git with Escape and a second `G`. It also survived another ticket, another level, "See what
changed" and the run log. The browser's Back button returned to the same line too, tested without a comment. Git keeps its
message and ticks through tabs and tickets.

### The faults from the retest

| Fault | Now |
|---|---|
| Marking Reviewed hides a half-written comment | Fixed: the file stays open and a message says so |
| `C` opens on a line off screen | Fixed at both sizes |
| `E` resolves in public | Fixed: on a GitLab thread it only moves to the button |
| Line numbers under 4.5:1 | Fixed: side by side, current line and selected |
| A second section loses the first one's text | Fixed, and Cancel and Delete have Undo |
| Narrow tiles, then wide | Replaced by the list, which opens by itself from 1728px (read in the code) |
| Commit and push by keyboard | Fixed: from 10 Tabs to one shortcut |
| Focus stays in Git after an action | Half: after committing everything it goes to the top of the tab, 5 Tabs from Push |
| Stop apart from Log | Fixed |
| Back returns to your line | Fixed |
| The cut title shows on hover | Fixed |

### GitLab links

The same everywhere I measured: ticket, merge request, pipeline, job and commit all have the fox, 24px height, 12px text and
the same colours. Only the hover differs: the ticket page changes the border, the panels the background.

### Can something public happen by mistake?

- **Starting: yes.** On a ticket that isn't started, a question typed in the chat box and sent makes the branch, the worktree
  and the draft MR on GitLab, and sets Claude to work. I sent "What does Google want here?" and got all of it. The box says
  "Or start it with your own words", but it looks like every other chat box. After a start that worked there is no Undo;
  "Undo it all" only shows after one that failed. Today a dialog stands in between.
- The two start buttons are green and grey. Elsewhere purple means public. The purple line below them does say it.
- **Git: mostly safe.** Push is purple, says GitLab and is far from Commit. Commit and "Commit and push" are 8px apart and
  the same size, and their keys differ only by Shift.
- "Commit sensibly and push, Claude" is the only bright button under an empty message. One press publishes everything.
- "Commit and push" also pushes earlier commits: it said 2 files, and pushed 2 commits. The button should give that number.
- After "Reply on GitLab", "Handle it, Claude" moves under the pointer, so a double press hands the comment over too.
- `⌘Return` never posted to GitLab.

### Hot reload: `R` should win

Reload happens many times an hour, opening Run a few times a day. `r` is what `flutter run` and today's app use. In E, `R`
out of habit covers the code with Run and reloads nothing, and `⇧R` does the same. Use `R` for reload, `⇧R` for restart, and
`D`, which is free, for Run and its devices. Also, `⇧H` restarts in the Run tab but only reloads on the diff (read in the
code).

### Hard failures

- At 1280 with list and rail open: the bar's cells overlap, "3 comments for you" lies over the chat, and the file's name is
  gone.
- The "H" on the green Hot reload button is 3.90:1.
- While you edit the ticket's text, a long section scrolls inside the scrolling page.

The 15×15px ticks in Git are too small as well, but job 19 is not a ★ job.

### Fix before the user sees it

1. The overlap at 1280 with list and rail open. Opening one could close the other when there is no room.
2. Keep Reload, Log and the merge request on the bar when the list is open at 1512.
3. #352 says "Conflicts", and its Git tab says "Only drawn for #348 and #355". The conflict screen is drawn, and good: show it.

### The build must fix

1. A message on a ticket that isn't started must not publish without saying so on the button. Give starting an Undo.
2. Show that the branch is lent on the bar and in Tasks. In the mockup Tasks still says "Runs in #355's worktree".
3. `R` for hot reload, `⇧R` for restart, everywhere.
4. At least 640px of code at 1512.
5. Ticks of 24px in Git, and focus on Push after committing everything.
6. After a GitLab reply, "comments for you" went back to the private comment instead of on to Tom's. It should go on.
7. Lending is off while files are uncommitted. It says why, but stashing is in another menu: 2 more presses, and 1 to restore.
   Offer "Stash and lend" there.

### What the choices cost

- **The rail and list as today:** 114px collapsed. Opening the list costs 222px more, opening the rail too another 140px.
- **The tree always open:** 248px at 1512. It saves one press on job 16, and is the largest part of the lost width.
- Together with the chat they take the code from 841px to 613px, 27% less than D.
- **Full-size tabs:** one press to come back, and nothing lost. You can't see the code while you write the commit message,
  except the uncommitted files, which Git shows itself.
- **Logs from the right:** the run log covers the chat and 236px of the diff at 1512, 304px at 1280. You can still scroll the
  diff beside it, but not read whole lines, and not talk to Claude while reading the log.
