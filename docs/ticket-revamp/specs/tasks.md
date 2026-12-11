# Spec: Tasks

Find a task from the repo's `.vscode/tasks.json`, run it in the ticket's folder, read its log step by step, and change tasks as a pipeline
of cards. Part `tickets/parts/tasks` (module `tickets-tasks`). Phase 8: running and the log first, then changing.

Words used here: a **task** is one entry in `tasks.json`. A **flow** is a task with `dependsOn`. A **step** is one command of a run.

## Looks like

Tasks, `panel-tasks.html`. In the page: `e-ticket.html#355/tasks` ([picture](../screens/tasks.jpg)).

| State | Mockup | Picture |
|---|---|---|
| As it opens: recent runs, then the tasks | `#tasks` | [tasks](../screens/tasks-tasks.jpg) |
| One running | `#running` | [running](../screens/tasks-running.jpg) |
| Single steps and Windows unfolded | `#more` | [more](../screens/tasks-more.jpg) |
| Finding | `#find` | [find](../screens/tasks-find.jpg) |
| Asking before a run | `#ask` | [ask](../screens/tasks-ask.jpg) |
| Nothing run yet | `#first` | [first](../screens/tasks-first.jpg) |
| Branch lent to the clone | `#lent` | [lent](../screens/tasks-lent.jpg) |
| No branch | `#nobranch` | [nobranch](../screens/tasks-nobranch.jpg) |
| A repo without flows | `#api` | [api](../screens/tasks-api.jpg) |
| A task only VS Code can run | `#locked` | [locked](../screens/tasks-locked.jpg) |
| Choosing a task to change | `#change` | [change](../screens/tasks-change.jpg) |
| Its steps; eight steps on two rows | `#edit`, `#long` | [edit](../screens/tasks-edit.jpg), [long](../screens/tasks-long.jpg) |
| A shared command changed | `#command` | [command](../screens/tasks-command.jpg) |
| Adding a step | `#add` | [add](../screens/tasks-add.jpg) |
| What saving changes | `#save` | [save](../screens/tasks-save.jpg) |
| A new task | `#new` | [new](../screens/tasks-new.jpg) |

The log, `panel-task-log.html`, a side panel over the chat.

| State | Mockup | Picture |
|---|---|---|
| Failed, open at the error | `#failed` | [failed](../screens/task-log-failed.jpg) |
| Running | `#running` | [running](../screens/task-log-running.jpg) |
| Passed | `#done` | [done](../screens/task-log-done.jpg) |
| Handed to Claude | `#handed` | [handed](../screens/task-log-handed.jpg) |
| Asking before running again | `#ask` | [ask](../screens/task-log-ask.jpg) |
| A task of one step | `#api` | [api](../screens/task-log-api.jpg) |

## Shows

| Fact | Where it comes from |
|---|---|
| "Runs in #355's worktree", path on hover | the folder the ticket's branch is checked out in (git) |
| "Runs in your clone, where #355's branch is now" | the same, when that folder is the clone |
| Tasks, their names and steps | `.vscode/tasks.json` (rules 1 to 12) |
| Recent: the last run of up to three different tasks, newest first | Workbench's saved runs of this ticket |
| "Failed at step 4 of 5, 14:02" | the saved run. Older than today: the day as well |
| "Step 4 of 6, Flutter Build, about 4m 06s left", chips per step | the live run and rule 36 |
| "6m" on a button, "Takes about 2s" on a step or card | rule 36. No time when nothing is known |
| A flow's steps at the bottom, while you point at or focus its button | `tasks.json` |
| "in 14 tasks", "Also changes 13 other tasks" | `tasks.json` with your changes in it (rule 14) |
| Log: tab per run, newest first, up to 8. Top edge in the run's colour | saved runs |
| Log: each step's result, time, one plain line, command and output | the saved run, its output and rules 37 to 41 |
| Log: the error, file and line, four lines of code round it | the output; the code is read when the step fails and kept with the run |
| A run Claude started: "by Claude" after the folder in the log | the run's `by` |

The top bar's tab is in `page.md`: the live run, else the latest.

## Does

### Finding and running

| Control | What it does |
|---|---|
| Opening the screen (`T`) | focus goes to "Find a task" |
| Find a task | every word must be in the name, in any order, any case. Flows first, tasks this Mac can't run last |
| `↑` `↓` `↩` in it | move the mark, run the marked one. `Esc` empties it, then closes the screen |
| A task's button | runs it, or asks first (rules 23 to 28). The log opens on the new run, the search empties |
| A running task's button | opens its log |
| Locked button | opens the repo's folder and `tasks.json` in VS Code. Why, on hover and focus |
| "Needs a PC" | off |
| A recent row, Log, See why | opens that run's log |
| Run again | as the task's button, with today's `tasks.json` |
| Stop | stops at once, without asking (rule 31) |
| "25 more, the single steps and Windows" | unfolds them. Remembered per project |
| Change tasks | the same table with pens: choose one to change it, or New task |
| Make the branch (no branch) | opens the start screen. Branch without a folder: "Open its worktree" |

**A question** appears under the pressed button. Focus goes to "Don't run". `Esc` or pressing beside it means don't run, and focus returns to the button.

### The log

| Control | What it does |
|---|---|
| A tab | shows that run. A run that starts takes the panel, unless you're reading another run that failed |
| A step | folds or unfolds. Open by itself: the failed step, the running step, the only step |
| Opening a failed run | scrolls to the error |
| Output of a live step | follows the end, until you scroll up |
| "Show 7 earlier lines" | shows all. Folded when there are more than 13 lines: the last 10 show |
| File and line | opens it in VS Code there |
| Copy output | the command and the whole output of that step, without colours |
| Show in Finder | only when the step said "Saved <path>" and the file is still there |
| 💪 | sends the failure to the ticket's chat (rule 42), closes the panel so the chat shows |
| "Claude has it. See the chat" | closes the panel. Stands in 💪's place until that task runs again |
| Run again from step 4 | rules 29 and 30 |
| Run again, Run all again | from the first step |
| `Esc` | closes the question, then the panel. Focus returns to what opened it |

### Changing a task

| Control | What it does |
|---|---|
| Name | renames it, everywhere it's used (rule 19). Taken or empty: says so on leaving the field, and the old name comes back |
| A card | chooses the step: its command is below. The first is chosen at the start |
| Drag a card, or arrows on its handle | moves it, also to another row. A green line shows where. `Esc` drops the drag. Focus stays on the handle |
| ✕ on a card | takes the step out of this task. The task itself stays in the file |
| Add a step | choose a task, or type a new command. It becomes the last step and is chosen. Focus returns to the button |
| The command | edited in place. With `args`: one argument per line |
| ⋯ | Copy as a new task, Open in VS Code, Delete (off while a task or launch configuration needs it, and says how many) |
| Discard | back to what's on disk. Undo |
| See what changes | the list of changes, every task each one affects, and the diff of the file |
| Save tasks.json | rules 15 to 22. Then back to the list, with "Saved" |
| Back, `Esc` | one screen back. Changes are kept, and the list says: "You have changes to tasks.json that aren't saved. Tasks run as they were." |

## Rules

### From file to steps

1. `tasks.json` is read as VS Code reads it: comments, trailing commas, `osx` laid over each task. `options` at the top of the file, and the
   `options` inside a top `osx`, lie under each task's own.
2. **Steps of a run:** for each name in `dependsOn`, in order, its steps; then the task's own command. This goes down through flows in flows.
   A task that comes up twice runs once, the first time.
3. Example: `Build: Android | Staging` has five names in `dependsOn` and no command: five steps.
4. Steps always run one after the other. Without `"dependsOrder": "sequence"`, VS Code starts them side by side; here they still go in order.
5. `${workspaceFolder}`, `${workspaceRoot}`, `${workspaceFolderBasename}`, `${cwd}`, `${userHome}`, `${pathSeparator}`, `${/}` and `${env:NAME}`
   are filled in. `${workspaceFolder}` is always the ticket's folder, also when the file came from the clone.
6. Tasks with `"hide": true` aren't listed. They still run as steps.
7. **Groups.** "Build: Android | Staging" is group Build, thing Android, variant Staging. With a variant, the row is "Build Android" and the button
   "Staging". Without: row "Project", button "Build Runner". No colon: row "Other". Rows without variants come first, else the file's order.
8. **In front:** every group that has a flow in it. Folded: the rest, and what needs Windows. A repo without flows shows everything.
9. **Needs a PC:** a step's command has the word `windows` or `msix`, or the word Windows is in its name.
10. **Locked:** Workbench can't run the task as VS Code would. A flow is locked when one of its steps is.

| Locked because | Says |
|---|---|
| its `type` isn't `shell` or `process` | A VS Code extension provides it (type npm) |
| another `${…}` in its command, arguments, folder or environment | VS Code fills in ${input:flavor} when it starts |
| a `dependsOn` entry isn't a name | It runs a task of another folder |
| a step before the last has `"isBackground": true` | Only VS Code knows when it's ready |
| two tasks have its name | Two tasks are called this |
| a step is missing, or tasks run each other in a circle | Project: Lint isn't in tasks.json · They run each other: A, B, A |

11. A locked command is read only. The flow round it can still be changed, so a missing step can be taken out.
12. Commands get no input. A task that asks for something in the terminal ends there, with what it printed.

### What can be changed

13. A task's cards are its own `dependsOn`, **not** the flattened steps. A step that is a flow is one card ("3 steps"); its steps show below, and are
    changed by opening that task. A command of the task's own is the last card; it can't be moved or taken out.

| Can be changed | Only in VS Code |
|---|---|
| name, order, steps in and out, command, plain `args`, new, copy, delete | `options`, `type`, `problemMatcher`, `group`, `osx` as such, arguments written as objects or with a line break in them |

14. **Affected tasks:** every task that runs the changed one, directly or through another flow, counted with your changes in it. Hidden ones too. The
    save screen names each of them, for a command, a name, an order, a step added or taken out. There is no "change it only here".
15. A task can't be added to itself, twice to one flow, or where it would make a circle: those aren't offered. Locked ones are shown, off.
16. A new command becomes a task of its own, named "Step: " and its first three words, with a number if that's taken. Taken out again
    before saving, it's gone.
17. "See what changes" is off until the task has a name and at least one step or command, and no command is empty.

### Saving

18. **Only the edited text changes.** The server finds the exact place of each value and replaces that. Everything else stays byte for byte: comments,
    order of tasks and keys, indent, line ends, the last line.

| Change | What is written |
|---|---|
| command | that string. When `osx` overrides it, the one in `osx`, and the save screen says "on a Mac" |
| an argument | that string; added and removed ones as their own lines |
| steps | entries moved, added or removed inside `dependsOn`; a comment on an entry's line goes with it. One name as plain text becomes a list only when a second is added |
| steps of a flow without `sequence` | also `"dependsOrder": "sequence"`. The save screen says "Runs in order from now on, in VS Code too" |
| the last step taken out | `dependsOn` and `dependsOrder` go |
| a new task | after the last one; a copy after its original. `type` shell and an empty `problemMatcher`; a copy keeps everything |
| a deleted task | it, its comma and the comments directly above it |

19. **A rename** also changes the name in every `dependsOn`, and in the same folder's `launch.json`: `preLaunchTask` and `postDebugTask`, of
    configurations and compounds. optimi-app-api's `launch.json` uses "Project: Build" this way. The save screen then shows both files.
20. **Check before writing:** the new text is read again and must mean exactly what the screen shows. If not, nothing is written.
21. Both files are written to a temporary file first, then swapped in. If the second fails, the first is put back.
22. **Changed on disk meanwhile** (Claude, VS Code, a merge): changing starts from a fingerprint of the file, sent back with Save.

| On disk | What happens |
|---|---|
| the same | saved |
| changed, but not the tasks you changed | your changes are put on the new file and the save screen shows again: "tasks.json changed meanwhile. Look again." Save once more |
| a task you changed was changed, renamed or deleted | not saved. Names the task, shows both versions: Keep mine, Take theirs |

Unsaved changes are kept per ticket on this Mac, with the fingerprint. They survive a reload, closing the screen and lending the branch. Nothing is
committed: the file shows up in Git as uncommitted.

### Asking before a run

23. Looked at: the commands and names of the steps **that will run**, not the task's own name alone. Words are split at spaces, `_`, `-`, `/`, `.`, `:`
    and before capitals, so `upload_build.dart` has the word "upload".

| Asks when | Recognised by | Says |
|---|---|---|
| **Another task runs in this folder** | a live task run with the same real path | "Only one task at a time in a folder" · Stop it and run |
| **It stops hot reload** | a step runs `flutter clean`, and a debug app that's starting or running was started from this same folder | "Stops hot reload on Pixel 8. Run anyway?" |
| **It's public** | a word: upload, publish, deploy, distribute, submit, push; or a tool: glab, gh, fastlane, firebase, postman | "Puts a build where others get it. Run anyway?" and the step's name |
| **It's production** | the word prod or production | "Builds production from #355's branch. Run anyway?" |

24. In the two repos: `Build: Mobile | Staging`, `Build: iOS | Staging` and `Upload: iOS | Staging` are public (they put an .ipa in GitLab's package
    registry). `Postman: Import` is public: it replaces collections in a Postman workspace. Prod **and Profile** builds are production: both use `--flavor prod`.
25. Several reasons make one question. The title is the first of: public, production, hot reload, other task. The rest are lines under it.
26. The other task is stopped only once the answer is yes and the new run is ready to start.
27. The server decides and the server refuses: a run without the matching "yes" is answered with the reasons. The page only draws them. A yes holds for that
    one press and for those reasons; if a new reason turned up, it asks again.
28. **Claude can't say yes.** Where you'd be asked, its request is refused with the reason, and it can ask you to press Run. Words can miss a task
    that publishes: that's a known limit.

### Running, again from a step, stopping

29. **Run again from step 4** starts a new run that skips steps 1 to 3 and shows them as kept: ticked, with their old line and output. Their time isn't
    counted. It uses today's commands from step 4 on.
30. It's offered on a failed run of more than one step, unless one of these is true. Then there's only "Run all again", and why on hover.
    - The branch is in another folder than the run was.
    - The task's steps are others now, or the command of a kept step changed.
    - A `flutter clean` ran in that folder since, outside this run.
31. **Stopping** ends the command and everything it started: asked politely, by force after 8 seconds. The run says Stopped once it has really ended. The
    step is "Stopped", later ones "Didn't run". What was already uploaded stays uploaded.
32. A step that ends with anything but 0 fails the run. Later steps don't run.
33. **The folder.** A run belongs to the real path its ticket's branch was in when it started, and keeps that, its branch and its commit. It's asked
    again at each start, never taken from the page.

| The branch is | Runs in |
|---|---|
| in its worktree | the worktree |
| lent to the clone | the clone. Not the detached worktree left behind |
| in neither | nowhere: "Open its worktree" |
| there, but its worktree is still being set up | nowhere yet: "Its worktree is being set up" |

34. One task at a time per folder, whoever started it. Different folders run side by side. Lending the branch, switching, merging, pulling and
    removing the worktree are refused while a task runs there, and name it.
35. **Files git ignores.** A worktree has only committed files, plus what Settings copies into new ones.
    - `tasks.json` missing and ignored by git: the clone's is used, and the line reads "Runs in #355's worktree, with your clone's tasks". Changing
      it changes the clone's file, for every ticket, and the save screen says that instead of naming the MR.
    - `tasks.json` missing and not ignored: the branch has none. "optimi-app has no tasks yet", New task. The clone's isn't used.
    - A file in `--dart-define-from-file=` that's missing here and present in the clone is read from the clone, as Run does. The step's output says so.
    - **Env files and the signing key are copied into worktrees** (the user's choice, 2026-12-10). `worktreeSetup` copies them into new ones:
      for optimi-app `config/env/env.*`, `android/key.properties` and the keystore it names, `android/google_play_keystore.jks`.
      All three are ignored by git, and the copy only takes ignored files, so they can't end up in a commit. The user enters them in Settings; Workbench never guesses a key file.
    - A worktree made before that gets what's missing from the same list just before a run. Files already there are never replaced.
    - An Android release is still refused when the clone has `android/key.properties` and the folder doesn't: Gradle would sign it with the debug key without a word.
      "The signing key isn't in this worktree", with the setting.

### Times, words and results

36. **Times:** the middle value of the last five passed runs of the same command in this project, from any ticket. A flow adds its steps, and shows no time
    if one is unknown. Past its time: "longer than usual" instead of a number.
37. **One plain line per passed step.** The first rule that matches the command and finds its text in the output:

| Command has | Looks for | Says |
|---|---|---|
| `flutter clean` | | Deleted the old build |
| `pub get` | `22 packages have newer versions` | Got the packages. 22 have newer versions |
| `build_runner build` | `wrote 412 outputs`, `with 412 outputs` | Wrote 412 generated files |
| `flutter build` | `✓ Built <path> (48.2MB)` | Built the app, 48.2 MB |
| `dotnet build` | `succeeded with 3 warning(s)` | Built, 3 warnings |
| `dotnet test` | `total:`, `skipped:` | 412 tests passed, 3 skipped |
| anything | a line starting with "Saved <path>" | Saved it in <folder, from your home folder> |

38. **Otherwise** the last line with words in it: not a path or link alone, not a progress line, colours removed, at most 120 characters. No such
    line: "Finished".
39. **A failed step** has a plain line and the first error found. The error is in the tool's own words, never rewritten.

| Found | Plain line |
|---|---|
| `<file>.dart:142:40: Error: <text>` | The Dart code doesn't compile |
| `<file>(12,5): error CS0103: <text>` | The C# code doesn't compile |
| `dotnet test` with `failed: 2` | 2 tests failed; the first one's name and message |
| `version solving failed` | The packages don't fit together |
| Gradle's `* What went wrong:` | The Android build failed; the lines under it |
| Xcode's `error: <text>` | The iOS build failed |
| exit 127 | flutter wasn't found by your login shell |

40. A compiler's error wins over Gradle's or Xcode's, which only say that the compiler failed. More errors: "and 3 more" under the first.
41. **Otherwise** "Failed (exit 1)" and the last line with "error" or "failed" in it, else the last line. No code is shown without a file inside the folder.
42. **What 💪 sends:** task, step, folder, command, error with file and line, and the last 60 lines of output, at most 6,000 characters. It asks
    Claude to find the cause and fix it. It goes to the ticket's chat in that folder, as today's log questions do. Nothing is sent by itself.
43. **Remembered:** per run its id, ticket, folder, branch, commit, task, who started it, start and end; per step its name, command, state, time, exit code,
    plain line, error and code. One output file per step. The last 10 runs per ticket; a live one is never dropped. Times (rule 36) are kept apart
    and outlive the runs.
44. Recent and the log's tabs show the **ticket's** runs, from any folder. A run Claude started counts for the ticket whose branch was in that folder.
45. An output over 5 MB keeps its first 1 MB and its end, with a line saying so. The error is looked for while it runs, so it's never in the cut part.

## When it goes wrong

| What | Says | Kept |
|---|---|---|
| `tasks.json` can't be read | the file, line and what's wrong; Open in VS Code | recent runs and their logs. Nothing runs, nothing can be changed |
| The folder vanished since the page loaded | "#355's branch isn't checked out on this Mac" | runs |
| The command can't start | a failed step, with why | the run |
| Workbench stops or restarts | running tasks are stopped; afterwards "Stopped: Workbench closed" | output so far |
| Workbench crashed | the same, on the next start. A process still alive is ended first, if it's surely the same one | output so far |
| The connection drops while one runs | the page's usual banner; the run goes on | everything |
| The output file is gone | "This output is no longer kept" | results and plain lines |
| Saving: no permission, or rule 20 fails | why; Open in VS Code | your changes, on the page |
| `launch.json` can't be read during a rename | not saved: "launch.json can't be read, so its task names can't follow" | your changes |
| 💪 can't reach a chat (branch checked out nowhere) | why, under the button | the panel stays open |

## Already there / new

Today in `modules/app-run/`:

| There | Where | Still to do |
|---|---|---|
| Reading, `osx`, hidden tasks, flattening, circles, missing steps, filling in variables | `wb_tasks.py`: `read`, `listing`, `depends_on`, `plan`, `step`, `expand` | top `options` (1), why a task is locked (10): `depends_on` drops entries that aren't names, `read` keeps the last of two with one name, `listing` only says 0 steps |
| The clone's file when the folder has none | `wb_tasks.tasks_file` | only when git ignores it (35). Its test changes |
| JSON with comments | `wb_launch.read_jsonc` | it loses positions. Saving needs a reader that keeps them |
| Env file from the clone | `wb_launch.clone_path`, used by `run_args` for the app only | the same for tasks |
| Which folders are allowed | `Runner.place` | the ticket's folder from `Tickets.locate` (`place`, `folder`), setup from `worktree.setup` |
| Running in the login shell, stopping the whole group after 8 s | `Runner.run_task`, `_task`, `_command`, `stop`, `stop_process` | to `wb_runs.py`. One per folder: today only the same task twice is refused |
| Runs and logs | `_new_run`, `_set`, `_fail`, `_forget`, `log` | facts are only in memory and lost on restart; 12 runs for everything; one log per run, not per step |
| Asking Claude about a log | `Runner.ask`, `ask_text`, `ticket_by_folder`; `Tickets.ticket_chat` | `ask_text` says "don't change any code yet": 💪 needs its own words |
| Claude running tasks | `wb_run_agent.py`: `Agent.task`, `status`, `log`, `TOLD` | rule 28, and which step failed |
| Opening files | `WB.vscodeUrl`, `wb_setup.reveal_file`, `wb_setup.open_in_vscode` | |
| Colours in output | `ar-parse.js` | shared with Run |
| Lending and removing | `wb_worktree_actions.py`: `lend`, `switch_to`, `remove`, through `App.require_quiet` | it knows chats and uncommitted files, not running tasks (34) |

New, by layer:

- `server/lib/wb_runs.py`, shared with Run: start a command in a folder, its output to a file, stop it, the saved facts, tidying up, marking runs
  cut off by a restart. It knows nothing of tasks or Flutter.
- `domain/`: steps and locks, groups, affected tasks, changes in words, questions, again from a step, times, plain lines and errors.
- `data/`: the files, `git check-ignore`, the reader that keeps positions and the edits on it, saved runs.
- top of `server/`: list, run, stop, output of a step, preview of a save, save, hand over; a service that says what runs in a folder.
- `web/`: three screens and the side panel. The preview comes from the server, so the page never writes JSON.

Tests that matter most: the real files of both repos, saved unchanged, give the same bytes; each change in rule 18 on a file with comments; a rename
through `launch.json`; each row of rule 22; every question with and without its reason.

## As built (phase 8)

- The part is `modules/tickets/parts/tasks` (`tickets-tasks`). It fills `ticket.panels` (T), `folder.busy` and `chat.told`. The old Tasks tab
  of the run part (`run-panels.js`) is gone.
- Saving edits only the characters that change: a position-keeping reader of JSON with comments, small text edits, then a check that the
  edited text reads back as the same changes made on plain values. Otherwise nothing is written. Comments, trailing commas and odd indentation
  stay. `tasks.json` and `launch.json` are written together, and the first is put back if the second fails.
- Claude uses `POST /api/tasks/agent` (`do`: list, run, status, log, stop). It is refused any task that would ask you, and any task while
  another runs in the folder. The run part's `do=task` and the old page's task button (`/api/app-run/task`) go through Tasks' service, so
  every task runs by these rules under one lock. The old page can't ask, so what Tasks would ask about is refused there with "Run it from
  the ticket's Tasks screen", and its runs show on the Tasks screen, not in the old drawer.
- Core's `require_quiet` asks `folder.busy` too (`act`: switch, lend, remove), so the older routes that move a branch or remove a folder
  wait for a running task as the Git screen does. A running task refuses `switch` besides the acts the Git screen asks about.
- Settings' copied files go into a worktree only where its own branch ignores them too, never into the clone. A chat could still post to `/api/tasks/run` with a
  yes, as it could to any route; only the told text and the agent routes keep it away.
- "Stop it and run" stops only a task Tasks started. A task started from elsewhere (the old run part) is refused with "stop it where it was
  started".
- The ⋯ menu's Delete is never greyed out (the menu has no disabled items). Deleting a task that's still needed says why in a toast.
- The wires between step cards are straight lines, not the mockup's curves across rows.
- Output colours are dropped. Lines that look like errors are red.
- New task on a branch without `tasks.json` creates the file.
- Buttons that appear or move ignore a press for the first 0.65 s.

## Mockup only

- Runs, times, output, error and code are made up and sped up. Plain lines are tied to task names; build them from commands and output.
- Saving writes the whole file anew. That fits these two files only because they have no comments.
- **Wrong in the mockup, right here:**
  - It only asks about hot reload and a second task. Public and production runs start at once, `Build: Mobile | Staging` too, which uploads.
  - It knows `flutter clean` by the name "Project: Flutter Clean", not by the command.
  - Two reasons make two questions, one after the other (rule 25).
  - A rename leaves `launch.json` alone.
  - A `shell` task with `args` shows only its command. Locks are only looked for in the command.
  - Empty commands and empty tasks can be saved. A new step taken out again stays in the file.
  - Changing steps adds `sequence` without saying so.
  - A failed run opens at the top; with many steps the error is out of sight.
  - "ArtifactServiceClient has no method called artifactUrlFor" is reworded. The real line is the compiler's: "The method 'artifactUrlFor' isn't defined for…".
  - Search shows at most 12 tasks without saying so.
  - Kept steps count in the time of a run started from step 4.
  - "Make the branch" opens Git. Starting is its own screen now.
- **Not drawn, only written here:** the public and production questions, a file changed on disk, `launch.json` on the save screen, the clone's tasks, a
  worktree being set up, an unreadable file, kept steps as their own look.
- `collect_build.dart` already opens Finder itself. "Show in Finder" is for later.

### Open questions

Until answered, build what's in the last column.

| | Question | Until then |
|---|---|---|
| 2 | Should Profile builds ask like Prod? They use production's settings, but are for measuring | they ask |
| 3 | Collected builds go to one folder for all tickets (`~/Documents/optimi_app_builds/Staging/Android`), emptied first. A ticket's build replaces another's, or the one from develop. Is that fine? | it's fine; only Prod and Profile ask |
| 4 | May Claude ever run a task that's public or production, after asking you in the chat? | never; you press Run |
