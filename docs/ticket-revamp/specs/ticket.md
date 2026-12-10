# Spec: the ticket's text

GitLab's issue page, editable in place. Phase 4. The state and next step on it: `states.md`.

## Looks like

| State | Mockup | Picture |
|---|---|---|
| Reading | `e-ticket.html#355/ticket` | [picture](../screens/ticket.jpg) |
| Editing a section | `#355/edit` | [picture](../screens/ticket-editing.jpg) |
| A draft to keep or not | `#355/draft` | [picture](../screens/ticket-draft.jpg) |
| A pasted email | `#1166` | [picture](../screens/start.jpg) |
| The email, rewritten | `#1166/restructured` | [picture](../screens/ticket-from-email.jpg) |
| Merged, to hand over | `#354/ticket` | [picture](../screens/ticket-merged.jpg) |
| Merged, to close | `#15/ticket` | [picture](../screens/ticket-close.jpg) |

## Shows

Title, GitLab link, state and next step, who made it and when; the description cut at its `##` headings; activity and comments; on the right
assignee, labels, milestone, due date, board column, merge request, project. All from GitLab.

## Does

| Control | What happens |
|---|---|
| Edit, or double-click a section | its Markdown in a box. Done keeps it on the page, not on GitLab. Cancel has Undo |
| ✍️ on a section | a draft beside the text, never over it: Keep, Throw away (Undo), Show my text, or ask for a change and press Return |
| ✍️ "The whole description" | every section again, as drafts. Skips ones being edited |
| ✍️ on a pasted email | Background, Solution, Testing from the email; the whole email stays at the bottom, folded |
| Testing: Write, or ✍️ | adds the section at the bottom |
| Edit in the sidebar | changes it on the page; saved with the rest |
| Save to GitLab | one press for everything changed. The bar lists what: "Not on GitLab yet: title, Testing" |
| Undo all | back to what GitLab has. Undo |
| Comment on GitLab; ✍️ | posts as you; drafts into the box, refused if your words are there |
| Hand it to testing | moves the card to the first testing column; saves unsaved text first and says so |
| Close #15 | closes it on GitLab. Undo opens it again |

## Rules

1. Three places, always clear which: your box, the page ("not on GitLab yet"), GitLab. The ticket's tab says "Text not saved".
2. Save is off while a section is being edited or a draft is undecided.
3. **Saving never overwrites someone else.** If the description on GitLab isn't the one you started from: sections only they changed are taken
   over, sections only you changed are saved, and a section both changed shows both and waits for you.
4. Putting the sections together again gives back the exact text when nothing changed: spacing, comments, code fences with `##` in them, uploads.
5. A description without headings is one section called Description. Headings are never demanded.
6. The Testing section keeps its markers (`<!-- workbench:testing -->`), so there's only ever one.
7. A draft never goes to GitLab by itself, and never says who wrote it.
8. Merged tickets are read only, except Testing and comments.

## When it goes wrong

- Saving fails: everything stays on the page. If some of it was saved (text yes, labels no), the bar lists only the rest.
- The draft fails or is stopped: your text is untouched.
- The app reloads: unsaved text is still there.

## Already there / new

- There: testing steps (`wb_testing.py`: `current`, `with_steps`, the tuned prompt, which must not change), `wb_gitlab.py` (`ticket_description`, `set_ticket_description`,
  `comment_on_ticket`, `move_ticket`, `project_labels`), closing (`wb_ticket_writes.close`), description as HTML with uploads.
- New: cutting and joining sections, the three-way save, title and sidebar writes, activity, drafts per section.

## Mockup only

- Its Markdown is a few regular expressions: use `WB.markdown` or GitLab's HTML, as today.
- Asking for a change only adds a placeholder line.
- Open: does GitLab offer a safe way to refuse a save when the text changed meanwhile? Otherwise read again just before writing.
