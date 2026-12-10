# Ticket revamp, round 3: the user's notes on round 2

The user clicked through `e-ticket.html` (before the ticket switcher was joined in). This wins over earlier files.

1. **Merge request screen:** "show a bit more like GitLab does structurally. At the moment the progress or whatever is just a
   big list." Follow the structure of GitLab's merge request page: title line with state and branches, its tabs,
   description, the merge box with its sections (approvals, pipeline, what blocks the merge), activity, and the details
   sidebar with reviewers.
2. **Git:** no "Amend the last commit". Undo of an unpushed commit stays.
3. **Screenshot button:** where do they go, what's the plan? Sometimes they want a group, other times just a quick one on the
   clipboard. "Actually can that button just copy the screenshot to my clipboard." So the button copies, and that's all it
   needs to do.
4. **Chip progress** (the row of small rounded segments on today's pipeline rows, one per stage, filled, outlined when
   waiting, with the name on hover: `ci-` parts in modules/pipelines/web/pipeline-parts.js; the vertical map of files beside the
   diff is the same idea). They love it and want it as **the project's standard for progress, where it's possible and useful**.
5. **All comments in one place:** is there a way to see all comments, threads and feedback together, to read, answer and
   resolve them one after the other? Round 2 has none: it dropped today's Review tab and only steps through them in the diff.
6. **"Turn it into Background and Solution, Claude"** on the pasted email: they didn't understand what the big green
   button does.

## Settled, after the reviewer's opinion

- **Merge request:** `panel-mr.html`. Only GitLab's Overview, with no tab row (the user's decision): commits, pipelines and
  changes are already Workbench's own screens. What blocks the merge is visible without scrolling.
- **Chips:** for 2 to 12 named things that each have their own result: pipeline stages, task steps, starting a ticket, worktree
  setup, approvals. One chip per real thing, never a percentage cut into pieces. Filled: done; moving: running;
  failed: red and a different shape; outlined: waiting. Name and result on hover and focus; a number or word always beside
  them. The same thing is the same chips everywhere: a pipeline is its stages in the top bar, in rows and in the merge box.
  Merge checks stay words. Files keep the vertical map beside the diff, the one place with more than 12; above the tree
  it's "17 of 23" and a plain bar. One shared component in core, made from pipelines' `Stagebar`.
- **All comments:** the count above the diff opens every thread in the centre, in place of the diff: its few lines of code,
  reply, resolve, hand to Claude, go to its line. Stuck on you first, resolved folded. Arrows beside the count and `N` step
  through the same threads in the diff; both share one order and position, and "Go to line" comes back to the same thread.
  Resolving goes on to the next. A GitLab thread never resolves on one key, and the two kinds never look alike.
- **Screenshots:** the button copies to the clipboard. Run also keeps the ticket's last ten in its strip, to pick several and copy
  or save together; a new run doesn't clear them, so before and after both stay.
- **The email button:** quiet, "Draft a clear description, Claude", with a line under it: you read it before anything is saved.
- **Undo a commit** gives its message back without overwriting one being typed, and ticks only that commit's files.

## Round 4: the user's notes on round 3

- The large tab shouldn't open the ticket dropdown. As before, the large tab opens the ticket's content; a squarish tab to its
  left opens the dropdown.
- Redesign the states around the new flow, from assigned to merged and waiting for testing, keeping only those that matter, and
  decided by what's going on on GitLab: `states.md`, second version.
- "Claude" becomes Gloop in everything the user reads, with one way to label the buttons that hand him work: `gloop.md`.
