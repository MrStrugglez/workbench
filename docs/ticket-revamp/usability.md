# Ticket revamp: the usability review

Written before the mockups were finished, so every layout faces the same test. The reviewer didn't design any of them.
The question is only: how directly does the user get the job done? Looks and novelty earn nothing here.

## The jobs

Each starts from the ticket's review screen unless it says otherwise. Jobs marked ★ happen many times a day and count
double.

1. ★ From anywhere, find which ticket needs you and open it.
2. ★ See only what Claude changed in its last reply.
3. ★ Review five files in a row: read each, mark it Reviewed, land on the next.
4. ★ Comment on a line, then send the review to Claude.
5. ★ Read Claude's answer to a comment beside the code it changed, and resolve it.
6. Answer a colleague's GitLab comment yourself; hand another one to Claude.
7. Say what the diff on screen is compared with, without pressing anything.
8. ★ Commit and push.
9. Bring the latest develop in, when it's clean and when it conflicts.
10. Open the MR, then say what still stops it from merging.
11. Run the app on a chosen device, hot reload it, read its log, and get back to the same line of the diff.
12. Find why the pipeline failed and hand it to Claude.
13. Rewrite one section of the ticket's text with Claude, and save it.
14. Start a ticket that has no branch yet.
15. At any moment, read all five: tokens, branch and MR health, ticket state, chat state, app running.

16. ★ See what's left to review in the tree, and open it.
17. Run a task, and find why it failed.
18. Start a ticket with only its branch and MR.
19. Commit only one of two changed files.
20. Lend the branch to the clone, and take it back.

For Tasks and Devices: run a composite task; find the step that failed and why; add and reorder a step, and know which
other tasks it affects before saving; pick a device; take a screenshot of the running app.

## For each job

- Presses and screen changes, counted in the mockup itself, and whether the keyboard alone can do it.
- Is the next control where the eye already is, and does its label say what will happen?
- What is lost on the way: scroll position, the open file, a half-written comment, the chosen diff level?
- Can it go wrong: public mistaken for private, the wrong folder or branch, something that can't be undone?
- Where the mockup doesn't show it, say "not shown". Never assume it works.

## The verdict

- One table: jobs down, layouts across, presses and a one-word grade (direct, fine, slow, broken, not shown).
- For each layout: its three worst problems, each with a concrete fix, and what to take from it whatever wins.
- Hard failures: scrolling inside scrolling, text cut so it can't be told apart, small or hover-only controls for ★
  jobs, contrast under 4.5:1, anything that breaks at 1280×800.
- Today's page goes through the same jobs where the screenshots and code allow, as the baseline. A layout slower than
  today at a ★ job has to fix that before it can be chosen.
