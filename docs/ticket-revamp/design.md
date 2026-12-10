# Ticket revamp: the design

What the page is, in one place. How it looks: `mockup/e-ticket.html` (open it in a browser), and `mockup/gloop.html` for the hand-over buttons.
Screen by screen, with all the logic: `specs/`. States: `states.md`. Where this and the mockup disagree, this wins. How it got here: `history/`.

## Why

The old page was information overload: screens inside screens, scrolling inside scrolling. Code had 310px of a 1512px window and began
500px down. Review and chat are what the user does most.

## The page

- **Left:** Workbench's rail, collapsed by default, opening over the page.
- **Top bar:** a square "My tickets" tab (opens the list; an amber strip opens a ticket stuck on you), then the large ticket tab,
  merge request, Git, Run, Pipelines, Tasks, Tokens. Each shows live status and opens a near full-size screen, as tall as its
  content, with "Back to the changes" above it. Devices opens from the top bar too.
- **Centre:** the diff. File tree always on the left, names wrap and are never cut; coloured map of files on the right. Without changes,
  the ticket's text.
- **Right:** the chat, as it is today. Logs (app, task, job) are side panels from the right.
- Code gets at least 520px at 1280 and 680px at 1512.

**Workbench is a layer over GitLab.** Ticket, merge request and Pipelines follow GitLab's layout. One link style (`gl-link`: fox mark and
reference, at the right end of the title) opens the GitLab version of anything.

## Screen by screen

**My tickets.** A dropdown grouped by whose turn it is, with four state chips and the next step. Merged ones fold.

**Review.** Three levels: All changes (used most), Since I reviewed, Uncommitted. "See what changed" on a reply in the chat shows that
reply's changes. Files are marked Reviewed; a reviewed file that changes shows only what changed since.

| Level | From → to |
|---|---|
| All changes | where the branch left its base → files now |
| Since I reviewed | per file: the version last marked Reviewed, with the base's later changes carried in → now; a file never reviewed shows whole |
| Uncommitted | the last commit → files now |
| One reply (from the chat) | files when the reply started → files when it ended |

- The base is the open MR's target, else one the user chose, else the branch the work started from, else the project's default branch.
  The page names it, and says when it's only the default.
- Merged tickets show what was merged, from the merged MR. Never "not pushed".

**Comments.** Two kinds that never look alike: private (you and Claude) and GitLab (public). The count above the diff opens all of them as
a list in the centre: reply, resolve, hand over, go to the line and back. A GitLab thread never resolves on one key.

**Ticket.** GitLab's issue page, editable in place, whole or per section. Background, Solution and Testing are offered, never required:
many tickets are pasted emails. Testing is the section at the bottom of the description. Saving refuses to overwrite text changed on
GitLab meanwhile.

**Merge request.** GitLab's Overview only, without its tab row. What blocks the merge shows without scrolling. Merging asks once.

**Starting.** The new chat screen: Gloop with his hand up, the branch name and base, and two buttons. "Hand it over" makes the branch,
worktree and MR (not a draft), moves the card and starts the chat. "Only the branch and merge request" doesn't start it. Typing your own
words puts nothing on GitLab. No explaining text; details on hover.

**Git.** Git alone, like GitHub Desktop: changes, commit, push, fetch, pull, history, merging the base in, conflicts, stash, worktree,
lending the branch to the clone. Undo an unpushed commit; no amend. No commenting on its diff. One hand-over: "Commit and push".

**Run and devices.** launch.json configurations, Flutter and .NET. One app per device. `R` hot reloads, `⇧R` restarts. The screenshot
button copies to the clipboard; Run keeps the ticket's last ten to copy or save several. No "run a task first". Devices: pick a platform and
the usual devices, manage emulators.

**Tasks.** Find and run; a log broken down per step; editing as pipeline-like cards. Builds without a ticket stay in VS Code.

**Pipelines.** Like GitLab and today's Pipelines view.

## Shared parts

- **Progress chips:** for 2 to 12 named things that each have a result (pipeline stages, task steps, starting, approvals, ticket states).
  Filled done, moving running, red and another shape failed, outlined waiting. Name on hover, a word or number beside them.
- **Gloop's buttons:** every button that hands work to Claude is Gloop with an emoji as his arm, without words: 💪 fix, ✍️ draft,
  🔍 look and explain, 🫸 commit and push (the one that keeps its words). A plain line on hover and focus says what happens. ✋ is only a
  picture, on the new chat screen: open hands sit at his sides, in front of him. **Buttons only:** no arms or acting in the chat, loading
  states, lists or notifications, and the rest of the page still says Claude.

## Rules that always hold

1. Nothing typed or scrolled to is lost by changing level, opening a tab, a reload, or Claude answering.
2. Public acts look public, say what they send, and never share a key or a place with a private one. Claude never posts to GitLab.
   Nothing written to GitLab or a commit mentions Claude, Gloop or AI.
3. Buttons only: nothing is sent to Claude or GitLab by itself.
4. One scroller per column. Text contrast 4.5:1. Things pressed often are 24px or more. Focus stays where the work is.
5. Cut before adding. Little text: the user knows what things do.
6. Anything that can lose work keeps a copy first.

## Left out

Rebase and switching branch in Git, parallel task steps, changing a shared command "only here", a live device screen, screenshots of a real
iPhone, click tracking, repo skills (typing `/skill` in the chat still works).
