# Spec: Devices

The phones, emulators and simulators this Mac can use, and the Mac itself. Module `devices`, at the top level: it knows nothing of tickets. Phase 7.

It's seen in two places, made of the same rows:

- **The picker:** the device list on a ticket's Run screen (`run.md`). Pressing a row chooses it.
- **The panel:** behind the phone in Workbench's top bar, from any view. Nothing to choose; rows have buttons.

## Looks like

`panel-run.html`.

| State | Mockup | Picture |
|---|---|---|
| The picker, all platforms | `#idle` | [all](../screens/run-idle.jpg) |
| Android | `#android` | [android](../screens/devices-android.jpg) |
| iOS, one version at a time | `#ios` | [ios](../screens/devices-ios.jpg) |
| Finding one | `#search` | [search](../screens/devices-search.jpg) |
| An emulator's menu | `#menu` | [menu](../screens/devices-menu.jpg) |
| A phone's menu | `#phone` | [phone](../screens/devices-phone.jpg) |
| A new emulator or simulator | `#create` | [create](../screens/devices-create.jpg) |
| Asking before a wipe | `#wipe` | [wipe](../screens/devices-wipe.jpg) |
| Asking before deleting | `#delete` | [delete](../screens/devices-delete.jpg) |
| A phone that hasn't allowed this Mac | `#unauthorised` | [unauthorised](../screens/devices-unauthorised.jpg) |
| No devices | `#none` | [none](../screens/devices-none.jpg) |
| Still looking | `#looking` | [looking](../screens/devices-looking.jpg) |
| The panel in the top bar | `#topbar` | [topbar](../screens/devices-topbar.jpg) |

## Shows

| Fact | Where it comes from |
|---|---|
| Android phones: name, USB or Wi-Fi, "Android 16" | `adb devices -l`, then `getprop` (`ro.product.model`, `ro.build.version.release`) |
| Emulators: name, "Android 16", phone or tablet | `emulator -list-avds` and each one's `config.ini`. The API level as a version: 36 is Android 16, 35 is 15. Unknown: "API 37" |
| Simulators: name, "iOS 27.0" | `xcrun simctl list devices available -j` |
| iPhones and iPads: name, USB or Wi-Fi, version | `xcrun devicectl list devices` (real ones only) |
| This Mac, "macOS 27.0" | the Mac. Always there |
| A browser | `flutter devices`, only for an app with a `web/` folder |
| Which app is on it: ticket, configuration, how long | whoever fills the slot `devices.users` (rule 27) |
| Your usual devices | kept on this Mac (rules 7 to 10) |
| The number beside the phone in the top bar | devices with an app on them. None: no number |

**The word at the right of a row.** The first that's true.

| When | Word |
|---|---|
| Something is being done to it | Starting · Shutting down · Cold booting · Restarting · Wiping, with a spinner |
| This ticket's app is on it (picker) | This ticket, green. Starting: with a spinner |
| It hasn't allowed this Mac | Tap Allow on it · Tap Trust on it, amber |
| Another app is on it | Running #353 |
| It's on, or plugged in | Ready, green |
| Not known yet | Looking, with a spinner |
| An emulator or simulator that's off | Off |
| A phone that isn't there | Not connected |

The panel shows `#353 Dev Debug, 2 h` under the name instead.

## Does

### Both places

| Control | What it does |
|---|---|
| All, Android, iOS, Mac | filters. In the picker only platforms the app has a folder for, in the panel all. Empties the search |
| Find a device, `/` | rule 13. `Esc` empties it, then leaves it |
| ⟳ (picker) | looks again, the slow part too |
| New | the form for a new one, on iOS when that's the filter, else Android |
| ⋯ | the menu below. This Mac has none |

### The picker

| Control | What it does |
|---|---|
| A row | chooses it for Run. Starts nothing |
| Double-click on a row | chooses it and presses Run. **Not** when that would replace another ticket's app: then it only chooses |
| `↑` `↓` | move and choose, also from the search box |
| `↩` on a row | presses Run, with the words it has then |
| "4 more emulators", "57 more simulators" | the same as pressing Android or iOS |
| 27.0, 26.5, … | the simulators of that iOS version |
| Ask the phone again | `adb -s <serial> reconnect`. Only that phone, so other apps stay connected |

### The panel

| Control | What it does |
|---|---|
| The phone in the top bar | opens and closes it. `Esc` or a press beside it closes it too; focus returns to the phone |
| #353 | closes the panel and opens that ticket's Run screen |
| Camera | a screenshot, copied. Kept with the ticket whose app is on it |
| Stop app | stops it at once, without asking. The device stays on |
| Start | starts an emulator or simulator, without an app |

### The menu

| Item | For | What it does | Asks |
|---|---|---|---|
| Screenshot | on, and rule 24 | as above | no |
| Stop #353's app | an app is on it (picker) | stops it | no |
| Use over Wi-Fi, "then unplug it" | an Android phone on USB | rule 20 | no. Off while an app is on it: "Stop the app first" |
| Stop using Wi-Fi | an Android phone on Wi-Fi | disconnects it | the same |
| Start, "without the app" | emulator or simulator, off | boots it | no |
| Shut down | emulator or simulator, on | shuts it down | no, but says "stops #353's app" at the right |
| Cold boot | emulator | a full boot, not from its snapshot. If it's on, it shuts down first | the same |
| Restart | simulator, on | shuts down, boots | the same |
| Add to, Remove from usual devices | all but This Mac | rule 8 | no |
| Wipe data… | emulator or simulator | rule 18 | **always** |
| Delete… | emulator or simulator | rule 19 | **always** |

**The question** has the device's name in its title, what goes, and "#353's app is running on it and stops" when that's so. Focus is on Cancel. `Esc` cancels.

### A new one

| Control | What it does |
|---|---|
| Android, iOS | which kind. Keeps nothing of the other |
| Model | rule 21 |
| Version | only versions on this Mac that the model can run |
| Name | the model's name until you type your own |
| Create | makes it, adds it to the usual devices, and in the picker chooses it. It stays off |

## Rules

### What a device is

1. **The id says how to reach it.** Today's ids stay, so saved choices still work.

| Id | Device |
|---|---|
| `avd:<name>` | an Android emulator, by its AVD name, on or off |
| `serial:<serial>` | an Android phone, by its **own** serial (`ro.serialno`) |
| `sim:<udid>` | an iOS simulator |
| `flutter:<id>` | everything else: an iPhone's UDID, `macos`, `chrome` |

2. A phone has one id, however it's connected. Over Wi-Fi adb calls it `192.168.1.20:5555`; that's only how it's reached now. Seen both ways at once: one row, USB is used.
3. Each device has: id, name, kind (phone, emulator, iPhone, simulator, Mac, browser), platform, form (phone, tablet, desktop, browser), version, connection, and a
   state: `on`, `off`, `asks` (not allowed yet), `away` (known, not connected).
4. `asks`: adb says `unauthorized`; or an iPhone is connected and not paired. adb's `offline` counts as `away`.
5. An emulator is `on` once Android says it has booted (`sys.boot_completed`), a simulator once it's `Booted`. Before that it's Starting, whoever started it.
6. Windows and Linux aren't offered: this is a Mac.

### The usual devices

7. Kept on this Mac, the same for every project. With each: name, kind, platform, form and version, so they show at once, before anything is found.
8. A device joins when **you** run on it, when you create it, or through the menu. It leaves only through the menu or by being deleted. Claude's runs don't add any.
9. Their order is the order they joined. It never changes by itself.
10. A usual emulator or simulator that's no longer on this Mac is dropped, but only after a search that worked. A phone stays, as Not connected. This Mac is always one of them, if the app builds for it.

### The list

11. **All:** "Your usual devices"; "Also on or plugged in" (others that are on, ask, are busy, or are chosen); then a button per platform with how many more there are.
12. **One platform:** the same two groups of that platform, then the rest. Android: "Other emulators". iOS: "Other simulators", one version at a time, newest first, iPhones left and iPads right. A version without
    devices isn't offered.
13. **Finding:** every word must be in the name, kind, version or platform, in any order, any case. It looks on every platform. Usual ones first, then those that are on, then newest version first. At
    most 9 rows, then "12 more. Add a version, like "iphone 17 pro 26.5"."
14. **The panel:** "On" (on, asks or busy) and "Off" (usual ones; with Android chosen, all emulators). Then "61 others are off. Type a name to find one."
15. **Looking.** The usual devices show at once. While a list is on the page, Android and simulators are looked at every 3 seconds, iPhones and browsers every 15, as they're slow. Each kind arrives on its own; a
    slow one never holds up the others, or Run. Nothing is looked at while no list is open, except for the number in the top bar, which comes from the runs.

### Doing things to a device

16. One thing at a time per device. A second one is refused: "Pixel 9 Pro XL is starting."
17. **Before** shutting down, restarting, wiping or deleting, the app on the device is stopped (rule 28). If that fails, nothing is done.
18. **Wipe.** An emulator shuts down and starts again as new (`-wipe-data`: it can only wipe while starting). A simulator is shut down, erased, and stays off.
19. **Delete.** Shut down first. Then `avdmanager delete avd -n <name>` or `simctl delete <udid>`. It's gone from the usual devices and from saved choices too.
20. **Wi-Fi.** Over USB: read the phone's Wi-Fi address, `adb tcpip 5555`, `adb connect <address>:5555`. Only when that worked: "Pixel 8 is on Wi-Fi. You can unplug it." It lasts until the phone restarts or
    changes network; then it's Not connected, and needs the cable once.
21. **New.**

| | Android | iOS |
|---|---|---|
| Models | `avdmanager list device`: phones and tablets, newest first. No watches, TVs, cars or desktops | the version's `supportedDeviceTypes`, iPhones and iPads |
| Versions | system images in the SDK that fit this Mac (`arm64-v8a`). Two of one version: the one with Google Play and without 16 KB pages | `simctl list runtimes`, available ones |
| Made with | `avdmanager create avd`, answering no to a custom profile | `simctl create <name> <type> <runtime>` |
| Name | anything. The AVD name is it with `_` for what isn't a letter, digit, `.`, `_` or `-`; the typed name goes in `avd.ini.displayname` | anything |

22. An Android name that's taken is refused under the field. Simulators may share a name, as in Xcode.
23. Workbench never downloads a version. The form says "Android Studio downloads others" or "Xcode downloads others".

### Screenshots

24. A PNG in full size.

| Device | With |
|---|---|
| Android phone, emulator | `adb -s <serial> exec-out screencap -p` |
| Simulator | `xcrun simctl io <udid> screenshot <file>` |
| iPhone, This Mac, browser | none: no button |

25. An app that forbids screenshots gives a black picture, or an error. It's passed on as it is.

### Who uses it, without knowing tickets

26. The module never names Run or tickets. Run needs `devices`, not the other way round.
27. It offers three slots on the server:

| Slot | A fill gives |
|---|---|
| `devices.users` | `() → {device id: { label, about, since, starting, ticket }}`: what's on which device |
| `devices.release` | `(device id)`: stop what you have there, and come back once it has ended. Raises when it can't |
| `devices.shot` | `(device id, png)`: a screenshot was taken. Run keeps it with its ticket |

28. And a service: `list(platforms)`, `reach(id, log, cancelled)` (boots it if needed and answers what `flutter run -d` takes), `screenshot(id)`, `copy(files)` for the clipboard.
29. On the page: `WB.devices.Picker({ platforms, chosen, mine, onChoose, onRun })`. Run passes what's chosen and its own ticket's device; the rest is the module's. With this module off, Run is off too,
    also for .NET, as Run needs it.

## When it goes wrong

| What | Says | Kept |
|---|---|---|
| No Android SDK | "Android: no SDK found at ~/Library/Android/sdk" in the Android list | the other platforms |
| No Xcode, or its licence isn't accepted | the same in the iOS list, with `xcrun`'s words | the other platforms |
| One way of looking fails or takes over 30 seconds | "Couldn't look for iPhones", and why; Look again | what was found before, and everything else |
| `avdmanager` is missing or finds no Java | "Making emulators needs Android Studio's command-line tools", in the form | starting, stopping and wiping still work |
| Creating fails | the tool's words, in the form | what you typed |
| An emulator doesn't shut down in 20 seconds | Pixel 9 Pro XL didn't shut down in 20 seconds. | nothing else is done to it |
| It doesn't boot (4 minutes, simulator 3) | Pixel 9 Pro XL didn't finish booting in 4 minutes. | it's left as it is |
| Wi-Fi: the phone has none, or can't be reached | Couldn't reach Pixel 8 over Wi-Fi. Is it on the same network? | USB goes on working |
| Deleted elsewhere while the list was open | It's no longer on this Mac. | the list is drawn again |
| No devices | "No device to run on", with the app's platforms, how to plug a phone in, and New device | the choice of configuration |

An app that builds for macOS never sees "No devices": This Mac is always there.

## Already there / new

Today in `modules/app-run/`:

| There | Where | Still to do |
|---|---|---|
| Android phones and emulators | `wb_android.py`: `connected`, `avds`, `avd_facts`, `devices` | `connected` drops everything that isn't `device`, so a phone that asks is invisible. Version, Wi-Fi, one id per phone |
| Simulators | `wb_devices.simulators`, `runtime_version` | |
| iPhones, Mac, browser | `wb_devices.flutter_devices` | takes seconds and holds up the whole list. iPhones from `devicectl`, the Mac without asking |
| Platforms of an app | `wb_devices.platforms` | moves to Run: it's about a folder |
| Start, shut down, restart cold, wipe | `wb_devices.manage`, `manage_simulator`, `simctl`; `wb_android.start_avd`, `stop_avd` | one at a time (16), delete, create |
| Stopping the app first | `Runner.manage_device` | through `devices.release`, for any app |
| Booting for a run | `wb_devices.target_for`, `boot_simulator`; `wb_android.serial_for`, `ready` | |
| The picker, search, keys, the menu | `ar-devices.js` | drawn anew: no popover, no tabs or stars. `confirmWipe` keeps its words |
| Usual devices | `app-run.js`: `pins`, `togglePin`, in `localStorage` as `workbench.app-run.pins` | read once into the new key, so nobody's stars are lost |
| What's being done to one | `app-run.js`: `manage`, `chores` | on the server, so a reload or second window sees it. `BOOT_SETTLE_MS` goes |
| A place in the top bar | core's slot `bar` | the phone and its panel |

New: create, delete, Wi-Fi, "asks", screenshots, clipboard, the panel, the slots and the service.

The module is new, so it starts in the layers: `domain/` (states, groups, search, order, ids, names, which versions fit), `data/` (adb and emulator, avdmanager, simctl, devicectl, clipboard), top of `server/`,
`web/`. Tests hand `domain/` the tools' real output as text.

**Being a module of its own works.** The one knot is that devices must know who uses a device, and Run must reach one. The slots in rule 27 untie it.

Tests that matter most: `adb devices -l` with a phone that asks, one offline, and one on both USB and Wi-Fi; nothing is shut down, wiped or deleted when `devices.release` fails; the versions and models that
fit each other; today's pins carried over.

## Mockup only

- Everything takes 2.6 seconds and works. Devices are a fixed list.
- **Wrong in the mockup, right here:**
  - Double-click replaces another ticket's app without a word.
  - Shut down and Cold boot stop another ticket's app without saying so.
  - Any iOS model can be made with any version. Many pairs don't exist.
  - "Pixel 10" is offered; this Mac's tools know models up to the Pixel 9.
  - A search in the panel only looks at the chosen platform, and stops at 8 rows without saying so.
  - "Use over Wi-Fi" can be pressed while an app is on the phone. It would cut it off.
  - The panel has no way to look again. Looking goes on by itself (15), so it needs none.
  - After a delete, "Pixel 8" is always chosen. Use `run.md`, rule 11.
  - This Mac has a camera in the panel while an app runs on it (24).
  - Nothing in `e-ticket.html` shows the phone in the top bar. It's in core's bar, on every view.
- **Not drawn, only written here:** a missing SDK or Xcode, a refused name, a failed create, "stops #353's app" in the menu.
- **To check first:** whether `devicectl` lists an iPhone that hasn't trusted this Mac. If it doesn't, such a phone can't be shown, and "Tap Trust on it" goes.

### Open questions

Until answered, build what's in the last column.

| | Question | Until then |
|---|---|---|
| 1 | Screenshots of the app on This Mac need macOS's Screen Recording permission for Workbench. Worth it? | no screenshots of This Mac (24) |

## As built (phase 7)

Checked on this Mac, reading only:

- `xcrun devicectl list devices` lists simulators ("simulated") and real devices ("physical") together. A paired iPhone that isn't connected
  shows as "unavailable": in `--json-output` it has `pairingState: paired`, `tunnelState: unavailable` and no `transportType`. So
  `transportType` present means connected, and `pairingState` other than `paired` means it asks (Tap Trust). **No untrusted iPhone was
  connected, so "Tap Trust on it" is built from devicectl's documented fields and untried.**
- `adb` is in `~/Library/Android/sdk/platform-tools`, not on the PATH; Workbench uses the SDK's own tools. `adb devices -l`, `emulator
  -list-avds` and `avdmanager list device` read as the tests show (`modules/devices/tests`).
- Booting, shutting down, wiping, making and deleting emulators and simulators, Wi-Fi for phones and screenshots are built and tested only
  against stand-ins (`tests/offline/devices/fake_devices.py`). **Untried on real devices.**

Where it differs from the text above:

- Usual devices are kept by the server (`data/modules/devices/usual.json`), so every window and browser agree; the old page's stars are
  carried once from the browser (`POST /api/devices/carry`).
- Under test (`WORKBENCH_OFFLINE`) the tools come only from `WORKBENCH_OFFLINE_XCRUN` and `WORKBENCH_OFFLINE_ANDROID_HOME`, and the clipboard is
  a file (`WORKBENCH_OFFLINE_CLIPBOARD`), so no test ever lists, boots or photographs a real device or replaces your clipboard.
- A device's buttons that touch it (Stop app, Start, the camera, a row's double press) do nothing for 650 ms after they appear or move.
