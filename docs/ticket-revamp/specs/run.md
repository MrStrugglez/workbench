# Spec: Run

Run the ticket's app from its `.vscode/launch.json`: Flutter on a device, .NET on this Mac. Watch it start, reload it, take screenshots, read its
log. Part `tickets/parts/run` (module `tickets-run`). Phase 7. It needs `devices` (`devices.md`), which draws the device list on this screen.

Words used here: a **run** is one start of the app, from the press until it ends. **Live** means starting or running. The **folder** is where the
ticket's branch is checked out.

## Looks like

Run, `panel-run.html`. In the page: [picture](../screens/run.jpg). The device states are in `devices.md`.

| State | Mockup | Picture |
|---|---|---|
| Running | `#running` | [running](../screens/run-running.jpg) |
| Not running, one press from it | `#idle` | [idle](../screens/run-idle.jpg) |
| Running, another device chosen | `#picked` | [picked](../screens/run-picked.jpg) |
| Another ticket's app is on the chosen device | `#replace` | [replace](../screens/run-replace.jpg) |
| Choosing a configuration | `#config` | [config](../screens/run-config.jpg) |
| Starting, the emulator boots first | `#booting` | [booting](../screens/run-booting.jpg) |
| Starting, building | `#building` | [building](../screens/run-building.jpg) |
| Didn't start | `#failed` | [failed](../screens/run-failed.jpg) |
| .NET: not running | `#api` | [api](../screens/run-api.jpg) |
| .NET: another ticket has the address | `#api-replace` | [api-replace](../screens/run-api-replace.jpg) |
| .NET: starting | `#api-building` | [api-building](../screens/run-api-building.jpg) |
| .NET: running | `#api-running` | [api-running](../screens/run-api-running.jpg) |

The log, `panel-run-log.html`, a side panel over the chat. In the page: [picture](../screens/run-log.jpg).

| State | Mockup | Picture |
|---|---|---|
| Running | `#running` | [running](../screens/run-log-running.jpg) |
| Starting | `#starting` | [starting](../screens/run-log-starting.jpg) |
| Failed | `#failed` | [failed](../screens/run-log-failed.jpg) |
| .NET | `#api` | [api](../screens/run-log-api.jpg) |

Layout: the run on top, full width. Under it the devices, and the screenshots at their right (288px; 222px when the screen is under 900px wide).
A .NET ticket has only the top part, and the screen is as tall as that.

## Shows

| Fact | Where it comes from |
|---|---|
| "#355 is running on Pixel 8", "Local Debug", "14 min" | the live run. The time counts from when it was ready |
| "Local Debug, started by Claude, 14 min" | the run's `by` |
| "Reloaded 3 of 912 libraries in 402 ms, 2 min ago" | flutter's last word on a reload or restart (rule 27) |
| Configurations, with flavor and env file at the right | `launch.json` in the folder: `--flavor` and `--dart-define-from-file` (its file name) |
| "Reads env.local from your clone." | only when the file is missing in the folder and read from the clone (rule 8) |
| Step, chips, "1 of 4", the time since the press | the live run (rules 17 to 20) |
| "An emulator takes a minute or two to boot." | fixed words for a slow step: see rule 20 |
| Why it didn't start | the run's log (rule 22) |
| The .NET address, and what "Open" opens | the log and `serverReadyAction` (rules 31 to 33) |
| Which ticket's app is on a device or address | Workbench's live runs |
| Screenshots, with device and time | Workbench's own data (rules 36 to 41) |
| Log: configuration, device, when it started, how long it took | the run |

**The tab in the top bar**

| Run | First line | Second line | Buttons on the tab |
|---|---|---|---|
| none, or stopped | Not running | "choose a device"; .NET: the configuration | none |
| starting | Starting | on Pixel 8; .NET: the configuration | Log |
| running, debug Flutter | ▶ Pixel 8 | Local Debug | Reload, Log, Copy a screenshot |
| running, profile or release | ▶ Pixel 8 | Staging Profile | Log, Copy a screenshot |
| running, .NET | ▶ This Mac | localhost:5000 | Log |
| failed | Didn't start (red) | on Pixel 8 | Log |

Copy a screenshot is missing where the device can't give one (`devices.md`, rule 24). The tab is off before the ticket is started ("Start the ticket
first") and once merged ("This ticket is merged"). **With a live run it's never off**, so it can always be stopped.

## Does

### The run

| Control | What it does | Off, or asks | After |
|---|---|---|---|
| Opening the screen (`D`) | shows the live run, else the form with the last choice (rules 10, 11) | | focus on the screen; `↩` presses Run |
| Configuration | a menu of the configurations, the chosen one ticked. One only: plain text | | focus back on it |
| Configuration while running | the same menu. Another one opens the form under the run: "Run again" | | the app keeps running until you press |
| Run | starts (rules 12 to 16) | off: see the table below. Never opens a dialog | focus goes to Stop |
| Cancel (another device or configuration chosen while running) | back to what runs | | |
| Hot reload, `R` | rule 24 | only debug Flutter that's running | the line under it says how it went |
| Hot restart, `⇧R` | rule 24 | the same | the same |
| Screenshot, `S` | takes one, copies it, adds it at the right | missing where the device can't give one | "Screenshot copied. Paste it anywhere." |
| Log, `L` | opens the log of this ticket's latest run | off when no run is kept | focus in the log |
| Stop | stops at once, without asking (rule 28) | | focus goes to Run |
| 💪 on a failed start | sends the failure to the ticket's chat (rule 23) | | "Claude has it. See the chat" in its place until the next run |
| .NET: Copy | copies the address | | "Address copied." |
| .NET: Open API reference | opens the address in the browser (rule 33) | | |
| .NET: Build and restart | stops it, then starts it again with the same configuration | | |

**The Run button and the line under it.** The first that's true, from the top.

| When | Button | Line |
|---|---|---|
| No device at all | Run, off | There is no device to run on yet. |
| The phone hasn't allowed this Mac | Run, off | Unlock the phone and tap Allow. Run comes on by itself. (iPhone: tap Trust.) |
| A phone that isn't connected | Run, off | Pixel 8 isn't connected. Plug it in, or choose another. (While looking: Looking for Pixel 8.) |
| The device is being started, shut down or wiped | Run, off | Pixel 9 Pro XL: wiping. Run comes on when that's done. |
| Profile or release on an iOS simulator | Run, off | Simulators only run debug. |
| Another ticket's app is live there | Replace #353 and run | amber: #353's app (Dev Debug) is running there. It stops first. With the same app id: "Both tickets install the same app, so yours takes its place." |
| This ticket runs there | Run again | Stops the app, builds it again and starts it. (Another configuration: "…again with Dev Debug…") |
| This ticket runs elsewhere | Run here instead | #355 stops on Pixel 8 first. (Off: "iPhone 18 Pro is off, so it starts too.") |
| The last start failed | Run again | |
| The emulator or simulator is off | Run | It's off, so it starts first. An emulator takes a minute or two to boot. |
| Otherwise | Run | Reads env.local from your clone. (Nothing when that isn't so.) |

### Screenshots

| Control | What it does |
|---|---|
| A small picture | shows it large and picks only that one |
| Its tick, or `⌘` or `⇧` and a press | picks several. The last one can't be unticked |
| Copy, Copy 3 | puts the picked ones on the clipboard (rule 38) |
| Save, Save 3 | saves the picked ones in Downloads (rule 40) |
| Bin | deletes the picked ones, with Undo in the message |
| Dragging the large one | drags the PNG file |

### The log

| Control | What it does |
|---|---|
| Filter | shows entries with these words, any case. "12 of 340" beside it |
| Android lines, with a count | shows Android's own debug and info lines. Off at first. Only for an app on Android |
| "4 errors" | goes to the next error, round to the first again. With `⇧`: the one before. Missing without errors |
| Clear, `⌘K` | shows only what comes after now. "Cleared at 14:22:05 · Show earlier lines" brings the rest back. The file keeps everything |
| Copy | what the log shows · the whole log · the errors |
| View | a line between entries, some space, or tight · wrap long lines |
| 🔍 on an error | asks Claude in the ticket's chat why it happens. Changes nothing. Closes the panel, so the chat shows |
| Copy on an entry | shows on hover and focus |
| A URL, GUID or file location | a press copies it. `⌘` and a press opens a URL |
| Right-click on an entry | copy the entry, the line, or what it holds; open the URL |
| Scrolling up | stops following the end. "Jump to the end" follows again |
| Hot reload, Hot restart, Stop | as on the screen, same keys. Stop leaves the log open |
| `L`, `Esc`, Close | closes it. Focus returns to what opened it |

Android lines, wrapping and spacing are remembered on this Mac, for all tickets.

## Rules

### Where, and which configurations

1. **The folder** is asked again at each start, never taken from the page. It's the worktree, or the clone when the branch is lent to it. In neither:
   "Open its worktree". Still being set up: "Its worktree is being set up". The same table as Tasks, rule 33.
2. `launch.json` is read from the folder, as VS Code reads it: comments, trailing commas, `osx` laid over each configuration.
3. **Shown, in the file's order:**

| `type` | `request` | |
|---|---|---|
| `dart` | `launch`, or left out | Flutter. Needs at least one of `android/`, `ios/`, `macos/`, `web/` in the folder |
| `coreclr` | `launch` | .NET |

4. **Not shown:** `attach`; every other type; `compounds`; no name; `presentation.hidden`; a `dart` one with `templateFor`.
5. A file with both kinds shows both. Choosing a .NET one hides the devices.
6. Nothing to show:

| When | Says |
|---|---|
| No `launch.json` | miebooks-android has no .vscode/launch.json, so there's nothing to run here. |
| Only others | launch.json has no Flutter or .NET configuration. |
| Can't be read | the file and what's wrong with it; Open in VS Code |

7. **Fields used.** Others are ignored.

| Flutter | .NET |
|---|---|
| `program` (else `lib/main.dart`), `cwd`, `args`, `toolArgs`, `flutterMode`, `env`, `preLaunchTask` | `program`, `cwd`, `args`, `env`, `preLaunchTask`, `serverReadyAction`, `launchSettingsProfile`, `launchSettingsFilePath` |

   The mode is debug, profile or release. A mode flag in `args` or `toolArgs` wins over `flutterMode`. Variables are the ones Tasks fills in (rule 5 there). Another
   `${…}`: the configuration is listed but off, with "VS Code fills in ${input:flavor} when it starts".
8. An env file in `--dart-define-from-file=` that's missing in the folder is read from the clone. Missing in both: the start fails with flutter's own words.
9. Nothing is debugged: breakpoints need VS Code.

### What's chosen when the screen opens

10. Configuration: the one this ticket ran last, else the project's last, else the first. One that's gone from the file is skipped.
11. Device, the first that exists and the app builds for:
    1. the one this ticket runs on, or ran on last
    2. the project's last, if no other ticket's app is on it
    3. a usual device that's on and free; then one that's off
    4. any phone, emulator or simulator that's on and free
    5. This Mac, then the first in the list

### One app per device

12. At most **one live run per device**, and **one per ticket**. Different tickets on different devices run side by side.
13. For .NET the place isn't a device but the **port**. At most one live run per port. A Flutter app on This Mac and an API don't get in each other's way.
14. **Replacing is asked by the button, not by a dialog:** it says "Replace #353 and run". The request carries the ids of the runs the page said it would stop.
15. **The server decides.** In this order:
    1. Check everything that can be checked: folder, configuration, device, `preLaunchTask`. A refusal here stops nothing.
    2. Find the live runs in the way: on this device or port, and this ticket's own. If one isn't in the request, refuse with its ticket, device and
       configuration. Nothing is stopped, the page draws the new button, and the user presses again.
    3. Take the place and make the new run, in one step under the lock, so two presses can't both win.
    4. Stop the runs in the way and wait until they've ended. Only then start.
16. The replaced run ends as Stopped, with "Replaced by #355". Its log and screenshots stay. It isn't started again if the new one fails.

### The steps of a start

17. One chip per step this run will have. A step flutter skips counts as done once a later one starts.

| Step | When it's there | It begins at |
|---|---|---|
| the `preLaunchTask`'s name | there is one | the task starts |
| Starting the emulator, Starting the simulator | it's off | the press, or the task's end |
| Building the app | always | `flutter run` starts |
| Installing | Android and a real iPhone | a line starting with `Installing ` |
| Starting the app | always | `Syncing files to device` |
| *running* | | `Flutter run key commands` |

18. .NET has two: "Building the API" (its `preLaunchTask`; a name other than a `dotnet build` shows as itself) and "Starting the API". Without a
    `preLaunchTask` only the second, and no chips.
19. Reaching a phone that's plugged in has no chip. It takes a moment, and fails the start if the phone is gone.
20. Slow words show after 20 seconds in a step: emulator, "An emulator takes a minute or two to boot."; simulator, "A simulator takes about a minute to
    boot."; building, "A first build in a fresh worktree can take several minutes."
21. **`preLaunchTask`** is run by name from the folder's `tasks.json`, with everything it depends on first, one after the other, in this run's log. It's one
    chip, whatever it runs. If it fails, the app doesn't start. Missing, locked (Tasks, rule 10) or not a name: the start is refused, with why, before anything stops.
    There's no choosing another task to run first. `postDebugTask` isn't run.
    One that Tasks would ask about as public or production (rule 23 there) is refused, for you and for Claude: "Run it from Tasks". Neither repo has one.

### When a start fails

22. The title says where: "Didn't start on Pixel 8: the build failed". Under it at most three lines of the tool's own words, found as in Tasks, rules 39 to 41. A
    compiler's error wins over Gradle's or Xcode's. The log doesn't open by itself.
23. **💪 sends** configuration, device, folder, step, the error, and the log's last 60 lines, at most 6,000 characters. It asks Claude to find the cause, fix it and run
    again through Workbench. **🔍 sends** that one entry and what was running, and says to change no code. Both go to the ticket's chat.

### Reload, restart, stop

24. Hot reload is SIGUSR1 and hot restart SIGUSR2, sent to the pid flutter wrote in **this run's own** pid file. Only debug runs write one.
25. `R` and `⇧R` work everywhere on the ticket's page, for this ticket's app, except while typing. Never with `⌘`, `⌃` or `⌥`. `S` takes a screenshot only on the Run screen:
    on the diff it's side by side.
26. Nothing reloads by itself, also not when Claude or you save a file. A press while one is busy does nothing.
27. The line under the buttons:

| Flutter says | Shown |
|---|---|
| nothing yet | Reloading, Restarting |
| `Reloaded …`, `Restarted application in …` | the same words, and when |
| `Hot reload rejected …` | amber, the same words. Hot restart takes it in |
| `Try again after fixing the above error(s).` | red: The code doesn't compile. The log says where. |
| nothing for 30 seconds | No answer from flutter. The log may say why. |

28. **Stop** ends the process and everything it started: SIGTERM, then by force after 8 seconds. On SIGTERM flutter closes the app on the device. The emulator stays on. The run
    says Stopped once it has really ended.
29. **An app that ends by itself** (closed on the phone, cable out): flutter says `Lost connection to device.` and ends with 0. That's Stopped, not failed. The
    form shows, with "Stopped by itself 2 min ago: lost connection to the device". A process that ends with another code after it ran: "Stopped by itself (exit 134)", red.

### .NET

30. `dotnet <program> <args>` in `cwd`, when `program` ends in `.dll`; else `program` itself. Environment, later wins: your login shell, the launch
    profile's `environmentVariables`, its `applicationUrl` as `ASPNETCORE_URLS`, the configuration's `env`. The profile is the one named in `launchSettingsProfile`, else
    the first with `"commandName": "Project"` in `<cwd>/Properties/launchSettings.json`. `"launchSettingsProfile": null` or empty: none. VS Code does the same.
31. **Running** means it listens: the first line that matches `serverReadyAction.pattern`, else `Now listening on:\s+(https?://\S+)`. The first group is the address. `0.0.0.0`,
    `[::]`, `*` and `+` are shown as `localhost`. More addresses: the first; the others are in the log.
32. A process still alive after 60 seconds without such a line counts as running, without an address: no address row, no Open.
33. **Open** goes to `uriFormat` with the address in place of `%s`, else the address. For optimi-app-api that's `http://localhost:5000/scalar`. It's called "Open API reference" when
    the path has `scalar` or `swagger` in it, else "Open". VS Code opens the browser by itself here; Workbench never does.
34. **The port before it runs** comes from `--urls` in `args`, else `ASPNETCORE_URLS` after rule 30, else 5000. It's only for rule 13. Once it runs, the real one counts.
    Workbench never picks another port: the app's env files point at this one.
35. **Something else has the port** (VS Code, AirPlay Receiver, which also uses 5000): the start fails with `address already in use`. Workbench looks up who listens and says
    "Port 5000 is used by ControlCenter". It never stops a process it didn't start.

### Screenshots

36. `devices` takes the picture, as a PNG in the device's full size. Run keeps it for the ticket whose app is on that device, also when the press was in the top bar's
    Devices panel. No app on it: only copied, not kept.
37. The **last ten per ticket**. The eleventh deletes the oldest. In the part's data folder, which stays `data/modules/app-run/` (`architecture.md`): `shots/<projectId>-<iid>/` with `<time>.png`, and `index.json` with device and time.
38. **The server puts them on the Mac's clipboard**, not the page: a browser takes one picture only, and only right after a press. One: as a picture. Several: as files,
    in the order they were taken. Most chat apps take both.
39. Taking one always copies it. If copying fails it's still kept: "Taken, but not copied. Press Copy."
40. Saved as `355 Pixel 8 2026-12-10 14.12.05.png` in Downloads. A name that's taken gets " 2". Nothing is overwritten.
41. They're never sent to Claude or GitLab by themselves, and never put in the repo.

### Runs Claude starts

42. Ticket chats are told to run the app only through Workbench, with `curl`: status, run, reload, restart, stop, log. So every run shows here.
43. It's the same run as yours, with the same steps, log and buttons, and "started by Claude". Nothing opens by itself; the tab changes. It belongs to the ticket whose branch is
    in that folder.
44. **What Claude may stop:** this ticket's own run, also one you started; it's told to say so first. Never another ticket's. It's then told who has the device or port, and which
    devices are free. It can't send the "replaces" of rule 14.
45. Without a device named, Claude gets rule 11, but only devices that are free. Its runs don't change your usual devices or your last choice.
46. `run` answers once it runs or failed, at most after 100 seconds, then says how far it is. A failure comes with the log's last 40 lines.

### Keeping, and a restart

47. A run keeps: id, ticket, folder, configuration, mode, device or address, who started it, start, ready, end, state, step, error, pid. Saved to disk at each change of state. The last 10
    per ticket, with their logs; a live one is never dropped.
48. **Workbench stops or restarts:** live runs are stopped first. Afterwards the ticket shows the form, with "Stopped: Workbench closed". They aren't started again.
49. **Workbench crashed:** on the next start every run saved as live is checked. If its process is alive and surely the same one (pid and start time), it's ended. Then as rule 48.
50. Lending the branch, switching branch there and removing the worktree are refused while an app runs from that folder, and name it. Commits, pulls and merges aren't.

### Reading the log

51. Colours are kept, made light enough to read (4.5:1). A line rewritten with a carriage return shows only its last text. Android's `I/tag (pid): ` and iOS's `flutter: ` are taken off.
52. Lines that belong together are one **entry**. Filter, Copy, the error count and 🔍 work on entries.

| Entry | Made of |
|---|---|
| Box | a logger's frame `┌ │ ├ └`, without the frame: `[kind]`, message, time at the right, the lines under it |
| Crash | Flutter's `══╡ EXCEPTION CAUGHT BY … ╞══` to its closing line |
| Group | lines in a row from one Android tag and level |
| Packages | pub's list of newer versions, folded to one line |
| .NET entry | `info: Category[14]` and the lines under it that start with six spaces |
| Line | anything else |

53. **An error is:** Android level E from any tag; a crash; a box that's red, or whose kind has error, exception, fail, fatal or crash in it; `fail:` and `crit:` from .NET; a
    tool's line with error, fatal, FAILURE, Exception or failed in it, unless it says "0 errors".
54. **Android lines** are the ones not from the app (tag `flutter`) and of level D, V or I. Warnings and errors always show.
55. Stack traces show three frames, with "12 more frames". Frames of Flutter, Dart and Android itself are dimmed.
56. The page gets the last 200 KB, every 1.5 seconds while the run is live. "The whole log" is the whole file. A file over 20 MB keeps its first 1 MB and its end, with a line saying so.
57. The panel shows one run, the one it was opened for. When this ticket starts a new run it changes to that, unless you've scrolled up in a failed one.

## When it goes wrong

| What | Says | Kept |
|---|---|---|
| Someone took the device between looking and pressing | the button changes to "Replace #353 and run" | nothing was stopped |
| flutter or dotnet isn't found (exit 127) | flutter wasn't found by your login shell. Add it to your PATH. | the choice |
| The emulator doesn't boot in 4 minutes, the simulator in 3 | Pixel 9 Pro XL didn't finish booting in 4 minutes. | it's left as it is, to look at |
| The phone is gone when the start reaches it | Pixel 8 isn't connected any more. | the choice |
| The old run doesn't stop, even by force | #353's app couldn't be stopped. | the new run isn't started |
| The folder went away while running | the app runs on; the next start says where the branch is | the run |
| A reload can't reach flutter | Couldn't reach flutter, and why | the app |
| A screenshot fails | Couldn't take a screenshot of Pixel 8, and why | the earlier ones |
| The log's file is gone | This log is no longer kept. | the run's facts |
| The connection to Workbench drops | the page's usual banner | the app runs on |
| 💪 or 🔍 can't reach a chat | why, under the button | the panel stays open |

## Already there / new

Today in `modules/app-run/`:

| There | Where | Still to do |
|---|---|---|
| Reading `launch.json`, modes, the clone's env file | `wb_launch.py`: `read_jsonc`, `configs`, `mode`, `run_args`, `clone_path` | `coreclr`, `osx`, `env`, rule 4, variables other than `${workspaceFolder}` |
| Starting, following flutter's lines | `Runner.start`, `_run`, `_command`, `_follow`, `STEPS` | per device (below), steps by rule 17 |
| Notes on a reload | `_follow`, `NOTES` | `Try again after fixing` isn't in it, so "Reloading…" stays for ever on code that doesn't compile |
| Reload and restart by signal | `Runner.send` | it uses one `flutter.pid` for all |
| Stopping the whole group | `Runner.stop`, `stop_process` | waiting for the end. The comment "the app stays open on the device" is wrong: flutter closes it on SIGTERM |
| `preLaunchTask` | `Runner.start` (`before`), `wb_tasks.plan` | drop `before`, and the page's `BeforeChip` |
| Log tail and Clear | `Runner.log`, `clear` | `all=1` also cuts at 200 KB, so "the whole log" isn't |
| Asking about an entry | `Runner.ask`, `ask_text`, `ticket_by_folder` | 💪's own words |
| Claude's way in | `wb_run_agent.py`: `Agent`, `TOLD` | rules 44 and 45. Today it stops any app, and takes the first device that's on |
| Stopping at shutdown | `stop` → `stop_all` | facts are only in memory: after a restart nothing is known, and old log files stay for ever |
| The log | `ar-parse.js` `parseLog`, `ar-log.js` `LogBlocks`, `ar-drawer.js` `Log` | .NET entries. Remove `RunTab` (tabs) and `Steps` |
| Opening the log when a start fails | `ar-tab.js` `useOpenOnFailure` | goes (rule 22) |
| Last choice per project | `app-run.js` `choiceFor`, `pick` | per ticket too (rules 10, 11) |
| Live phone frame, the bar above the title | `ar-screen.js`, `ar-band.js` | go |

**From one app to one per device.** `Runner` has a single `app_run`, and `start` calls `stop()` with no id. What changes:

| Today | Then |
|---|---|
| `self.app_run`, one id | the live runs, looked up by device, port or ticket |
| `start` stops the latest app, wherever it is | rule 15 |
| `send`, `stop`, `log`, `clear` without an id mean the latest app | an id is always needed |
| `flutter.pid` | `runs/<id>.pid` |
| `GET /state` answers `{ app, runs }` | `{ runs }`; the page finds its ticket's |
| `manage_device` looks at the one app | `devices` asks who uses the device (`devices.md`) |
| `KEEP_RUNS` 12 for everything | 10 per ticket |

**New, by layer.** `domain/`: which configurations, the choice, what's in the way, steps, states from lines, .NET's environment and address, what
Claude may do. `data/`: `launch.json`, `launchSettings.json`, who has a port, screenshots on disk, clipboard. top of `server/`: routes, Claude's route, the slots of `devices`, and a
service that says what runs in a folder (Tasks and worktrees ask it). `web/`: the card, screenshots, the log, the tab.

**Does the split in `architecture.md` work?** Yes, with three additions:

1. `server/lib/wb_runs.py` holds one command with its log, its facts on disk, stopping, tidying up and rule 49. Run and Tasks each make their own, with their own folder. Devices, ports and
   "one per" stay out of it.
2. **The `tasks.json` reader must go to `server/lib` too** (`read_jsonc`, `read`, `plan`, `step`, `expand`). Run needs it for `preLaunchTask`, and must work with Tasks turned off. The same for
   finding the error in a build's output (rule 22).
3. **Reading and drawing log lines** (`ar-parse.js`, `ar-log.js`) is used by both logs, so it goes to core's shared parts, beside the side panel.

Claude's route and words split as well: each part tells the chat about its own.

Tests that matter most: rule 15 with two starts at once; each row of the Run button's table; the steps from real logs of Android, simulator, iPhone and Mac; a reload that
doesn't compile; rule 49 with a pid that now belongs to another process; the configurations of both repos.

## Mockup only

- Times, steps, logs and pictures are made up. A start takes six seconds.
- **Wrong in the mockup, right here:**
  - Double-clicking a device starts at once, also where another ticket's app runs. It may not replace one (`devices.md`).
  - Hot reload shows for Profile and Release too. They have none.
  - "Reads env.local from your clone." always shows.
  - After Stop there's no way to the log. Log stays at the right of the line under the form while a run is kept.
  - Every start has "Installing". A simulator and the Mac have no such step.
  - miebooks-android runs with a "Debug" configuration. It has no `launch.json`; only rule 6 applies.
  - Stop in the log closes the log.
  - A .NET start that fails isn't drawn. It looks like `#failed`, without devices.
  - The log's second line says "14 min ago" for a run that's still going. It's "14 min".
- **Not drawn, only written here:** "started by Claude", stopped by itself, "Stopped: Workbench closed", nothing to run, a port in use, "12 of 340" beside Filter.
- **To check first:** that a several-file clipboard pastes as pictures in the chat app the user sends them with.

### Open questions

Until answered, build what's in the last column.

| | Question | Until then |
|---|---|---|
| 1 | One ticket on a phone and a simulator side by side, to compare? Both would build in one folder | one app per ticket (12) |
| 2 | Restarting Workbench stops your apps. Should Restart ask first when one runs, as it does while Claude works? Core's `shut_down` would need a slot for it | it doesn't ask (48) |
| 3 | May Claude ever replace another ticket's app, after asking you? | never; you press Run (44) |
| 4 | miebooks-android is native Android, without `launch.json`. Should Run support that? | no (6) |

## As built (phase 7)

- The Run button is worked out by the server for every device in the list (`GET /api/run/screen` answers `buttons: {device id: …}`), so the
  page only draws it and a choice never waits for an answer.
- A refusal (rule 15.2) names another ticket's run before this ticket's own.
- The log's file starts with the run's title and the `$` line of each command; a whole shell line (a `preLaunchTask`, the API) runs in `/bin/sh`
  under your login shell, because an interactive zsh ignores SIGTERM and Stop would wait 8 seconds for the force.
- While the first look for devices is out the line under Run says "Looking for devices." instead of "There is no device to run on yet."
- Claude's route stays `POST /api/app-run/agent` (chats already know it). The old page's `/api/app-run/*` routes are kept over the new runner
  for the old page; its start replaces what's in the way, and `before` is gone.
- The Tasks screen on the new page is still the old Run tab until phase 8.
- The log lines (`ar-parse.js`, `ar-log.js`) are now core's `web/log-read.js` and `web/log-view.js`; the old page keeps its own copies until it goes.
- Tested with stand-ins only: flutter, dotnet, adb, the emulator and xcrun (`tests/offline`). **Nothing was built, installed or run on a real
  device.** Whether several screenshots on the clipboard paste as pictures in a chat app wasn't checked: it would have replaced your clipboard.
