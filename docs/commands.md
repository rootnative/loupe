<!-- A test in packages/loupe/src/cli/reference.test.ts writes this page from the commands, and fails when the page is out of date. Do not edit it by hand. -->

# loupe commands

Each command of loupe, with its options and its result. Run a command as `npx @rootnative/loupe <command>`. `npx @rootnative/loupe <command> --help` gives the same options in a terminal.

The MCP server (`loupe mcp`) gives each command as a tool with the same name. A tool takes each option as a field, with its name in camel case: `--wait-text` is `waitText`.

Each command works on Android and on an iOS simulator, unless its section says otherwise. On an iOS simulator, a command that reads or touches the screen needs `--app`.

In a usage line, `<url>` is the option `--url`, which you can also give with no flag: `loupe open-url myapp://settings`. A name in square brackets, such as `[route]`, is an option that you can leave out.

The result of a command is the `data` of its JSON output, and the structured content of its MCP tool result: see [The output and the errors](output.md). A `?` after the name of a field marks a field that can be left out. The tables give the top-level fields. The MCP output schema of each tool also has the fields inside them.

| Command | What it does |
| --- | --- |
| [`background`](#background) | Send the app in front to the background with HOME, and with --for bring it back after that time. |
| [`check`](#check) | Check the screen for layout defects: elements under an inset, cut at an edge, off centre, too small to touch, or not mirrored in the other direction. |
| [`devices`](#devices) | List the Android emulators and devices, the iOS simulators, and the AVDs that don't run. |
| [`dismiss`](#dismiss) | Close the top layer over the app: the keyboard, a dialog, the app's own menu or sheet, a system sheet or the notification shade. With --all, each layer. |
| [`double-tap`](#double-tap) | Tap one point or element twice, as a double-tap, by text, label, hint or id. |
| [`drag`](#drag) | Touch, hold, move, hold and lift, with a screenshot while the touch is down. |
| [`expo-open`](#expo-open) | Open the app in Expo Go on the device, at a route, and wait until it shows. |
| [`expo-reload`](#expo-reload) | Stop Expo Go and open the app again, so its JavaScript starts again, and wait until it shows. |
| [`expo-rtl`](#expo-rtl) | Turn RTL on or off in the app.json of the app in Expo Go, then open the app again in that direction. |
| [`expo-warm`](#expo-warm) | Ask Metro for the app and its bundle, so that the first open in Expo Go is fast, and give the hash of the bundle. |
| [`foreground`](#foreground) | Bring an app back to the front: its most recent task, as a person does from Recents. |
| [`hold`](#hold) | Touch one point or element and hold it (a long press), by text, label, hint or id. |
| [`insets`](#insets) | Read the safe-area insets and the cutout of the current orientation, and the frame of the on-screen keyboard when it shows. |
| [`key`](#key) | Press one key, for example back, home or enter. |
| [`measure`](#measure) | Measure the colour runs along a row or a column, where an element sits on the screen and in the safe area, or the ink in it or in a box. |
| [`open-url`](#open-url) | Open a link (a deep link or a web page), and wait until it opens. |
| [`pinch`](#pinch) | Pinch or spread two fingers around a point or an element, and turn them (Android emulator only). |
| [`reload`](#reload) | Stop the app and start it again, so its JavaScript starts again, and wait until it shows. |
| [`rotate`](#rotate) | Turn the screen, and wait until it has turned. |
| [`rtl`](#rtl) | Turn RTL on or off for the app, then start it again in that direction. |
| [`runner`](#runner) | Start or stop loupe's runner on an iOS simulator: start it ahead of a test, and stop it at the end. |
| [`screenshot`](#screenshot) | Save the screen as a PNG file, upright in each orientation. |
| [`scroll-to`](#scroll-to) | Scroll until the element with a text, label, hint or id is in view, and give its frame. |
| [`sweep`](#sweep) | Open each link in each orientation, theme, direction and text size, check each screen, and write a report, the screenshots and a contact sheet for each variant. |
| [`swipe`](#swipe) | Move one touch in a straight line from one point to another. |
| [`tap`](#tap) | Tap one point of the screen, or the element with a text, label, hint or id. |
| [`text-size`](#text-size) | Set the text size of the system as a scale, where 1 is the default. With no scale, read it. |
| [`theme`](#theme) | Set the system theme to light or dark, and wait until the app shows it. With no theme, read it, and the app's theme from its probe. |
| [`type`](#type) | Type text into the field that has the focus. |
| [`ui`](#ui) | Read the accessibility tree of the screen, with frames in dp (pt on iOS). |
| [`version`](#version) | Print the loupe version and the host it runs on. |
| [`wait`](#wait) | Wait until the screen keeps still, or until an element is on the screen. |
| [`warm`](#warm) | Ask Metro for the app's bundle of one platform, so that the first start is fast, and give the hash of the bundle. |

## Shared options

On the command line, each command takes these options:

| Option | Description |
| --- | --- |
| `--json` | Print JSON. The default when the output is not a terminal. |
| `--no-json` | Print text for a person. |
| `--progress` | Print the progress of a long command to stderr, also with JSON. Text does it by default. |
| `-h, --help` | Print the options of the command. |

Many commands take the options below. The section of each command names the ones that it takes.

| Option | Description |
| --- | --- |
| `--adb-port <number>` | The port of adb's server for this call, for an Android device. Give it when the server on the usual port hangs and a second one runs on another port. Left out: the port in ANDROID_ADB_SERVER_PORT, or 5037. |
| `--device <string>` | The serial or the AVD name of an Android device, or the UDID or the name of an iOS simulator. Without it, loupe uses ANDROID_SERIAL, or the only ready device. |
| `--app <string>` | The package of the app under test, or its bundle id on iOS: for example host.exp.exponent for Expo Go on Android, host.exp.Exponent on iOS, and com.apple.springboard for the home screen of iOS. loupe then works only while that app is in front. A real device and an iOS simulator need it. |
| `--wait-id <string>` | Then wait until an element with this id (the resource-id on Android, or the part after ":id/") is on the screen. With waitStill too, this wait comes first. |
| `--wait-label <string>` | Then wait until an element with this accessibility label (content-desc on Android) is on the screen. With waitStill too, this wait comes first. |
| `--wait-still` | Then wait until the screen keeps still: two equal screenshots in a row, with the system bars left out. After a tap, double-tap or hold, it first waits up to 2 s for the screen to change, and gives a warning in waited when it didn't. |
| `--wait-text <string>` | Then wait until an element with this text (the whole text) is on the screen. A text doesn't match a label: for an icon button, give waitLabel. With waitStill too, this wait comes first. |
| `--wait-timeout <number>` | How long to wait at most, in ms. 10000 by default. |
| `--port <number>` | The port of Metro on this machine (npx expo start). 8081 by default. |
| `--timeout <number>` | How long to wait for the app after the open, in ms. 120000 by default. On an iOS simulator, a new start of loupe's runner counts in it. When the start takes longer, the call gives timeout, the start goes on, and the next call waits for the same runner. |
| `--hint <string>` | Touch the field with this hint: the placeholder that an empty field shows, the whole hint. For a field with no text or label, as on a web page. |
| `--id <string>` | Touch the element with this id: the resource-id on Android, or the part after ":id/". |
| `--label <string>` | Touch the element with this accessibility label (content-desc on Android). |
| `--text <string>` | Touch the element with this text: the whole text, not a part. |
| `--x <number>` | Across from the top-left corner of the screen, in dp (pt on iOS), not px. |
| `--y <number>` | Down from the top-left corner of the screen, in dp (pt on iOS), not px. |

## Shared result fields

Many results have the fields below. The section of each command names the ones that its result has.
Each result can have `runnerStartMs`.

| Field | Description |
| --- | --- |
| `runnerStartMs?: number` | The time in ms that loupe waited in this call for its iOS runner to start on the simulator, before the command. The command's own times, such as ms, leave it out. The timeout of expo-open, expo-reload, expo-rtl, reload and rtl counts it; other limits leave it out. Left out when the runner ran already. |
| `waited?: object` | The wait after the action, from the wait options. Left out with no wait option. |
| `unit?: "dp" \| "pt"` | The unit of each size and point: pt on an iOS simulator. Left out on Android, where it is dp. |
| `orientation: "portrait" \| "landscape-left" \| "portrait-upside-down" \| "landscape-right"` | landscape-left: the device is turned to the left (counter-clockwise), so its top edge is on the left. landscape-right is the other way. |
| `pixels: object` | The screen in the current orientation, in px. |
| `scale: number` | Pixels per dp (pt on iOS). |
| `size: object` | The screen in the current orientation, in dp (pt on iOS). |
| `direction?: "ltr" \| "rtl"` | The layout direction that the app's probe shows. |
| `duration?: number` | In milliseconds. |
| `points: object[]` | The points of the touch, in dp. |
| `route?: string` | The route that the app's probe shows. |

## `background`

Send the app in front to the background with HOME, and with --for bring it back after that time.

```sh
loupe background [options]
```

| Option | Description |
| --- | --- |
| `--for <number>` | Milliseconds in the background. Then loupe brings the app back, as the foreground command does. With no value, the app stays in the background. |

It also takes these [shared options](#shared-options): `--wait-still`, `--wait-text`, `--wait-label`, `--wait-id`, `--wait-timeout`, `--app`, `--device`, `--adb-port`.

Its result:

| Field | Description |
| --- | --- |
| `app: string` | The package that went to the background. |
| `away?: number` | Milliseconds from HOME to the first step back. Left out with no --for. |
| `back?: object` | How the app came back. |

Its result also has these [shared fields](#shared-result-fields): `waited`.

## `check`

Check the screen for layout defects: elements under an inset, cut at an edge, off centre, too small to touch, or not mirrored in the other direction.

It runs the [rules](rules.md). With Chrome or Safari in front, it checks the web page alone, as if the page were the screen: not the browser's bars. On an iOS simulator, the `inset` rule needs the probe.

It changes nothing on the device.

```sh
loupe check [options]
```

| Option | Description |
| --- | --- |
| `--rules <string>` | The rules to run, as a comma list. Each one by default: inset, overflow, centred, touch-target, mirrored, truncated (mirrored only with --mirror-of). A text that the screen cuts with a "…" gives a finding only when you name truncated here, else a warning. |
| `--centred <string>` | For the centred rule: the element with this text (the whole text) must be at the centre of its container, whatever sits beside it. Give it once for each element. (can repeat) |
| `--centred-label <string>` | For the centred rule: the element with this accessibility label must be at the centre of its container, whatever sits beside it. Give it once for each element. (can repeat) |
| `--centred-id <string>` | For the centred rule: the element with this id must be at the centre of its container, whatever sits beside it. Give it once for each element. (can repeat) |
| `--mirror-of <string>` | For the mirrored rule: a file with this screen in the other layout direction, from loupe ui --json. Each element must sit where that screen puts it, mirrored. |

It also takes these [shared options](#shared-options): `--app`, `--device`, `--adb-port`.

Its result:

| Field | Description |
| --- | --- |
| `app?: string` | The package of the window in the tree. |
| `safeAreaSource: "probe" \| "dumpsys" \| "page" \| "none"` | Where the safe area comes from, as in `insets`. none: an iOS screen with no probe, where the inset rule doesn't run. page: a web page, where the rules take the page as the screen. |
| `empty?: boolean` | True when no element on the screen has text, a label or a touch: a blank, loading or not yet drawn screen. Then the check doesn't pass. Left out when the screen has one. |
| `passed: boolean` | True when every rule passed. |
| `results: object[]` | The result of each rule that ran: whether it passed, the elements it checked, its findings with their numbers in dp, and its warnings. |
| `warnings: string[]` | What can make the check wrong, about the screen and not one rule: for example a safe area that the probe and the system give differently. Empty when there is none. |

Its result also has these [shared fields](#shared-result-fields): `orientation`, `size`, `pixels`, `scale`, `unit`.

## `devices`

List the Android emulators and devices, the iOS simulators, and the AVDs that don't run.

It lists the iOS simulators only on a Mac.

It changes nothing on the device.

```sh
loupe devices [options]
```

It takes these [shared options](#shared-options): `--adb-port`.

Its result:

| Field | Description |
| --- | --- |
| `devices: object[]` | Each Android emulator or device, each AVD that doesn't run, and on a Mac each iOS simulator. |
| `warnings: string[]` | Each platform that loupe couldn't list, with the reason. Empty when there is none. |

## `dismiss`

Close the top layer over the app: the keyboard, a dialog, the app's own menu or sheet, a system sheet or the notification shade. With --all, each layer.

On Android, it taps Wait in an "isn't responding" dialog. When the dialog of the same process shows again within 10 minutes, it taps Close app, but only on an emulator, and never for the app under test. Give `app`: without it, only System UI gets that tap. The CLI knows an earlier tap only in the same call, so use `--all` there. On an iOS simulator, it closes an alert of iOS or of the app, the passcode sheet of iOS, the share sheet, Safari's search intro, and the app's own menu or sheet, with a tap on its scrim where no item is. It doesn't close the keyboard there: iOS can't hide it with a key.

```sh
loupe dismiss [options]
```

| Option | Description |
| --- | --- |
| `--all` | Close each layer, from the top, until the app's own screen shows: at most 5. |

It also takes these [shared options](#shared-options): `--wait-still`, `--wait-text`, `--wait-label`, `--wait-id`, `--wait-timeout`, `--app`, `--device`, `--adb-port`.

Its result:

| Field | Description |
| --- | --- |
| `app?: string` | The package under the layers. Left out when a layer still shows and the input has no app. |
| `closed: object[]` | Each layer that loupe closed, from the top. Empty when nothing was open: then loupe sent no key. |
| `next?: string` | The layer that shows now, when loupe stopped before the app: one call closes one layer, and --all stops after 5. |
| `warnings?: string[]` | What loupe couldn't do or check, for example an app screen that didn't keep still long enough to read. Left out when there is none. |

Its result also has these [shared fields](#shared-result-fields): `waited`.

## `double-tap`

Tap one point or element twice, as a double-tap, by text, label, hint or id.

```sh
loupe double-tap [x] [y] [options]
```

It takes these [shared options](#shared-options): `--x`, `--y`, `--text`, `--label`, `--hint`, `--id`, `--wait-still`, `--wait-text`, `--wait-label`, `--wait-id`, `--wait-timeout`, `--app`, `--device`, `--adb-port`.

Its result:

| Field | Description |
| --- | --- |
| `orientation: "portrait" \| "landscape-left" \| "portrait-upside-down" \| "landscape-right"` | The orientation that the points are in. |
| `pixels: object[]` | The same points in px, as loupe sent them. |
| `element?: object` | The element that loupe touched, when the input named one. |
| `gap?: number` | Milliseconds between the two taps: on an emulator, measured on the host through the emulator console; on a real device, measured on the device. Left out on iOS: XCUITest makes the double-tap with the system's time. |

Its result also has these [shared fields](#shared-result-fields): `unit`, `points`, `duration`, `waited`.

## `drag`

Touch, hold, move, hold and lift, with a screenshot while the touch is down.

On an iOS simulator, `--shot` gives `unsupported`.

```sh
loupe drag <from-x> <from-y> <to-x> <to-y> [options]
```

| Option | Description |
| --- | --- |
| `--from-x <number>` | Across from the top-left corner of the screen, in dp (pt on iOS), not px. (required) |
| `--from-y <number>` | Down from the top-left corner of the screen, in dp (pt on iOS), not px. (required) |
| `--to-x <number>` | Across from the top-left corner of the screen, in dp (pt on iOS), not px. (required) |
| `--to-y <number>` | Down from the top-left corner of the screen, in dp (pt on iOS), not px. (required) |
| `--duration <number>` | Milliseconds for the move, at the least: each of the 10 steps adds one call, 5 to 100 ms. (default: 300) |
| `--hold-start <number>` | Milliseconds to hold the touch before it moves. (default: 0) |
| `--hold-end <number>` | Milliseconds to hold the touch at the end, before it lifts. (default: 0) |
| `--shot <string>` | A PNG file. loupe takes a screenshot while the touch is down, and writes it there. Not on iOS yet: XCUITest runs the whole drag as one call. |
| `--shot-at <number>` | Where along the move loupe takes the screenshot: 0 is after the start hold, 1 is after the end hold. In between, the touch pauses there while the screenshot runs. (default: 1) |

It also takes these [shared options](#shared-options): `--wait-still`, `--wait-text`, `--wait-label`, `--wait-id`, `--wait-timeout`, `--app`, `--device`, `--adb-port`.

Its result:

| Field | Description |
| --- | --- |
| `orientation: "portrait" \| "landscape-left" \| "portrait-upside-down" \| "landscape-right"` | The orientation that the points are in. |
| `pixels: object[]` | The same points in px, as loupe sent them. |
| `holdStart: number` | Milliseconds that loupe held the touch before it moved. |
| `holdEnd: number` | Milliseconds that loupe held the touch at the end, before it lifted. |
| `moveTime?: number` | Milliseconds that the move took, with a screenshot in the move: on an emulator, measured on the host through the emulator console; on a real device, measured on the device. Left out on iOS: XCUITest moves at one speed and measures nothing. |
| `shot?: string` | The PNG file, as an absolute path. |

Its result also has these [shared fields](#shared-result-fields): `unit`, `points`, `duration`, `waited`.

## `expo-open`

Open the app in Expo Go on the device, at a route, and wait until it shows.

It closes Expo Go's onboarding sheet and developer menu, and waits until the app's screen stays the same for 1 s. On an iOS simulator, it answers the "Open in “Expo Go”?" of iOS.

```sh
loupe expo-open [route] [options]
```

| Option | Description |
| --- | --- |
| `--route <string>` | The route to open, for example /settings. The root by default. When the app has the probe, loupe waits until the probe shows this route. |

It also takes these [shared options](#shared-options): `--port`, `--timeout`, `--device`, `--adb-port`.

Its result:

| Field | Description |
| --- | --- |
| `link: string` | The link that loupe opened in Expo Go. |
| `app: object` | The app in Metro's Expo manifest: its name, its slug and its Expo SDK. |
| `expoGo?: string` | The version of Expo Go on the device. |
| `launchState?: string` | cold, warm or hot, as Android measured the first open. |
| `opens: number` | How many times loupe opened the link. Expo Go can lose a link while it starts. |
| `reopens: string[]` | What the last read saw before each time that loupe opened the link again. |
| `closed: string[]` | The Expo Go sheets that loupe closed: the onboarding sheet of the first open, and the developer menu. |
| `ms: number` | From the open until the app showed, in ms. |
| `probe: boolean` | True when the app has the probe. With no probe, loupe waited until the screen had text, a label or a touch, kept still, and then still showed no Expo Go screen. |
| `warnings: string[]` | What can make the result wrong, for example an Expo Go of another SDK, or a start that wasn't cold. Empty when there is none. |

Its result also has these [shared fields](#shared-result-fields): `route`, `direction`.

## `expo-reload`

Stop Expo Go and open the app again, so its JavaScript starts again, and wait until it shows.

It keeps the route when the app has the probe.

```sh
loupe expo-reload [route] [options]
```

| Option | Description |
| --- | --- |
| `--route <string>` | The route to open after the stop, for example /settings. By default the route that the probe shows before the stop, else the root. |

It also takes these [shared options](#shared-options): `--port`, `--timeout`, `--device`, `--adb-port`.

Its result:

| Field | Description |
| --- | --- |
| `link: string` | The link that loupe opened in Expo Go. |
| `app: object` | The app in Metro's Expo manifest: its name, its slug and its Expo SDK. |
| `expoGo?: string` | The version of Expo Go on the device. |
| `launchState?: string` | cold, warm or hot, as Android measured the first open. |
| `opens: number` | How many times loupe opened the link. Expo Go can lose a link while it starts. |
| `reopens: string[]` | What the last read saw before each time that loupe opened the link again. |
| `closed: string[]` | The Expo Go sheets that loupe closed: the onboarding sheet of the first open, and the developer menu. |
| `ms: number` | From the open until the app showed, in ms. |
| `probe: boolean` | True when the app has the probe. With no probe, loupe waited until the screen had text, a label or a touch, kept still, and then still showed no Expo Go screen. |
| `warnings: string[]` | What can make the result wrong, for example an Expo Go of another SDK, or a start that wasn't cold. Empty when there is none. |

Its result also has these [shared fields](#shared-result-fields): `route`, `direction`.

## `expo-rtl`

Turn RTL on or off in the app.json of the app in Expo Go, then open the app again in that direction.

`off` puts app.json back as it was. On an iOS simulator, it turns only what React Native lays out: a native UIKit part, such as a native tab bar, keeps the direction of the simulator's language. See [Language and RTL](ios-simulator.md#language-and-rtl).

```sh
loupe expo-rtl <rtl> [route] [options]
```

| Option | Description |
| --- | --- |
| `--rtl on\|off` | on: supportsRTL and forcesRTL in the extra of app.json; loupe keeps app.json as it was in .expo/loupe-rtl.json. off: app.json as it was before on. (required) |
| `--route <string>` | The route to open after the change, for example /settings. By default the route that the probe shows before it, else the root. |

It also takes these [shared options](#shared-options): `--port`, `--timeout`, `--device`, `--adb-port`.

Its result:

| Field | Description |
| --- | --- |
| `link: string` | The link that loupe opened in Expo Go. |
| `app: object` | The app in Metro's Expo manifest: its name, its slug and its Expo SDK. |
| `expoGo?: string` | The version of Expo Go on the device. |
| `launchState?: string` | cold, warm or hot, as Android measured the first open. |
| `opens: number` | How many times loupe opened the link. Expo Go can lose a link while it starts. |
| `reopens: string[]` | What the last read saw before each time that loupe opened the link again. |
| `closed: string[]` | The Expo Go sheets that loupe closed: the onboarding sheet of the first open, and the developer menu. |
| `ms: number` | From the open until the app showed, in ms. |
| `probe: boolean` | True when the app has the probe. With no probe, loupe waited until the screen had text, a label or a touch, kept still, and then still showed no Expo Go screen. |
| `warnings: string[]` | What can make the result wrong, for example an Expo Go of another SDK, or a start that wasn't cold. Empty when there is none. |
| `rtl: "on" \| "off"` | on or off, as in the input. |
| `file: string` | The app.json of the app, as an absolute path. |
| `changed: boolean` | True when loupe wrote app.json. |

Its result also has these [shared fields](#shared-result-fields): `route`, `direction`.

## `expo-warm`

Ask Metro for the app and its bundle, so that the first open in Expo Go is fast, and give the hash of the bundle.

Metro is `npx expo start`. The hash is the SHA-256 of the bundle.

It changes nothing on the device.

```sh
loupe expo-warm [options]
```

| Option | Description |
| --- | --- |
| `--timeout <number>` | How long to wait at most, in ms, for Metro to answer (20 s at most, for a Metro that is starting), then for the manifest, then for the bundle. 300000 by default: a cold bundle of a large app can take minutes. |

It also takes these [shared options](#shared-options): `--port`.

Its result:

| Field | Description |
| --- | --- |
| `server: string` | The Metro server that loupe asked. |
| `link: string` | The link that opens the app in Expo Go on Android, after adb reverse of the port. |
| `app: object` | The app in Metro's Expo manifest. |
| `projectRoot?: string` | The folder of the app on this machine, as Metro gives it. |
| `bundle: object` | The launch bundle that loupe asked Metro for. |

## `foreground`

Bring an app back to the front: its most recent task, as a person does from Recents.

On an iOS simulator, XCUITest brings the app back as it was.

```sh
loupe foreground <app> [options]
```

| Option | Description |
| --- | --- |
| `--app <string>` | The package of the app to bring back, for example host.exp.exponent for Expo Go, or its bundle id on iOS (com.apple.springboard for the home screen). (required) |

It also takes these [shared options](#shared-options): `--wait-still`, `--wait-text`, `--wait-label`, `--wait-id`, `--wait-timeout`, `--device`, `--adb-port`.

Its result:

| Field | Description |
| --- | --- |
| `way: "in-front" \| "recents" \| "task-lock" \| "activate" \| "home"` | How the app came back. in-front: it was in front already. recents: the Recents key two times, as a person does. task-lock: am task lock on its task, then lock stop; Android shows an "App unpinned" toast for a few seconds. activate (iOS): XCUITest brings the app back as it was, as the app switcher does. home (iOS): the home button, for the home screen. |
| `tried: string[]` | Each way that loupe tried, in order. |
| `task?: number` | The id of the task that came back. |
| `ms: number` | Milliseconds from the first key or command until the app had the focus. |
| `app: string` | The package or the bundle id of the app that loupe brought to the front. |

Its result also has these [shared fields](#shared-result-fields): `waited`.

## `hold`

Touch one point or element and hold it (a long press), by text, label, hint or id.

```sh
loupe hold [x] [y] [options]
```

| Option | Description |
| --- | --- |
| `--duration <number>` | Milliseconds to hold the touch. (default: 1000) |

It also takes these [shared options](#shared-options): `--x`, `--y`, `--text`, `--label`, `--hint`, `--id`, `--wait-still`, `--wait-text`, `--wait-label`, `--wait-id`, `--wait-timeout`, `--app`, `--device`, `--adb-port`.

Its result:

| Field | Description |
| --- | --- |
| `orientation: "portrait" \| "landscape-left" \| "portrait-upside-down" \| "landscape-right"` | The orientation that the points are in. |
| `pixels: object[]` | The same points in px, as loupe sent them. |
| `element?: object` | The element that loupe touched, when the input named one. |

Its result also has these [shared fields](#shared-result-fields): `unit`, `points`, `duration`, `waited`.

## `insets`

Read the safe-area insets and the cutout of the current orientation, and the frame of the on-screen keyboard when it shows.

On an iOS simulator, it reads the safe area from the probe only. With Chrome or Safari in front, the safe area is the web page's (`source: "page"`).

It changes nothing on the device.

```sh
loupe insets [options]
```

| Option | Description |
| --- | --- |
| `--app <string>` | The package of the app under test, for example host.exp.exponent for Expo Go, or its bundle id on iOS. loupe then reads the app's probe only while that app is in front. On a real device, loupe reads the probe only with this option. An iOS simulator needs it. |

It also takes these [shared options](#shared-options): `--device`, `--adb-port`.

Its result:

| Field | Description |
| --- | --- |
| `source: "probe" \| "dumpsys" \| "page"` | Where the safe area comes from: "probe" is the app's own numbers, from the \<LoupeProbe /> on the screen; "dumpsys" is the system's, on Android only; "page" is a web page in a browser: the page's frame, and the probe's inset of each side where the page reaches the screen's edge. On Android the system bars and the cutout always come from the system. On iOS loupe reads only the probe. |
| `safeArea: object` | Per edge, in dp: what a safe-area view gets. From the app's probe, or else the system bars and the cutout together. |
| `systemBars?: object` | The status bar and the navigation bar, per edge, in dp. Left out on iOS. |
| `cutout?: object` | The cutout, per edge, in dp. Left out on iOS. |
| `cutoutRects?: object[]` | The cutout shapes as rectangles, in dp. Empty with no cutout. Left out on iOS. |
| `keyboard?: object` | The frame of the on-screen keyboard, in dp. On iOS it holds the bar of suggestions over the keys. Its y is where the keyboard starts: compare it with the bottom of a view that must stay above the keyboard. Left out while no keyboard shows, and for an Android keyboard in its full-screen mode. |
| `warnings: string[]` | For example a safe area that the probe and the system give differently, or a read that took the system's numbers because loupe couldn't read the probe. Empty when there is none. |

Its result also has these [shared fields](#shared-result-fields): `orientation`, `size`, `pixels`, `scale`, `unit`.

## `key`

Press one key, for example back, home or enter.

On an iOS simulator, only home, enter, tab, space and delete.

```sh
loupe key <key> [options]
```

| Option | Description |
| --- | --- |
| `--key back\|home\|recents\|enter\|tab\|space\|delete\|forward-delete\|escape\|up\|down\|left\|right\|page-up\|page-down\|menu\|search\|volume-up\|volume-down` | On iOS, only home, enter, tab, space and delete: an iPhone has no other keys. (required) |

It also takes these [shared options](#shared-options): `--wait-still`, `--wait-text`, `--wait-label`, `--wait-id`, `--wait-timeout`, `--app`, `--device`, `--adb-port`.

Its result:

| Field | Description |
| --- | --- |
| `key: string` | The key that loupe pressed. |

Its result also has these [shared fields](#shared-result-fields): `waited`.

## `measure`

Measure the colour runs along a row or a column, where an element sits on the screen and in the safe area, or the ink in it or in a box.

The ink is where an element really draws. The frame of a text holds its whole line, and the frame of an icon holds its padding, so compare the ink when two things must line up. The bottom of the ink of a text is its baseline only when no letter goes below the line, as g, p and y do: for such a text, give a `box` around one letter.

On an iOS simulator with no probe, it takes the whole screen as the safe area (`safeAreaSource: "none"`).

It changes nothing on the device.

```sh
loupe measure [options]
```

| Option | Description |
| --- | --- |
| `--row <number>` | Measure the colour runs along this row of a new screenshot: y in dp, from the top-left corner. |
| `--column <number>` | Measure the colour runs along this column of a new screenshot: x in dp, from the top-left corner. |
| `--from <number>` | For a row or a column: the start of the part to measure, in dp from the left or the top. Left out: the start of the line. |
| `--to <number>` | For a row or a column: the end of the part to measure, in dp from the left or the top. Left out: the end of the line. |
| `--box <string>` | Measure the ink in this part of a new screenshot: x,y,width,height in dp, from the top-left corner. |
| `--text <string>` | Measure the element with this text: the whole text, not a part. |
| `--label <string>` | Measure the element with this accessibility label (content-desc on Android). |
| `--id <string>` | Measure the element with this id: the resource-id on Android, or the part after ":id/". |
| `--ink` | With text, label or id: also measure the ink of the element, in a new screenshot. |
| `--tolerance <number>` | For a row or a column: a pixel stays in the run while no colour channel differs from the run's first pixel by more than this (0–255). 8 by default. For the ink: a pixel is ink when a channel differs from the background by more than this. 32 by default. |
| `--min-length <number>` | For a row or a column, in dp: two or more runs in a row that are each shorter than this become one run with no colour, for example text. 1 by default; 0 keeps each run. |

It also takes these [shared options](#shared-options): `--app`, `--device`, `--adb-port`.

Its result:

| Field | Description |
| --- | --- |
| `line?: object` | The colour runs, from the left or the top. They cover the whole line, or the part between from and to. |
| `ink?: object` | The ink in the box, or in the frame of the element with ink. Left out otherwise. |
| `element?: object` | Where the element sits on the screen and in the safe area, in dp. Left out for a row, a column or a box. |
| `warnings: string[]` | The warnings of the safe-area read, as in insets. Empty when there is none. |

Its result also has these [shared fields](#shared-result-fields): `orientation`, `size`, `pixels`, `scale`, `unit`.

## `open-url`

Open a link (a deep link or a web page), and wait until it opens.

On Android, a web link to `localhost` with a port first gives that port to the device (`adb reverse`), and Chrome opens loupe's web links in one tab. On an iOS simulator, loupe waits until the app of `--app` is in front, and answers the "Open in …?" of iOS for that app.

```sh
loupe open-url <url> [options]
```

| Option | Description |
| --- | --- |
| `--url <string>` | The link to open: a deep link, such as myapp://settings, or a web page. (required) |
| `--app <string>` | The package of the app under test. Then only that app opens the link. A real device needs it. On an iOS simulator, its bundle id, and loupe needs it: loupe waits until that app is in front, and answers the "Open in …?" of iOS for that app only. |

It also takes these [shared options](#shared-options): `--wait-still`, `--wait-text`, `--wait-label`, `--wait-id`, `--wait-timeout`, `--device`, `--adb-port`.

Its result:

| Field | Description |
| --- | --- |
| `url: string` | The link that loupe opened. |
| `activity?: string` | The activity that opened the link: package/activity. |
| `launchState?: string` | cold, warm or hot. |
| `totalTime?: number` | Milliseconds, as Android measured the start. |
| `reversed?: number` | On Android, for a web link to localhost with a port: the port that loupe gave to the device with adb reverse. |
| `warnings?: string[]` | For example, Chrome's first-run screens in front of the page, or on Android a start that ran past Android's wait. Left out when there is none. |
| `alert?: string` | On iOS, the question that iOS asked before the link opened the app, and that loupe answered with Open. |

Its result also has these [shared fields](#shared-result-fields): `waited`.

## `pinch`

Pinch or spread two fingers around a point or an element, and turn them (Android emulator only).

A real device and an iOS simulator give `unsupported`.

```sh
loupe pinch [x] [y] [options]
```

| Option | Description |
| --- | --- |
| `--scale <number>` | The span between the fingers at the end ÷ the span at the start. Above 1 spreads them (zoom in); below 1 brings them together (zoom out). (default: 1) |
| `--distance <number>` | The smaller span between the fingers, in dp: where a spread starts, or where a pinch ends. Android ignores a span under about 170 dp. (default: 200) |
| `--angle <number>` | The line between the fingers at the start, in degrees clockwise from across the screen: 0 is across, 90 is down. Default: along the longer side of the screen. |
| `--turn <number>` | Degrees to turn the fingers around the centre during the gesture, clockwise. A negative value turns them the other way (on the CLI: --turn=-90). (default: 0) |
| `--duration <number>` | Milliseconds for the move, at the least: each of the 10 steps adds one console call, about 5 to 20 ms. (default: 300) |

It also takes these [shared options](#shared-options): `--x`, `--y`, `--text`, `--label`, `--hint`, `--id`, `--wait-still`, `--wait-text`, `--wait-label`, `--wait-id`, `--wait-timeout`, `--app`, `--device`, `--adb-port`.

Its result:

| Field | Description |
| --- | --- |
| `orientation: "portrait" \| "landscape-left" \| "portrait-upside-down" \| "landscape-right"` | The orientation that the points are in. |
| `centre: object` | The centre of the pinch, in dp. |
| `element?: object` | The element that loupe pinched, when the input named one. |
| `fingers: object[]` | Where each finger touched and where it lifted, in dp. |
| `span: object` | The span between the fingers at the start and at the end, in dp. |
| `scale: number` | The span at the end ÷ the span at the start, as in the input. |
| `angle: number` | The line between the fingers at the start, in degrees clockwise from across the screen. |
| `turn: number` | In degrees, clockwise. |
| `duration: number` | In milliseconds. |
| `moveTime: number` | Milliseconds that the move took, measured on the host. |

Its result also has these [shared fields](#shared-result-fields): `waited`.

## `reload`

Stop the app and start it again, so its JavaScript starts again, and wait until it shows.

With no route or no scheme, loupe starts the app from its launcher. Then it waits until the app shows and its screen stays the same for 1 s.

```sh
loupe reload [route] [options]
```

| Option | Description |
| --- | --- |
| `--app <string>` | The package of the app, or its bundle id on iOS. For Expo Go (host.exp.exponent, or host.exp.Exponent on iOS), loupe does what expo-reload does. (required) |
| `--route <string>` | The route to open after the start, for example /settings. By default the route that the probe shows before the stop. loupe opens it with a link of the app's own scheme, which it reads from the device. |
| `--link <string>` | The link to open after the stop, in place of route: for an app whose links don't name its routes by their path, or that has more than one scheme. |
| `--port <number>` | The port of Metro on this machine. On Android, loupe gives it to the device with adb reverse first: a debug build loads its JavaScript there. 8081 by default. |

It also takes these [shared options](#shared-options): `--timeout`, `--device`, `--adb-port`.

Its result:

| Field | Description |
| --- | --- |
| `app: string` | The package or the bundle id of the app that loupe started again. |
| `link?: string` | The link that started the app. With none, loupe started it from its launcher icon. |
| `launchState?: string` | cold, warm or hot, as Android measured the start. |
| `ms: number` | From the start until the app showed, in ms. |
| `probe: boolean` | True when the app has the probe. With no probe, loupe waited until the screen kept still. |
| `expoGo?: string` | In Expo Go, the version of Expo Go on the device. |
| `warnings: string[]` | What can make the result wrong, for example an app with no link scheme, which loupe started from its launcher, or a start that wasn't cold. Empty when there is none. |

Its result also has these [shared fields](#shared-result-fields): `route`, `direction`.

## `rotate`

Turn the screen, and wait until it has turned.

On Android, loupe locks the rotation, so auto-rotate goes off and stays off after the command. When it was on before, turn it on again in the quick settings of the device, or with `adb shell settings put system accelerometer_rotation 1`. `sweep` turns it on again itself.

```sh
loupe rotate <to> [options]
```

| Option | Description |
| --- | --- |
| `--to portrait\|landscape-left\|landscape-right` | landscape-left: the device is turned to the left (counter-clockwise), so its top edge is on the left. landscape-right is the other way. (required) |
| `--timeout <number>` | Milliseconds to wait for the screen to turn. (default: 5000) |

It also takes these [shared options](#shared-options): `--app`, `--device`, `--adb-port`.

Its result:

| Field | Description |
| --- | --- |
| `warnings?: string[]` | What can make a read right after the turn wrong, for example an app whose probe still gives the window of the old orientation. Left out when there is none. |

Its result also has these [shared fields](#shared-result-fields): `orientation`, `size`, `pixels`, `scale`, `unit`.

## `rtl`

Turn RTL on or off for the app, then start it again in that direction.

It starts the app on the route of `reload`. loupe keeps the flag in the app's data on Android, and in the app's defaults on an iOS simulator. When the probe shows the other direction after the start, loupe writes the flag and starts the app once more. An app whose own config sets the direction gives `unsupported`.

```sh
loupe rtl <rtl> [route] [options]
```

| Option | Description |
| --- | --- |
| `--rtl on\|off` | on: React Native's forceRTL flag of the app, which loupe sets while the app is stopped. off: no flag, so the app has React Native's default again. For Expo Go, loupe does what expo-rtl does, in app.json. (required) |
| `--app <string>` | The package of the app, or its bundle id on iOS. On Android it must be a debug build. For Expo Go (host.exp.exponent, or host.exp.Exponent on iOS), loupe does what expo-rtl does. (required) |
| `--route <string>` | The route to open after the start, as for reload. By default the route that the probe shows before the stop. |
| `--link <string>` | The link to open after the stop, in place of route, as for reload. |

It also takes these [shared options](#shared-options): `--port`, `--timeout`, `--device`, `--adb-port`.

Its result:

| Field | Description |
| --- | --- |
| `app: string` | The package or the bundle id of the app that loupe started again. |
| `link?: string` | The link that started the app. With none, loupe started it from its launcher icon. |
| `launchState?: string` | cold, warm or hot, as Android measured the start. |
| `ms: number` | From the start until the app showed, in ms. |
| `probe: boolean` | True when the app has the probe. With no probe, loupe waited until the screen kept still. |
| `expoGo?: string` | In Expo Go, the version of Expo Go on the device. |
| `warnings: string[]` | What can make the result wrong, for example an app with no link scheme, which loupe started from its launcher, or a start that wasn't cold. Empty when there is none. |
| `rtl: "on" \| "off"` | on or off, as in the input. |
| `changed: boolean` | True when loupe changed what holds the app's direction: React Native's forceRTL flag, or app.json in Expo Go. |
| `setting: string` | What holds the app's direction: React Native's forceRTL flag in the app's shared preferences (Android) or defaults (iOS), or the app.json of the app in Expo Go. |
| `starts: number` | How many times loupe started the app: 2 when the first start set the flag back. |

Its result also has these [shared fields](#shared-result-fields): `route`, `direction`.

## `runner`

Start or stop loupe's runner on an iOS simulator: start it ahead of a test, and stop it at the end.

loupe drives an iOS simulator through a runner, a small test app that it starts on the first call. That start can take minutes on a busy computer, and the runner then stays for 10 minutes after its last call.

`runner start` pays the start ahead of a test, for example while Metro builds the app. With a runner that is ready, it returns at once.

`runner stop` ends the runner. Run it at the end of a test, before you shut the simulator down: a runner that still runs can boot the simulator again. It doesn't shut the simulator down.

`devices` shows the state of the runner of each simulator. On an Android device, both actions change nothing.

```sh
loupe runner <action> [options]
```

| Option | Description |
| --- | --- |
| `--action start\|stop` | start: start the runner and wait until it is ready. stop: end the runner. (required) |
| `--timeout <number>` | With start: the time in ms to wait for a new runner. Default: 600000. A start that runs past it goes on, and the next call waits for it. |

It also takes these [shared options](#shared-options): `--device`, `--adb-port`.

Its result:

| Field | Description |
| --- | --- |
| `device: string` | The UDID of the simulator, or the serial of the device. |
| `action: "start" \| "stop"` | What loupe did. |
| `runner: "ready" \| "none"` | The state of the runner after the command. |
| `started?: boolean` | With start: true when loupe started a new runner, false when one was ready or already starting. |
| `stopped?: boolean` | With stop: true when loupe stopped a runner, false when none ran. |
| `ms: number` | Milliseconds that the command took. |
| `warnings: string[]` | What made the command do nothing, for example an Android device. |

## `screenshot`

Save the screen as a PNG file, upright in each orientation.

With Chrome or Safari in front, the file holds the web page only, with no browser bars, so it shows no other tab and no address. `--full` saves the whole screen.

It changes nothing on the device.

```sh
loupe screenshot <out> [options]
```

| Option | Description |
| --- | --- |
| `--out <string>` | The PNG file to write. loupe makes its folder, and replaces a file that is there. (required) |
| `--crop <string>` | Save only this part of the screen: x,y,width,height in dp, from the top-left corner of the current orientation. The part outside the screen is left out. It takes the place of the crop to a web page. |
| `--full` | Save the whole screen of a web page, with the browser's bars and the system bars. By default, a screenshot of a web page holds the page only, so it shows no other tab and no address. |
| `--scale <number>` | Scale the image down by this factor, for example 0.5 for half the width and half the height: the file, and over MCP the image in the result, which then costs fewer tokens. |
| `--file-only` | Over MCP, give no image in the result, only the file: for a full-size file that a script reads. The CLI never gives the image. |

It also takes these [shared options](#shared-options): `--app`, `--device`, `--adb-port`.

Its result:

| Field | Description |
| --- | --- |
| `file: string` | The PNG file, as an absolute path. |
| `image: object` | The size of the PNG file, in px: the screen, or the crop, after the scale. |
| `crop?: object` | The part of the screen in the file, in dp, snapped to whole pixels: the crop, or the web page. Left out for the whole screen. |
| `web?: object` | Left out for an app, and with crop or full. With a browser in front: the browser and the page, which the file holds. |
| `warnings?: string[]` | For example, a web page that loupe can't find: then the file holds the whole screen. Left out when there is none. |

Its result also has these [shared fields](#shared-result-fields): `orientation`, `size`, `pixels`, `scale`, `unit`.

## `scroll-to`

Scroll until the element with a text, label, hint or id is in view, and give its frame.

In view means inside its scroll view, so not under a bar beside it, above the keyboard when one shows, and clear of the browser's bars with Chrome or Safari in front.

```sh
loupe scroll-to [options]
```

| Option | Description |
| --- | --- |
| `--text <string>` | Scroll to the element with this text: the whole text, not a part. |
| `--label <string>` | Scroll to the element with this accessibility label (content-desc on Android). |
| `--hint <string>` | Scroll to the field with this hint: its placeholder, the whole hint. |
| `--id <string>` | Scroll to the element with this id: the resource-id on Android, or the part after ":id/"; the testID on iOS. |
| `--direction down\|up\|left\|right` | Where the content to show is: down shows what is below, so the touch moves up. (default: "down") |
| `--max-scrolls <number>` | The most drags. Each one moves the scroll view by 60 % of its length. (default: 20) |
| `--in <string>` | The id of the scroll view to drag. By default, the innermost one around the element that scrolls along the direction. When the tree has no such element yet, the innermost one on the screen; the largest one when there are more. When that one is at its end, loupe goes on with the scroll view around it. |

It also takes these [shared options](#shared-options): `--app`, `--device`, `--adb-port`.

Its result:

| Field | Description |
| --- | --- |
| `element: object` | The element, as it shows at the end. |
| `direction: "down" \| "up" \| "left" \| "right"` | Where the content was, as in the input: down showed what is below. |
| `scrolls: number` | The drags that loupe made: 0 when the element was in view. |
| `scrollView?: object` | The scroll view of the last drag. Left out with no drag. |

Its result also has these [shared fields](#shared-result-fields): `orientation`, `size`, `pixels`, `scale`, `unit`.

## `sweep`

Open each link in each orientation, theme, direction and text size, check each screen, and write a report, the screenshots and a contact sheet for each variant.

It takes the pages of a web build too: each page's probe shows the path of its link, and each screenshot holds the page only. [Check many screens](sweep.md) says how it waits for each screen.

```sh
loupe sweep [options]
```

| Option | Description |
| --- | --- |
| `--url <string>` | A link to open and check: a deep link or a web page. Give it once for each screen. (required, can repeat) |
| `--orientation <string>` | The orientations to check, as a comma list of portrait, landscape-left, portrait-upside-down, landscape-right. Left out: only the one that the device has, and loupe turns nothing. |
| `--theme <string>` | The themes to check, as a comma list of light, dark. Left out: only the one that the device has, and loupe sets nothing. |
| `--text-size <string>` | The text sizes to check, as a comma list of scales, where 1 is the default of the system: 1,2 checks each screen at the default size and at two times that size. From 0.5 to 3.2. An iOS simulator takes the size of iOS that is the nearest. Left out: only the size that the device has, and loupe sets nothing. |
| `--rules <string>` | The rules to run on each screen, as a comma list. Each one by default: inset, overflow, centred, touch-target, truncated. A text that the screen cuts with a "…" gives a finding only when you name truncated here, else a warning in the report. |
| `--out <string>` | The folder for report.json, the screenshots (\<variant>/\<number>.png) and the contact sheets (\<variant>.png). Files that are there are replaced. (default: "loupe-sweep") |
| `--scroll` | Also scroll each screen down once, by 60 % of its largest vertical scroll view, and check it again: \<variant>/\<number>-scrolled.png and \<variant>-scrolled.png. Then loupe scrolls back to the top. |
| `--direction <string>` | The layout directions to check, as a comma list of ltr, rtl. It needs app. For an app in Expo Go (app host.exp.exponent, or host.exp.Exponent on iOS), loupe sets each one in app.json as expo-rtl does, opens the app again, and puts app.json back at the end. For another app, loupe sets React Native's forceRTL flag as rtl does, starts the app again, and removes the flag at the end; on Android that needs a debug build. Left out: only the direction that the app has. |
| `--port <number>` | The port of Metro on this machine, for direction: in Expo Go the port of npx expo start; for another app on Android, loupe gives it to the device with adb reverse when the app starts again. 8081 by default. |
| `--reload-every <number>` | Stop the app before each N-th link that the sweep opens, over all the variants, so the link starts it again: stacked screens slow an app down. After a restart, loupe waits up to 120 s until the app's probe shows the route of the link, when the probe gives its route. Needs app. Left out: no restart. |
| `--wait-text <string>` | The text that a link must show before its check, for a screen that shows a still skeleton while it loads: the number of the link in the list, from 1, an equals sign, and the whole text, for example "2=Stations". Give it once for each such link, and name one element for a link: a text, a label or an id. A screen that doesn't show it in waitTimeout fails with timeout, and gets no check. Left out: loupe waits for no element. (can repeat) |
| `--wait-label <string>` | The same as waitText, with the accessibility label of the element (content-desc on Android), for example "2=Map". (can repeat) |
| `--wait-id <string>` | The same as waitText, with the id of the element (the resource-id on Android, or the part after ":id/"), for example 2=station-list. (can repeat) |
| `--wait-timeout <number>` | How long each screen can take after its link opens, in ms: to show the route of the link when the app's probe gives its route, else to change, then to show the element of waitText, waitLabel or waitId, then to keep still. Each wait gets this time. 10000 by default. |
| `--app <string>` | The package of the app under test. Then only that app opens the links, and when a link's route doesn't come while the probe still shows the route from before the link, loupe stops the app and opens the link again. A real device needs it. |

It also takes these [shared options](#shared-options): `--device`, `--adb-port`.

Its result:

| Field | Description |
| --- | --- |
| `out: string` | The folder with each file of the sweep. |
| `report: string` | report.json: each screen with its number, link, variant, the result of each rule with its numbers, and its screenshot. |
| `passed: boolean` | True when every screen passed. |
| `screens: number` | Links × variants, and each scrolled screen. |
| `failed: number` | How many screens failed: each one is in failures. |
| `variants: object[]` | Each orientation, theme and direction of the sweep, with its contact sheet. |
| `failures: object[]` | The screens that failed, each with its findings or its error, and the warnings that say why when no finding does: the screen's, its check's (an empty screen), and those of a rule that didn't run. The report also has the screens that passed, and the warnings of each rule. |
| `warned: object[]` | The screens that passed with a warning about the screen itself, for example that it didn't change after its link: then its check can be of the screen before. The warnings of each rule are in the report. |
| `warnings: string[]` | What can make the whole sweep wrong, not one screen: for example links whose route loupe couldn't confirm, or a setting that loupe couldn't put back at the end. Empty when there is none. |

## `swipe`

Move one touch in a straight line from one point to another.

```sh
loupe swipe <from-x> <from-y> <to-x> <to-y> [options]
```

| Option | Description |
| --- | --- |
| `--from-x <number>` | Across from the top-left corner of the screen, in dp (pt on iOS), not px. (required) |
| `--from-y <number>` | Down from the top-left corner of the screen, in dp (pt on iOS), not px. (required) |
| `--to-x <number>` | Across from the top-left corner of the screen, in dp (pt on iOS), not px. (required) |
| `--to-y <number>` | Down from the top-left corner of the screen, in dp (pt on iOS), not px. (required) |
| `--duration <number>` | Milliseconds from the first point to the last. (default: 300) |

It also takes these [shared options](#shared-options): `--wait-still`, `--wait-text`, `--wait-label`, `--wait-id`, `--wait-timeout`, `--app`, `--device`, `--adb-port`.

Its result:

| Field | Description |
| --- | --- |
| `orientation: "portrait" \| "landscape-left" \| "portrait-upside-down" \| "landscape-right"` | The orientation that the points are in. |
| `pixels: object[]` | The same points in px, as loupe sent them. |

Its result also has these [shared fields](#shared-result-fields): `unit`, `points`, `duration`, `waited`.

## `tap`

Tap one point of the screen, or the element with a text, label, hint or id.

The hint is the placeholder of an empty field, as on a web page. On an iOS simulator, an alert of iOS over the app, such as the question for a permission, takes the tap: name one of its buttons, for example with `--label "Allow While Using App"`.

```sh
loupe tap [x] [y] [options]
```

It takes these [shared options](#shared-options): `--x`, `--y`, `--text`, `--label`, `--hint`, `--id`, `--wait-still`, `--wait-text`, `--wait-label`, `--wait-id`, `--wait-timeout`, `--app`, `--device`, `--adb-port`.

Its result:

| Field | Description |
| --- | --- |
| `orientation: "portrait" \| "landscape-left" \| "portrait-upside-down" \| "landscape-right"` | The orientation that the points are in. |
| `pixels: object[]` | The same points in px, as loupe sent them. |
| `element?: object` | The element that loupe touched, when the input named one. |

Its result also has these [shared fields](#shared-result-fields): `unit`, `points`, `duration`, `waited`.

## `text-size`

Set the text size of the system as a scale, where 1 is the default. With no scale, read it.

A large text size shows the texts that a fixed height cuts and the figures that break into two lines: run `check` after it, and read the warnings of `truncated`.

On an iOS simulator, loupe takes the size of iOS whose scale is the nearest: 2 gives `accessibility-large` (1.94). The result gives the scale that the device has. On Android, loupe writes the font scale as it is; Android's own settings go from 0.85 to 2.

The setting stays after the command. The result gives the size before, in `before`: set it again at the end. On an iOS simulator, an app shows the new size at once.

On Android, the system starts the screen of the app again for a new font scale, and an app can then show an empty screen: Expo Go does. Start the app again after each change, with `reload` or `expo-reload`. A `sweep` with `textSize` and `app` does that itself.

```sh
loupe text-size [scale] [options]
```

| Option | Description |
| --- | --- |
| `--scale <number>` | The text size to set: 1 is the default of the system, 2 is two times as large. Left out: loupe only reads the size. |

It also takes these [shared options](#shared-options): `--device`, `--adb-port`.

Its result:

| Field | Description |
| --- | --- |
| `scale: number` | The size of the text against the default size of the system: 1 is the default, 2 is two times as large. |
| `setting: string` | What the system calls the size: on iOS its name, for example accessibility-large; on Android its font scale. |
| `before?: object` | With a scale: the text size before the command, to put back at the end. |

## `theme`

Set the system theme to light or dark, and wait until the app shows it. With no theme, read it, and the app's theme from its probe.

When the app's probe keeps the other scheme, it gives `timeout` and puts the setting back. The app's theme is `appTheme` in the result. On an iOS simulator, a read of the setting needs nothing, but a read of the app's theme and a change need `--app`.

```sh
loupe theme [theme] [options]
```

| Option | Description |
| --- | --- |
| `--theme light\|dark` | light or dark. Left out: loupe only reads the setting, and the app's theme from its probe. |
| `--timeout <number>` | Milliseconds to wait until the app's probe shows the theme. A screen with no probe has no wait. (default: 5000) |

It also takes these [shared options](#shared-options): `--wait-still`, `--wait-text`, `--wait-label`, `--wait-id`, `--wait-timeout`, `--app`, `--device`, `--adb-port`.

Its result:

| Field | Description |
| --- | --- |
| `theme: "light" \| "dark" \| "auto" \| "custom"` | The system theme setting now. |
| `was?: "light" \| "dark" \| "auto" \| "custom"` | The setting before. Left out when loupe only read it. |
| `appTheme?: "light" \| "dark"` | From a read: the theme that the app's probe shows. Left out with no probe on the screen, and on an iOS simulator with no app. |
| `source?: "probe" \| "setting"` | What showed the theme: probe, the app's probe on the screen; setting, the system setting alone (no probe on the screen). A probe that keeps the other scheme gives timeout, and loupe puts the setting back. |
| `ms?: number` | Milliseconds from the write until the source showed it. |
| `warnings: string[]` | For example a setting that the app's probe doesn't show: the app keeps one theme, or its own theme state. Empty when there is none. |

Its result also has these [shared fields](#shared-result-fields): `waited`.

## `type`

Type text into the field that has the focus.

On an iOS simulator, loupe reads the field after it types. It gives `timeout` when no text reached the field, and a warning when only a part of it did. The passcode sheet of iOS over the app takes the text.

```sh
loupe type <text> [options]
```

| Option | Description |
| --- | --- |
| `--text <string>` | The text to type. On Android, printable ASCII only; on iOS, any text. Press Enter with the key command. (required) |

It also takes these [shared options](#shared-options): `--wait-still`, `--wait-text`, `--wait-label`, `--wait-id`, `--wait-timeout`, `--app`, `--device`, `--adb-port`.

Its result:

| Field | Description |
| --- | --- |
| `characters: number` | The characters that loupe typed. |
| `warnings?: string[]` | What can make the text of the field wrong, such as keys that the keyboard dropped. Left out when there is none. |

Its result also has these [shared fields](#shared-result-fields): `waited`.

## `ui`

Read the accessibility tree of the screen, with frames in dp (pt on iOS).

With Chrome or Safari in front, it also gives the web page on the screen.

It changes nothing on the device.

```sh
loupe ui [options]
```

| Option | Description |
| --- | --- |
| `--out <string>` | Also write the result as JSON to this file, to give to check as mirrorOf later. loupe makes its folder, and replaces a file that is there. |
| `--file-only` | Give the tree and the report of the probe only in the file of out, and in the result only how many nodes the tree has. A tree costs many tokens, so give it when a script or check reads the file. It needs out. |

It also takes these [shared options](#shared-options): `--app`, `--device`, `--adb-port`.

Its result:

| Field | Description |
| --- | --- |
| `app?: string` | The package of the window in the tree, or the bundle id of the app on iOS. |
| `nodes?: object[]` | The tree of the window in front. A system sheet, for example the share sheet, takes the place of the app below it. On iOS, the windows of the app: an alert of the app and the share sheet are in them, and an alert of iOS itself, such as the question for a permission, is in warnings. Left out with fileOnly. |
| `nodeCount?: number` | How many nodes the tree in the file has. Given only with fileOnly. |
| `probe?: object` | The report of the app's \<LoupeProbe />, when the screen shows one. The probe's own node isn't in nodes. Left out with fileOnly. |
| `probeFrame?: object` | The frame of the probe's own node, in dp (pt on iOS). The probe sits at the top-left of the view that holds it: on a web page, at the page's top-left. Left out when the screen shows no probe. |
| `web?: object` | Left out for an app. With a browser in front, the screen is a web page: the browser, and the page on the screen. |
| `warnings?: string[]` | What can make the result wrong, such as a probe that loupe can't read, or a page that loupe can't find. Left out when there is none. |
| `file?: string` | The JSON file, as an absolute path. Left out with no out. |

Its result also has these [shared fields](#shared-result-fields): `orientation`, `size`, `pixels`, `scale`, `unit`.

## `version`

Print the loupe version and the host it runs on.

It changes nothing on the device.

```sh
loupe version [options]
```

It has no options of its own.

Its result:

| Field | Description |
| --- | --- |
| `loupe: string` | The version of loupe. |
| `node: string` | The version of Node.js that runs loupe. |
| `platform: string` | The operating system of this machine, as Node.js names it: darwin, linux or win32. |
| `arch: string` | The processor of this machine, as Node.js names it: arm64 or x64. |

## `wait`

Wait until the screen keeps still, or until an element is on the screen.

It changes nothing on the device.

```sh
loupe wait [options]
```

| Option | Description |
| --- | --- |
| `--still` | Wait until the screen keeps still: two equal screenshots in a row, with the system bars left out (the clock ticks there). On iOS, the whole screen. |
| `--text <string>` | Wait until an element with this text (the whole text) is on the screen. |
| `--label <string>` | Wait until an element with this accessibility label is on the screen. |
| `--hint <string>` | Wait until a field with this hint (its placeholder, the whole hint) is on the screen. |
| `--id <string>` | Wait until an element with this id is on the screen. |
| `--timeout <number>` | How long to wait at most, in ms. 10000 by default. |
| `--interval <number>` | The pause between two screenshots or two reads, in ms. 250 by default. |

It also takes these [shared options](#shared-options): `--app`, `--device`, `--adb-port`.

Its result:

| Field | Description |
| --- | --- |
| `ms: number` | How long the wait took, in ms. |
| `frames?: number` | The screenshots taken until the screen kept still. |
| `reads?: number` | The reads of the tree until the element was on the screen. |
| `element?: object` | The first element on the screen with the text, label, hint or id. |
| `warnings?: string[]` | What can make the screen after the wait wrong, such as a touch that didn't change the screen. |

## `warm`

Ask Metro for the app's bundle of one platform, so that the first start is fast, and give the hash of the bundle.

The hash is the SHA-256 of the bundle: the same hash after an edit means that Metro didn't see the edit. With an Expo manifest (`npx expo start`), loupe takes the launch bundle that the manifest names. With none (`npx react-native start`), it takes the bundle of `--entry`.

It changes nothing on the device.

```sh
loupe warm [options]
```

| Option | Description |
| --- | --- |
| `--platform android\|ios` | The platform of the bundle. By default the platform of the device: the only one that runs, or device. |
| `--entry <string>` | The entry of the bundle when Metro gives no Expo manifest, with no extension: index by default, as the React Native template's index.js. |
| `--port <number>` | The port of Metro on this machine: of npx expo start, or of npx react-native start. 8081 by default. |
| `--timeout <number>` | How long to wait at most, in ms, for Metro to answer (20 s at most, for a Metro that is starting), then for the manifest, then for the bundle. 300000 by default: a cold bundle of a large app can take minutes. |

It also takes these [shared options](#shared-options): `--device`, `--adb-port`.

Its result:

| Field | Description |
| --- | --- |
| `server: string` | The Metro server that loupe asked. |
| `platform: "android" \| "ios"` | The platform of the bundle that loupe warmed. |
| `expo: boolean` | True when Metro gives an Expo manifest (the dev server of the Expo CLI). Then loupe warmed the launch bundle that the manifest names. |
| `app?: object` | The app of the Expo manifest. Left out with no manifest. |
| `projectRoot?: string` | The folder of the app on this machine, as the manifest gives it. |
| `bundle: object` | The bundle that loupe asked Metro for. |
