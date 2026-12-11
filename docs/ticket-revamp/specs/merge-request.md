# Spec: the merge request

GitLab's Overview page, without its tab row: the changes, commits and pipelines have their own screens. `tickets/parts/merge-request`. Phase 4.

⚠ = public and can't simply be taken back. See "What can be got back".

## Looks like

| State | Mockup | Picture |
|---|---|---|
| In review, four things in the way | `panel-mr.html#review` | [picture](../screens/mr-review.jpg) |
| Just started, no commits | `#started` | [picture](../screens/mr-started.jpg) |
| No reviewer yet | `#ready` | [picture](../screens/mr-ready.jpg) |
| No reviewer, and work not pushed | `#unpushed` | [picture](../screens/mr-unpushed.jpg) |
| Changes requested | `#changes` | [picture](../screens/mr-changes.jpg) |
| Conflicts | `#conflicts` | [picture](../screens/mr-conflicts.jpg) |
| Only the pipeline is left | `#running` | [picture](../screens/mr-running.jpg) |
| Ready to merge | `#merge` | [picture](../screens/mr-merge.jpg) |
| Ready, but some work isn't in it | `#merge-unpushed` | [picture](../screens/mr-merge-unpushed.jpg) |
| Asking before the merge | `#merge-ask` | [picture](../screens/mr-merge-ask.jpg) |
| A long description, folded | `#long` | [picture](../screens/mr-long.jpg) |
| Claude's draft | `#draft` | [picture](../screens/mr-draft.jpg) |
| Editing | `#edit` | [picture](../screens/mr-edit.jpg) |
| Merged | `#merged` | [picture](../screens/mr-merged.jpg) |
| A branch, no merge request | `#none` | [picture](../screens/mr-none.jpg) |
| No branch | `#no-branch` | [picture](../screens/mr-no-branch.jpg) |

Title, then description, merge box and activity in one column, with the details on the right. At 1280 by 800 the whole merge box shows without scrolling: that's why a description over 12 lines folds to 9.

## Shows

"develop" is the merge request's own target.

| Fact | From |
|---|---|
| Title, description, author, source and target branch, open/merged/closed, draft | GitLab, GraphQL `mergeRequest` |
| What blocks the merge | GitLab, `mergeabilityChecks` and `detailedMergeStatus` (rules 1 to 4). Never worked out here |
| Approvals: who, and how many are needed | `approvedBy`; `approvalsRequired` and `approvalsLeft` where that GitLab has them (rule 5) |
| Each reviewer's answer | `reviewers.mergeRequestInteraction { reviewState approved }` |
| Threads | `GET …/merge_requests/:iid/discussions`; the same list as `comments.md` |
| Pipeline: state, stages, failed job and its error | the `pipelines` module's branch resource, the same as that screen |
| How many files conflict | `git merge-tree`, the same as Git. GitLab only says that it conflicts, and its answer is what counts |
| Squash and delete, as first ticked | the MR's `squash` and `force_remove_source_branch`; the project's `squash_option` can force squash on or off, and then the box is off |
| "Not in it yet" | Git's shared facts: uncommitted files, commits to push |
| Merged: when, by whom, as which commit | `mergedAt`, `mergeUser`, `squash_commit_sha`, else `merge_commit_sha` |
| Activity | discussions, system notes included, oldest first |
| Assignee, reviewers, labels, milestone | the MR. Choices: project members, labels, open milestones |
| Ticket, state, board column | the shared ticket facts (`states.md`) |

**Shared with the rest of the page:** reviewers and their answers, open threads, the number of blockers, merged, title, board column. Used by the tab, the next step, the ticket's state, My tickets, the comments list and Git.

## Does

Everything purple is public, posted as you. Nothing purple is on a single key or on `⌘↩`.

| Control | What it calls | Off or asks | Then |
|---|---|---|---|
| Edit | title and description in boxes, kept over a reload | merged | focus in the title |
| ✍️ by the description | a new title and description from the diff and the commits, in the same boxes | no commits yet; merged | "Claude's draft", What GitLab has now, Save, Throw away. GitLab keeps the old text |
| Save to GitLab | `PUT …/merge_requests/:iid` with `title`, `description` | empty title | rule 10. Focus on Edit |
| Cancel, Throw away | closes the boxes | | Undo |
| Copy; #355; !177 | the branch's name; the ticket's screen; GitLab | | |
| 💪 on the pipeline | as in `pipelines.md` | Claude is working: "Claude is on it", which opens the chat | |
| Log; See the pipeline | the job's log in the side panel; Pipelines | | |
| 💪 on conflicts; Open Git | as in `git.md`, Merging the base in; Git | | |
| 💪 on a thread | as in `comments.md`. Never posts | | |
| Answer | goes to the thread in Activity | | focus in its reply box |
| Reply | `POST …/discussions/:id/notes` | empty | the box empties; focus stays in it |
| Resolve, Reopen | `PUT …/discussions/:id?resolved=` | | Undo does the opposite |
| Comment | `POST …/notes`: a plain comment, not a thread to resolve | empty | |
| Go to line | the thread in the diff | comments on no line don't have it | |
| Choose people, then Assign Lena, card to Code: Review ⚠ | `PUT …` with `reviewer_ids`, then `move_ticket` | nobody chosen; no commits | rule 8 |
| Ask Lena again ⚠ | GraphQL `mergeRequestReviewerRereview` | "Settle the thread first" (one she opened is open); "Push your work first" | "Lena is asked again" |
| Edit in the details, Save | `PUT …` with only what changed: `assignee_ids`, `reviewer_ids`, `add_labels`/`remove_labels`, `milestone_id` (0 = none) | merged: labels only | rule 9 for reviewers |
| Squash, its message; Delete the branch on GitLab | only choices, sent with the merge | | |
| **Merge into develop…** ⚠ | asks in place, then `PUT …/merge` (rule 6) | hidden while blocked | rule 7 |
| Merge when the pipeline passes… ⚠ | asks; the same call with `auto_merge: true` | | "Merges by itself when the pipeline passes", Cancel |
| Cancel (that) | `POST …/cancel_auto_merge` | | "It won't merge by itself" |
| Mark as ready | `PUT …` with the title without "Draft:" | only on a draft | |
| Push 3 commits and create it ⚠ | pushes as in `git.md`, then `POST …/merge_requests`: not a draft, assigned to you, no reviewer; then the card to In progress, which the button says. The same use case as in `starting.md` | no commits; something to pull; empty title | the merge request, or "Created, but…" (below) |
| Hand it to testing | `move_ticket` to the first testing column | rule 11 | "Its card is in Testing: Staging Internal Track" |
| Close #348 | closes the ticket | | Undo opens it again |
| Clean up in Git | opens Git | | |
| All / Comments | hides the system notes | | |

`Esc` closes the question, then the choices in the details, then leaves the text box, then closes the screen. The question opens with focus on Cancel; closing it returns focus to the merge button.

## Rules

### What blocks the merge

1. A check blocks when its status is `FAILED` or `WARNING`. `INACTIVE` ones aren't used by the project. `CHECKING` means "GitLab is still checking": no count, no merge button, asked again every 3 seconds.
2. An older GitLab without checks: `detailedMergeStatus`, when it's neither `mergeable` nor one of the checking ones.
3. The order on screen, and the words:

| Check | Line | Counts as |
|---|---|---|
| `conflict` | Conflicts with develop | 1 |
| `ci_must_pass` | Pipeline failed at build · No pipeline has passed yet | 1; running: rule 4 |
| `requested_changes` | Lena requested changes | 1, together with `not_approved` |
| `not_approved` | 1 of 2 approvals | 1 |
| `discussions_not_resolved` | 2 open threads | one per open thread |
| `draft_status` | It's still a draft, with Mark as ready | 1 |
| `need_rebase` | GitLab wants develop merged in first, with Open Git | 1 |
| any other | GitLab's name for it in plain words, with the GitLab link | 1 |

4. A failed pipeline, open threads or missing approvals **without** their check show too, with "not needed to merge", and don't count. A running pipeline that must pass is not a blocker but "Only the pipeline is left".
5. "1 of 2 approvals" and its chips only when GitLab requires approvals (a paid feature). Otherwise "Tom approved, waiting for Lena", and it never blocks.

The heading, first match wins: Merged · Closed · Nothing to merge yet (no commits) · Ready for a review? (no reviewer) · GitLab is still checking · Merge blocked: 4 things to clear · Waiting for Lena (nobody has reviewed, or only
approvals are missing) · Only the pipeline is left · Ready, but some work isn't in it · Ready to merge. The number is the server's, the same in every place that shows it.

While it's "Waiting for Lena" or "Ready for a review?" and GitLab would allow the merge, the merge button is there, outlined, and the question adds "Lena hasn't reviewed it." or "Nobody has reviewed it."
Without a reviewer, assigning one stays the main button, and the next step stays "Assign a reviewer". What blocks the merge is listed there too.

### Merging

6. **It always asks once**, in the box itself: "Merge !177 into develop? Everyone on the project gets it, and it can't be undone." With work not in it: "Your 2 uncommitted files and 1 unpushed commit won't be in it. That stays on this Mac
   and needs a new merge request", and the button says "Merge without them". The call sends `sha`: the last commit **as this screen showed it**. If someone pushed since, GitLab refuses (409) and nothing is merged.
   Also sent: `squash`, `squash_commit_message`, `should_remove_source_branch`.
7. Pressing twice merges once, and a merge is never tried again by itself. After it: the ticket is Merged, the card **doesn't** move, the worktree and local branch stay, and the base is fetched.
   The question closes by itself if a blocker appears meanwhile.

### Reviewers and the board

8. Assigning the first reviewer makes the ticket In review and moves its card to the review column. The button says so; without that column it says only "Assign Lena". First GitLab's reviewers, then the card. With work not pushed it warns, and still allows it.
9. Changing reviewers in the details: from none to some moves the card as in rule 8; from some to none moves it back to In Progress. Both are said before Save. Other changes don't move it. Reviewers someone else added meanwhile stay: the list is read again and only your changes applied.

### Text

10. **Saving never overwrites someone else.** GitLab's text is compared with the one you started from. If it changed: nothing is saved, both are shown, yours stays in the boxes. GitLab 19.7 and later refuse by themselves with `lock_version` (409);
    before that, read again just before writing. The description is read back after saving.
11. After the merge, as in `states.md`: the card isn't in or past the testing column → Hand it to testing; it is → "waiting for testing" and Close; the board has no testing column → "All done?" and Close.
    Work left here is named: "Not merged: 2 uncommitted files. Only on this Mac. It needs a new merge request."
12. Nothing sent to GitLab names Claude, Gloop or AI: no title, description, comment or squash message. Claude calls nothing on this screen.
13. The merge request shown is the ticket's main one (`states.md`, part 1): the open one, else the one merged last. With only closed ones: the form for a new one, and above it "!177 was closed without merging", with its GitLab link.

### What can be got back

| ⚠ | How, and the test |
|---|---|
| Merge | not undoable here (GitLab's Revert makes a new merge request). Test: a commit pushed after the screen was drawn → 409, not merged. Two presses → one call. No answer → state read again, no second call |
| Deleting the branch on GitLab | GitLab keeps `refs/merge-requests/177/head`, and the local branch stays. Test: uncommitted files, unpushed commits and the local branch are the same after the merge |
| Saving text | the old text stays under "What GitLab has now" until saved, then Undo. Test: text changed on GitLab meanwhile → not overwritten |
| Assigning, asking again | can be removed, but the notification is sent: so never by a key, a draft or Claude |

## When it goes wrong

| What | Says | Kept |
|---|---|---|
| GitLab can't be reached | "Can't reach {host}. Is the VPN connected?" The last known page stays, dimmed, with its time; public buttons are off | everything typed |
| 409 on merge | "Someone pushed to this branch since you looked. Nothing was merged." The page reloads | squash message |
| 405 or 422 on merge | "GitLab didn't merge it", with its reason, and the checks are read again | |
| 401 or 403 | "You can't merge into develop. Ask a maintainer." The button goes off | |
| No answer to the merge | "GitLab didn't answer. Checking whether it merged…", then what's true | |
| Reviewer assigned, card not moved | "Lena is asked. The card didn't move", with Move the card | |
| Pushed, but not created | "Pushed. GitLab didn't make the merge request", its words, Try again (doesn't push again) | title, description |
| Created, but the description is cut | "Created !177. GitLab didn't save the whole description", with Edit | the full text in the box |
| Posting fails | the error beside the box | the text |
| The draft fails or is stopped | "No draft this time" | your text |
| A pushed commit stops a waiting auto-merge | "It no longer merges by itself: there's a new commit" | |

## Already there / new

| There | Where |
|---|---|
| Checks, reviewers, approvals, threads, pipeline state | `modules/mr-health/server/wb_mr_health.py`: `the_mr`, `health`, `shape` |
| Which checks block, older GitLab, words per check | `modules/mr-health/web/mr-checks.js`: `summary`. Moves to the server: rules live there once |
| Creating, drafting the description, the project's format | `modules/tickets/server/wb_commits.py`: `mr_create`, `mr_draft`, `mr_format`; `wb_gitlab.create_merge_request`, `open_merge_request_for_branch` |
| Threads, reply, resolve | `server/lib/wb_gitlab.py`: `mr_discussions`, `reply_to_thread`, `resolve_thread` |
| Board, moving the card, closing | `wb_gitlab.board`, `move_ticket`; `wb_ticket_writes.close` |
| Labels, plain errors | `wb_gitlab.project_labels`, `classify`, `GitLabError` |

`start_thread` without a position opens a thread that must be resolved: the Comment button needs a plain note instead. `graphql` ignores GitLab's `errors`: one unknown field makes the whole answer empty, so fields some GitLabs lack need their own query.

**New:** merging, auto-merge and its cancel; editing title and description; reviewers, assignee, labels and milestone of an MR; asking again; a plain comment; members and milestones to choose from; system notes; the MR's head commit, squash settings
and merged commit; improving a title; Mark as ready; reopening a ticket.

## Mockup only

Don't copy:

- It counts blockers itself (pipeline, each thread, approvals, conflicts), whether the project needs them or not.
- Two approvals are always needed. On a free GitLab there's no such number.
- It has no draft, closed or still-checking state, and no failures.
- Merged always says "Its worktree is still on this Mac": only when it is.
- "About 7m left" comes from invented times: see `pipelines.md`.
- A new comment has no Undo, and shouldn't: others may have read it.
- Undoing "Close" and "Resolve" pretends nobody saw it; in the app it's a second change on GitLab.
- It has no merge button without a reviewer. The user wants one wherever GitLab allows it (2026-12-10).

**Tried on 2026-12-10** in the Syncfusion fork, on GitLab 19.6.1, the free edition, between throwaway branches:

- `PUT …/merge` with `sha`, `squash`, `squash_commit_message` and `should_remove_source_branch` answers at once with `state: merged`, `merge_user`, `squash_commit_sha` and `merge_commit_sha`. The source branch is gone a moment later.
- An older `sha` → 409 "SHA does not match HEAD of source branch: …", nothing merged. A draft, or one already merged → 405 "405 Method Not Allowed", without a reason: read the MR again to say why.
- `auto_merge=true` while a pipeline waits → still `opened`, with `merge_when_pipeline_succeeds: true`, `merge_user` (who asked) and status `ci_still_running`. `POST …/cancel_auto_merge` works; the status goes back to `mergeable`.
  Where the pipeline isn't required, the status is `mergeable` while it runs, so merging at once is possible too.
- A push stops a waiting auto-merge: `merge_when_pipeline_succeeds: false`, the system note "aborted the automatic merge because the source branch was updated", and the status is `unchecked` for some seconds.
- `POST …/notes` makes a plain comment: `type: null`, `resolvable: false`. Taking "Draft: " off the title makes it ready.
- The branch list can be some seconds behind a deletion. GraphQL introspection is off.

Not tried: asking for a review again (`mergeRequestReviewerRereview`), because it notifies someone. It's built from GitLab's documentation (`projectPath`, `iid`, `userId`); if GitLab refuses, its words are shown. `approvalsRequired` and `approvalsLeft` don't exist on the free edition, and `lock_version` only from 19.7.

## As built

Where it differs from the above:

- **One count:** `server/lib/wb_merge_checks.py` `stops()`. My tickets, the next step, the ticket's state, the tab and this screen all read its answer.
- **The failed job's error** isn't in the pipelines' answer, so the line says which job failed; Log shows why.
- **A description folds** when it's *drawn* over 12 lines high, so long paragraphs fold too.
- **A public button that comes in under the pointer is off for 0.6 seconds:** the question's, each next step after the merge, Move the card, Ask again. A double press can't answer what appears under it.
- **The question is about what it says:** it closes, with nothing merged, when the commit, a blocker, your work on this Mac or its caution changes.
- **Once GitLab answers a merge** (merged, set, or a newer commit), no merge for that commit is offered again, also before the page has read it again.
- **The card follows the reviewers GitLab has** after your change, with whoever else was added meanwhile.
- **A GitLab without `mergeabilityChecks`** is asked again without them, and what blocks comes from `detailedMergeStatus` (rule 2).
- **No answer to the merge:** the server reads once. If that doesn't say either, the page reads every 3 seconds; five answers that it's still open mean it isn't merged. It's never sent again.
- **Text someone else changed** only clashes in the field you changed too. The other field isn't sent.
- **Requested changes that don't block** (free edition): "Ready to merge" with the button outlined, and the question adds "Lena requested changes."
- **The free edition may keep one reviewer.** Who it didn't keep is said.
- **The card's column isn't named** when the card is already there.
- **A merged ticket that isn't among yours** takes its next step from its board, and Hand it to testing moves only its card.
- **💪 on conflicts** puts the request in the chat's box, as the old page does, until the new Git screen has its own.
