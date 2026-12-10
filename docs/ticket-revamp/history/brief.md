# Ticket revamp: the brief

Workbench is one developer's local Mac app for working GitLab tickets with Claude. The Ticket page has grown into
information overload: screens inside screens, scrolling inside scrolling. We are choosing a new layout. This stage
makes mockups only; no app code changes.

## What the user asked for, in their order

1. Easy access to the tickets assigned to them, each with a simple indicator of its status.
2. Inside a ticket: manage its branch and git worktree, the workspace they and Claude share.
3. Review Claude's changes very accurately. **The most important part**: the diff at specific levels relative to the
   ticket's branch, and commenting on it the way a reviewer naturally does. GitLab comments show too, to answer
   personally or hand to Claude. Claude's side is local only: it never posts to GitLab, it answers inside Workbench.
4. Test the app from the repo's own .vscode/launch.json, with a device picker for Flutter (a Device Manager module).
5. Git steps (commit, merge the target in, push, open the MR) to get to "MR in review".
6. Then watch the pipelines of the ticket's changes.

Also: edit the ticket's own text in place, from a template, with Claude writing parts or all of it.

Monitor at all times, at a glance: (1) token usage, (2) branch and MR health, (3) the ticket's state, (4) the chat's
state, (5) whether an app is running for that ticket. Git information is "all over the place" today and deserves one home.

**Keep:** the chat on the right, always there, as it is. Claude by their side at every step, and the playful
"Handle it, Claude" hand-over buttons. **Drop:** repo skills (menu, Tackle button).
**Disliked:** list on the left + big header in the middle + tabs under it. They want options, novel, even radical.

## Settled earlier; keep to these

- Two comment channels that never look alike: Private (user and Claude) and GitLab (colleagues, public).
- "Reviewed" marks per file; a reviewed file that changes again shows only what changed since.
- GitLab replies are posted by the user. "Draft with Claude" may fill the box, never send it.
- Testing steps are a section at the bottom of the ticket's description. Buttons only: no automatic prompts.
- The app's run log is a drawer sliding in from the right over the page. Not docked, not in a tab.
- The user prefers fewer, simpler things. Cut before adding. No settings screens.

## What we measured

- At 1512×945, the diff's code column is about 310px wide (a fifth of the window) and starts about 500px down. Above
  it: title, meta, branch line, stage strip, MR band, tabs, a three-row toolbar. 109 controls in the middle column.
- Three nested scrollers in the middle plus the ticket list's and the chat's own.
- 6 of the 11 tickets in the list are already merged; they take as much room as live ones.
- Stored use across 12 tickets: 395 files marked Reviewed, 56 private comments, 25 review rounds sent to Claude,
  189 typed ticket-chat messages, 63 questions Claude asked. Review and chat are the heart. "Commit in sensible
  commits, then push" was sent 6 times and "bring the latest develop in" 5 times: both deserve one-press buttons.
- Claude ran adb 348 times, and the user often asks for screenshots of the app's screens to send to colleagues.
- Two main repos: a Flutter app (target develop) and a .NET API (target staging, launch type coreclr, no device).

## Diff levels to offer

Whole ticket (where the branch left its target → now), As on GitLab, Not pushed, Uncommitted, Since my last review,
Still to review, and new: **Claude's last turn** (what the latest reply changed). One commit too. The page must always say in
plain words what is being compared with what.

## Real sample content

#355 "Fall back to the artifact service URL when a Cloudflare download or cover fails": optimi-app, !177 → develop,
23 files +394 −80, 23/23 reviewed, with reviewers, $6.82, 15m. #353 "Library: Hide unassigned books instead of deleting
them": !175, with reviewers. #352 "Project: Add a Windows build runner for staging builds": !174, yours to review.
#14 "ECUser: Remove the EC migration endpoints": optimi-app-api, !15 → staging, with reviewers. Merged: #354, #348,
#347, #346, #15, #13. #1166 not started. Files look like
`lib/features/developer/domain/usecases/get_developer_cloudflare_download_failure_rate_use_case.dart`: long paths.
For the mockups invent a livelier state of #355: 2 files uncommitted, 1 commit not pushed, 3 commits behind develop,
17/23 reviewed, one GitLab thread from a colleague, one private thread Claude answered, app running on a Pixel 8.

Screenshots of today's page: `/tmp/wbshots/now/` (changes, review, run, pipeline, t348, dashboard).

## A mockup

- One self-contained HTML file: inline CSS and plain JS, no network, no libraries. Dark theme, using the tokens of
  `web/workbench.css` (copy the `:root` dark values and the green accents used by `.button.primary`), so it looks
  like Workbench grown up, not another product.
- Designed at 1512×945; must hold at 1280×800. Chat on the right in every ticket screen (a believable static one).
- Really clickable between its screens, each also reachable by `#hash`, so they can be captured.
- One scroller per column, never one inside another. Real content, realistic long names, real-looking Dart diff.
- Text is plain and short. Every control does something obvious. Contrast at least 4.5:1 for text.
- Check your own work: `/tmp/wbshots/snap <file:// url> 1512 945 "#hash||/tmp/wbshots/<you>/<name>" …` writes
  `<name>.png` (make the folder first; the first argument has no hash; the part between the bars may be JS to run). Look at the pictures and fix what is wrong.
- Write only your own mockup file here, and captures in /tmp. Change nothing else in the repo. Never touch `data/` or
  the running server (port 47824).
