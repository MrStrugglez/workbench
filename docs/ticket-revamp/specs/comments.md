# Spec: comments

On the diff, and all in one list. Phase 3d.

## Looks like

| State | Mockup | Picture |
|---|---|---|
| Writing one | `e-ticket.html#355/comment` | [picture](../screens/review-writing-a-comment.jpg) |
| A GitLab thread in the diff | `#355/thread` | [picture](../screens/review-thread.jpg) |
| A comment on no line | `#355/general` | [picture](../screens/comments-general.jpg) |
| All comments | `#355/comments` | [picture](../screens/comments-all.jpg) |

## Shows

Two kinds, never alike: **private** is a note stuck to the code (lock, orange); **GitLab** is a framed public record (globe, purple, "everyone on !177 reads this").

| State | Private | GitLab |
|---|---|---|
| open | goes with your next review | to answer |
| out | with Claude now | Claude is on it and answers here, not on GitLab |
| back | Claude answered | Claude answered you, not GitLab (a private note inside the thread); or you answered last |
| resolved | by you | by whom |

The counter: "6 comments, 5 for you"; on one, "2 of 6"; none open, "3 resolved". Amber while a colleague waits.

## Does

| Control | What happens |
|---|---|
| Line number or `+`, dragged over several, or `C` | opens the box under the last line. `C` uses the chosen line if it's on screen, else the first visible one |
| Private / GitLab in the box | switches kind, keeps the text. GitLab only with an MR |
| Add to review, `⌘↩` | waits for your next review |
| Comment on GitLab, Reply on GitLab, Resolve on GitLab | posted as you at once. **Never on `⌘↩` or a single key** |
| Send review to Claude, `⌘↩` with no box open | all waiting comments and the overall note go as one round |
| ✍️ on a GitLab thread | writes a reply in the box. Refused if your own words are there |
| 💪 on a GitLab thread | asks Claude to change the code or say why not; the answer is only for you |
| Resolve, `E` | private: resolved, and the next one comes up. GitLab: `E` only moves to its button |
| Delete | a waiting comment or reply. Undo |
| The counter, `V` | every thread in the centre, in place of the diff |
| Go to line | the thread in the diff; "All comments" or Escape returns to the same card |

## Rules

1. **One order, in the list and for `N`:** To answer on GitLab · Claude answered · In your next review · With Claude · You answered last · Resolved (folded). Within a group, by file
   order and line; comments on no line last. "For you" counts the first two groups.
2. **One position,** shared by the list and the diff.
3. After answering or resolving, go to the next in that order, else the previous, else "Nothing left to answer".
4. A thread shows at its line at every level that has the line; otherwise going to it switches to All changes. If the line is gone, the list shows it as it
   was: "this line has changed since".
5. One unfinished comment at a time per ticket. Starting another goes to the first: "You have an unfinished comment". Out of sight, the bar names its file with "Go to it".
6. Nothing typed is cleared by Claude answering, a poll or a level.
7. After posting, no hand-over button may land under the pointer.
8. Claude never posts, resolves or reacts on GitLab.
9. Claude never resolves a private comment either. Today `apply_replies` resolves the ones he calls fixed; now they stay under "Claude answered" until you resolve them.

## When it goes wrong

- Posting fails: the text stays in the box, the error is beside it.
- GitLab can't be reached: private comments work; GitLab threads show as last seen, their buttons off.
- A colleague answers while you type: their message appears above, your text stays.
- Claude's answer names no comment: it stays "with Claude", and the reply is in the chat.

## Already there / new

- There: rounds, replies read back by id, suggestions (`wb_reviews.py`: `submit`, `apply_replies`, `apply_suggestions`); GitLab threads, replies, resolve, draft (`wb_review_tabs.py`,
  `wb_gitlab.py`); `thread-card.js`, `comment-form.js`.
- Done in phase 3d, in the review part: the rules in `web/domain/review-threads.js`, what's kept and sent in `web/state/review-talk.js`, and in `web/ui/` the thread, the box, the list, picking lines, going
  from one to the next (`review-comment-acts.js`) and the keys. Who waits for you is the server's answer (`to_answer` in `wb_next_step.py`, `waits_for_you` in `wb_private_comments.py`), also for My tickets.
- `tests/test_comments_page.py` presses real keys and the real mouse button, also every key from every box and button to see that none posts on GitLab. Its GitLab and Claude are stand-ins.

## As built

- A comment on GitLab goes on the last of the lines picked, and the box says so ("on line 57"). GitLab's comments over several lines aren't used. A screenshot can't go on GitLab from here.
- `⌘↩` in a box for GitLab says that only its button posts. Elsewhere, a half-written comment or private reply is shown first instead of sending the review without it.
- The box keeps to its line when the file changes, known by its text and the lines around it. When it can't be told from others like it, GitLab is off until you pick the line again. GitLab's comment is
  refused when the file changed after the page last read it. A box that had to become private stays private until you pick GitLab again.
- A log at the side or the list of tickets keeps the keys from the diff under it.
- `E` and `A` bring a comment that's out of sight into view first; pressing again does it.
- Resolving with a half-written reply in the thread goes to the reply instead.
- Plain GitLab comments that can't be resolved count as resolved once you wrote anything after them, as My tickets does.
- On a merged ticket comments are read only, but private ones can still be resolved.
- Without the branch checked out, Send and 💪 are off and say why.
- A resolved thread in the diff is one folded line; in the list it's whole.
- Changing a waiting comment isn't there: delete it and write it again.

## Mockup only

- Claude's answers are canned, and Undo of a GitLab resolve pretends nobody saw it. In the app, undoing it opens the thread again on GitLab.
- A GitLab comment at a level other than All needs a line GitLab knows: on a line not pushed, only private is offered, with why.
