# A ticket's state and next step: the rules

The journey runs from **assigned to you** to **merged and waiting for testing**. The state says where a ticket is. One line says what happens next
and who does it. Both are worked out once, on the server (`modules/tickets/server/domain/`); every place that shows a ticket shows the same answer.
How it looks and what the controls do: `specs/my-tickets.md`.

GitLab decides the state. Workbench's own knowledge (chats, file marks, commits) is used only for the next step: on 2026-12-09 it called #355 and #14 "With
reviewers" because the user had marked every file reviewed, while neither had a reviewer.

## 1. Which merge requests are the ticket's

GitLab's "related" list also holds merge requests that only mention the ticket. One is the ticket's own when either is true:

1. Its source branch starts with `<iid>-`, and it's in the ticket's project.
2. A line of its description starts with Closes, Fixes, Resolves, Implements or Related to, and names the ticket (`#352`, or `group/project#352` from another
   project), and its branch doesn't start with another ticket's number.

It's **yours** when you are its author or an assignee.

**The main one** is the open one the state, the next step and every screen use. With several open: yours before someone else's, then the ticket's project before
another, then the highest number. With none open, it's the one merged last. Closed ones never count.

## 2. The state

The first line that's true wins, read from the top.

| State | True when | What puts it there |
|---|---|---|
| **Merged** | one of its MRs is merged, none is open, and there's no new work since | merging |
| **In review** | its main open MR has a reviewer | assigning a reviewer |
| **In progress** | it has an open MR, or a branch | starting it |
| **Assigned** | nothing above is true | someone assigns it to you |

- **A reviewer** is anyone assigned as reviewer or who approved, except you and bots.
- **A branch** is one named `<iid>-…`, on this Mac or in the clone's copy of GitLab's branches. A branch only on this Mac counts.
- **New work since a merge** is a branch named `<iid>-…` that either has a commit of its own (not a merge, not in the target) made after the last merge, or isn't any
  merged MR's source branch and is checked out somewhere. The old branch, left behind after a squash, is neither.
- **No clone on this Mac:** only MRs count. The ticket is Assigned until it has one.
- Draft, approved, conflicts, a failed pipeline, changes requested, your file marks, the chat and running apps never change the state.
- **It can go back.** No reviewer left: In progress. MR closed without merging: In progress while there's a branch, else Assigned. A new MR or new work
  after a merge: In progress or In review again.

### On and off the list

On it: every open ticket assigned to you. Off it: closed, assigned to someone else, or **Merged with its card in a column after the testing column**. A ticket that
isn't Merged stays, wherever its card is. A reopened ticket comes back, with its state by the same table.

## 3. The next step

Read from the top. The first true line is the one shown.

| # | Who | Line | True when | Stuck | Opens |
|---|---|---|---|---|---|
| 1 | You | Claude asks you something | a chat of the ticket waits on a permission, question or plan | yes | the chat, at the question |
| 2 | Claude | Claude is working | a chat of the ticket is working or starting | | the chat |
| | | **Merged stops here: see "When merged". Assigned: You, "Start it"** | | no | the start buttons |
| 3 | You | Conflicts with develop | the main MR conflicts with its target | yes | Git |
| 4 | You | Behind develop | the project only merges up-to-date branches, and this one isn't | yes | Git |
| 5 | You | Pipeline failed · Pipeline cancelled | the MR's newest pipeline ended so, and nothing waits to be pushed | yes | Pipelines |
| 6 | You | Changes requested | a reviewer asked for changes, nothing was pushed since, and nothing waits to be pushed | yes | the merge request |
| 7 | You | Answer Lena | a colleague had the last word in an open thread; one line per colleague, longest waiting first | yes | all comments, at that thread |
| 8 | You | 6 files to review | changed files not marked Reviewed as they are now | no | Since I reviewed |
| 9 | You | Claude answered 2 comments | private comments whose last word is Claude's and that you haven't resolved | no | all comments, at the first |
| 10 | You | Commit 2 files | uncommitted files where the branch is checked out, new ones included | no | Git |
| 11 | You | Push 1 commit | commits to push, counted as in `specs/git.md`, rule 4 | no | Git |
| 12 | You | Ask Lena again | she asked for changes, and you pushed since | no | the merge request |
| | | **If none of 3 to 12 is true, one of "Nothing left" below** | | | |

### Nothing left

| State | Who | Line | The first that's true | Opens |
|---|---|---|---|---|
| In progress | You | Nothing changed yet | no commits of its own and no changed files | the chat |
| | You | Make the merge request | no open MR | the merge request, at its form |
| | You | Assign a reviewer | otherwise | the merge request |
| In review | You | Merge it | a reviewer is done, GitLab would merge it, it's no draft, no pipeline is running | the merge request |
| | Others | Waiting for Lena and Tom | reviewers who aren't done | the merge request |
| | Others | Pipeline running | it's running or queued, or the MR is set to merge by itself | Pipelines |
| | You | Mark it ready | it's a draft | the merge request |
| | You | See what blocks it | otherwise | the merge request |

- **A reviewer is done** when they approved; or when they reviewed, asked for no changes, and no thread they started is open. If GitLab says approvals are missing
  (`not_approved`), only approving counts. An approval that GitLab withdrew after a push doesn't count.
- **GitLab would merge it** when its merge status is `mergeable`, or it hasn't checked yet (`checking`, `unchecked`, `preparing`, `approvals_syncing`). It checks late, and the merge request screen
  asks again.

### When merged

| Who | Line | True when | Opens |
|---|---|---|---|
| You | Close it | the project's board has no testing column | the ticket, at Close |
| Others | Waiting for testing | its card is in the testing column | the ticket |
| You | Hand it to testing | otherwise | the ticket, at that button |

- Lines 3 to 12 never show on a merged ticket. Files left in its folder are named in the review, not here.
- The user makes staging builds on their own Mac and hands tickets over when one has the change. GitLab can't tell, so "Hand it to testing" shows from the merge on, and they choose which tickets.

### Details

1. **Waiting never hides something of yours.** A line of yours always wins over waiting. Only Claude working hides your lines, all but his question.
2. **"+5"** is how many more of lines 3 to 12 are true, each colleague in line 7 counting as one. The "Nothing left" and "When merged" lines are never added. "Claude asks" counts
   3 to 12 behind it. Claude's and others' lines have no "+". Hover and focus list the rest in order.
3. **Stuck** means line 1, 3, 4, 5, 6 or 7 is the one shown. These come first, so nothing that can wait hides one. Amber is only for stuck.
4. **A push replaces only the problem it may fix.**
   - Pipeline, requested changes: gone while commits wait to be pushed. "Push 1 commit" then says what to do.
   - Conflict: with a clone, true when git says the branch as it is here conflicts with the last fetched target, or when GitLab says so and nothing waits to be pushed. Without a
     clone, GitLab's word. Behind works the same way.
   - Answer, files and the rest: never hidden.
   - Uncommitted files fix nothing yet, so they hide nothing.
5. **To answer:** a thread that can be resolved counts until it's resolved or you have the last word. A plain comment counts until you write anything on the MR after it. Not
   counted: system notes and bots. Handing a thread to Claude doesn't answer the colleague: it's hidden while he works (line 2) and counts again when he stops, whatever he answered you.
6. **Someone else's main MR:** lines 3 to 6, 8, 12 and "Nothing left" aren't yours. Line 7 counts only threads you wrote in. With nothing of yours left: Others, "Waiting for
   Tom", its author.
7. **Names** are first names; full names if two on the same ticket share one. "Lena and Tom", "Lena, Tom and Sipho". One is "1 file", "1 commit", "1 comment".
8. **The branch named** in lines 3 and 4 is the MR's target.
9. **A fact that isn't known** (still loading, or its source failed) is never taken as "no". A line above it that is true still shows. Otherwise the line stays empty, and nothing from "Nothing left"
   is claimed. A part that's turned off is different: its facts are simply "none".
10. **Chats** are Workbench's chats on the ticket. Claude in VS Code or a terminal doesn't count.

## 4. The order of tickets

Who: You, Claude, Others. Then the line shown: 1, 3 to 12, then Merge it, Mark it ready, Assign a reviewer, Make the merge request, Nothing changed yet, See what blocks it, Hand it to testing, Close it, Start it. Then
the higher number first, then the project's path. Claude's and Others' lines all rank the same.

## 5. The board

A card's column is a label. Labels lag (of six merged tickets, four sat in Code: Review and two in no column), so they decide nothing but "When merged" and leaving the list.

**Which column is which.** Columns are taken in board order, names compared without capitals, and the first match wins:

| | The first column whose name | optimi-app | optimi-app-api |
|---|---|---|---|
| In progress | starts with "development", or has the words "in progress" or "doing" | Development: In Progress | Development: In Progress |
| Testing | has the word "testing", "test" or "QA" | Testing: Staging Internal Track | none |
| Review | has the word "review", and comes before the testing column if there is one | Code: Review | none |

- optimi-app goes on with Ready for Release Build, Testing: Prod Internal Track, Store: Review. Those are all **after** the testing column, so they take a merged ticket off the list.
- The board is the project's first board with columns, else its group's. A card with several column labels is in the last of them.
- No board at all: no testing column.

**What moves a card.** Only the press that changes the state, which says so, and only to a column the board has:

| Press | Card goes to |
|---|---|
| Making a merge request, at the start or later | In progress |
| Assigning the first reviewer | Review |
| Removing the last reviewer | In progress |
| Hand it to testing, one or several | Testing |
| Merging | stays |
| Closing | its column label comes off, as on GitLab's board |

## 6. Example tickets

Test cases. All are optimi-app (target develop) unless they say API. "MR" means open and yours; "Lena" means she is a reviewer who hasn't looked yet. Facts not named are "none".

| # | Facts | State | Who | Line |
|---|---|---|---|---|
| 1 | no MR, no branch | Assigned | You | Start it |
| 2 | no MR, no clone here | Assigned | You | Start it |
| 3 | branch only on this Mac, nothing changed | In progress | You | Nothing changed yet |
| 4 | branch only on this Mac, 2 commits, all files reviewed | In progress | You | Push 2 commits |
| 5 | branch on GitLab with commits, no MR, all reviewed | In progress | You | Make the merge request |
| 6 | MR without changes | In progress | You | Nothing changed yet |
| 7 | MR with changes, all reviewed and pushed (real: #355, #14) | In progress | You | Assign a reviewer |
| 8 | MR, 2 files to review (real: #352) | In progress | You | 2 files to review |
| 9 | MR, conflicts, 1 file to review | In progress | You, stuck | Conflicts with develop +1 |
| 10 | MR, GitLab says conflict; develop merged here without conflicts, 1 commit to push | In progress | You | Push 1 commit |
| 11 | MR, git says it still conflicts, 1 commit to push | In progress | You, stuck | Conflicts with develop +1 |
| 12 | MR, chat waits on a question, conflicts, 2 files to review | In progress | You, stuck | Claude asks you something +2 |
| 13 | MR, chat works, pipeline failed | In progress | Claude | Claude is working |
| 14 | MR, Lena | In review | Others | Waiting for Lena |
| 15 | MR, Lena and Tom | In review | Others | Waiting for Lena and Tom |
| 16 | MR, Lena, pipeline failed | In review | You, stuck | Pipeline failed |
| 17 | MR, Lena, pipeline failed, 1 commit to push | In review | You | Push 1 commit |
| 18 | MR, Lena, pipeline failed, 2 files uncommitted | In review | You, stuck | Pipeline failed +1 |
| 19 | MR, Lena asked for changes, 1 file to review | In review | You, stuck | Changes requested +1 |
| 20 | MR, Lena asked for changes, 2 commits to push | In review | You | Push 2 commits |
| 21 | MR, Lena asked for changes, pushed since, all reviewed | In review | You | Ask Lena again |
| 22 | MR, Tom approved, Lena and Tom wait for answers, pipeline failed, 6 files to review, Claude answered 3, 2 uncommitted, 1 to push | In review | You, stuck | Answer Lena +5 |
| 23 | MR, Lena wrote a thread, you had the last word | In review | Others | Waiting for Lena |
| 24 | MR, Lena's thread was handed to Claude, who has stopped | In review | You, stuck | Answer Lena |
| 25 | MR, Lena approved, `mergeable` | In review | You | Merge it |
| 26 | MR, Lena reviewed, left nothing open, `mergeable` (real: #353) | In review | You | Merge it |
| 27 | as 26, but `not_approved` | In review | Others | Waiting for Lena |
| 28 | MR, Tom approved, Lena hasn't looked, `mergeable` | In review | You | Merge it |
| 29 | MR, Lena approved, pipeline running | In review | Others | Pipeline running |
| 30 | draft MR, Lena approved, `draft_status` | In review | You | Mark it ready |
| 31 | MR, Lena approved, `locked_paths` | In review | You | See what blocks it |
| 32 | MR, Lena approved, then removed as reviewer and her approval withdrawn | In progress | You | Assign a reviewer |
| 33 | Tom's MR for your ticket, pipeline failed, no reviewer | In progress | Others | Waiting for Tom |
| 34 | Tom's open MR with Lena, and yours without a reviewer, all pushed | In progress | You | Assign a reviewer |
| 35 | another ticket's open MR only mentions this one | Assigned | You | Start it |
| 36 | MR closed without merging, its branch still here, all pushed and reviewed | In progress | You | Make the merge request |
| 37 | merged, card in Code: Review | Merged | You | Hand it to testing |
| 38 | merged, card in no column | Merged | You | Hand it to testing |
| 39 | merged, card in Testing: Staging Internal Track | Merged | Others | Waiting for testing |
| 40 | merged, card in Ready for Release Build, or Testing: Prod Internal Track | off the list | | |
| 41 | API, merged | Merged | You | Close it |
| 42 | squash merged, the old branch and 2 uncommitted files still here | Merged | You | Hand it to testing |
| 43 | merged, chat waits on a question, 2 files uncommitted | Merged | You, stuck | Claude asks you something |
| 44 | merged, then a second MR without a reviewer, all pushed and reviewed | In progress | You | Assign a reviewer |
| 45 | merged, then a new branch checked out, nothing changed | In progress | You | Nothing changed yet |
| 46 | merged and closed, then reopened with no column | Merged | You | Hand it to testing |
| 47 | MR, Lena, files to review not known yet | In review | | empty |
| 48 | MR, Lena, pipeline failed, files to review not known yet | In review | You, stuck | Pipeline failed |
| 49 | merged, the board couldn't be read | Merged | | empty |
| 50 | open MR, Lena, card in Store: Review | In review | Others | Waiting for Lena |
