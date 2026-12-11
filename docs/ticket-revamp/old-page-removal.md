# Removing the old page

Only once the user has compared the old and new page and says so. Written at the end of phase 9 (2026-12-11), before phase 8 was joined: check the run part against Tasks (phase 8 moved the old Tasks tab into `modules/tickets/parts/tasks`, and the old page's task button now goes through it) and grep for every name before deleting it.
**tickets/web:**
- Delete:
  - `ticket-list.js`, `ws-header.js`, `ws-commit.js`, `ws-start.js` and `branch.js` with `branch.css`;
  - in `workspace.js`, `T.Page` with its tabs and panes, and the ticket.top/ticket.tabs slot drawing;
  - in `ws-actions.js`, the old dialogs (lend, push, switch, worktree open).
- Keep:
  - in `workspace.js`, `T.workspace` and `T.heard`, which the new page uses;
  - in `ws-actions.js`, `T.actions` and `T.fields`;
  - in `ticket-chat.js`, the `newPageBlocker` path.
- In `tickets.js`: remove `PAGE_KEY`, `switchPage`, the list pane, `REFRESH_MS` polling, and the switch button and palette action.
- In `my-tickets-list.js`: remove the "Old page" button.

**tickets/parts/review/web:** delete `compare.js`, `changes-store.js`, `threads.js`, `thread-card.js`, `review-bar.js`, `diff-model.js`, `changes-scroll.js`, `diff-rows.js`, `comment-form.js`, `diff-file.js`, `file-tree.js`, `changes-toolbar.js`, `changes.js`, `review.js`, `diff-matches.js` and `code-review.css`. Keep `word-diff.js` and `review-states.js` (Dashboard).

**tickets/parts/merge-request/web:** delete `mr-checks.js`, `mr-health.js` and `mr-health.css`.

**tickets/parts/run/web:** delete `ar-band.js` and the `ticket.tabs` fill in `ar-tab.js`. Keep the rest: the new Tasks panel uses `A.RunTab`. Check with phase 8 first.

**pipelines/web:** delete `pipeline-tab.js`.

**Server:**
- In `wb_tickets.py`, remove the routes `ticket-description`, `switch`, `checkout`, `worktree/open` and `worktree/lend`.
- Delete `wb_branch.py` (branch-health) and `parts/merge-request/server/wb_mr_health.py`.
- In `wb_commits.py`, remove the routes `commit`, `commit/draft`, `push`, `mr/draft` and `mr/create`. Keep `pushed` and `mr_format`.

**Slots:** `ticket.top`, `ticket.header`, `ticket.band` and `ticket.tabs`. Also remove them from docs/modules.md.

**Tests:**
- Delete `modules/tickets/tests/test_wb_branch.py` and `parts/merge-request/tests/test_wb_mr_health.py`.
- Remove these old-page tests:
  - `test_ticket_page.test_the_old_page_is_one_switch_away`;
  - `test_comments_page.test_the_old_page_shows_and_resolves_an_answer`;
  - `test_ticket_start_page.test_the_old_pages_start_work_is_as_before`;
  - the old-page halves of `test_ticket_run_review_page`.
- Remove `OLD`/`new_page` from `ticket_page.look`, and `test_ticket_switch_page.py`.
