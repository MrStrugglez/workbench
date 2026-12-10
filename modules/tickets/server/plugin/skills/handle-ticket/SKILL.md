---
name: handle-ticket
description: The user hands you this whole ticket, to take to a checked, finished change.
disable-model-invocation: true
---

This one's yours. The user trusts you with the whole ticket.

1. Read the ticket (you were told it at the start of this chat) and the code it touches. Work out what it really needs.
2. If a decision is the user's to make, or the ticket is unclear, ask with AskUserQuestion rather than guess. Otherwise carry on without checking in.
3. Make the change on the branch that's checked out.
4. Check it works the way this repo checks things: its build, tests, lint, whatever it has.
5. Leave it tidy: no stray debug code or files.

Don't commit or push: the user does that from Workbench.

When you're done, tell the user briefly what you changed, how you checked it, and anything they should look at before they commit.
