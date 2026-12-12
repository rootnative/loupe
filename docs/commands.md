<!-- A test in packages/loupe/src/cli/reference.test.ts writes this page from the commands, and fails when the page is out of date. Do not edit it by hand. -->

# loupe commands

Each command of loupe, with its options. Run a command as `npx @rootnative/loupe <command>`. `npx @rootnative/loupe <command> --help` gives the same options in a terminal.

The MCP server (`loupe mcp`) gives each command as a tool with the same name. A tool takes each option as a field, with its name in camel case: `--wait-text` is `waitText`.

Each command works on Android and on an iOS simulator, unless its section says otherwise. On an iOS simulator, a command that reads or touches the screen needs `--app`.

In a usage line, `<url>` is the option `--url`, which you can also give with no flag: `loupe open-url myapp://settings`. A name in square brackets, such as `[route]`, is an option that you can leave out.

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
| [`insets`](#insets) | Read the safe-area insets and the cutout of the current orientation. |
| [`key`](#key) | Press one key, for example back, home or enter. |
| [`measure`](#measure) | Measure the colour runs along a row or a column, or where an element sits on the screen and in the safe area. |
| [`open-url`](#open-url) | Open a link (a deep link or a web page), and wait until it opens. |
| [`pinch`](#pinch) | Pinch or spread two fingers around a point or an element, and turn them (Android emulator only). |
| [`reload`](#reload) | Stop the app and start it again, so its JavaScript starts again, and wait until it shows. |
| [`rotate`](#rotate) | Turn the screen, and wait until it has turned. |
| [`rtl`](#rtl) | Turn RTL on or off for the app, then start it again in that direction. |
| [`screenshot`](#screenshot) | Save the screen as a PNG file, upright in each orientation. |
| [`scroll-to`](#scroll-to) | Scroll until the element with a text, label, hint or id is in view, and give its frame. |
| [`sweep`](#sweep) | Open each link in each orientation, theme and direction, check each screen, and write a report, the screenshots and a contact sheet for each variant. |
| [`swipe`](#swipe) | Move one touch in a straight line from one point to another. |
| [`tap`](#tap) | Tap one point of the screen, or the element with a text, label, hint or id. |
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
| `--device <string>` | The serial or the AVD name of an Android device, or the UDID or the name of an iOS simulator. Without it, loupe uses ANDROID_SERIAL, or the only ready device. |
| `--app <string>` | The package of the app under test, or its bundle id on iOS: for example host.exp.exponent for Expo Go on Android, host.exp.Exponent on iOS, and com.apple.springboard for the home screen of iOS. loupe then works only while that app is in front. A real device and an iOS simulator need it. |
| `--wait-id <string>` | Then wait until an element with this id (the resource-id on Android, or the part after ":id/") is on the screen. With waitStill too, this wait comes first. |
| `--wait-label <string>` | Then wait until an element with this accessibility label (content-desc on Android) is on the screen. With waitStill too, this wait comes first. |
| `--wait-still` | Then wait until the screen keeps still: two equal screenshots in a row, with the system bars left out. After a tap, double-tap or hold, it first waits up to 2 s for the screen to change, and gives a warning in waited when it didn't. |
| `--wait-text <string>` | Then wait until an element with this text (the whole text) is on the screen. A text doesn't match a label: for an icon button, give waitLabel. With waitStill too, this wait comes first. |
| `--wait-timeout <number>` | How long to wait at most, in ms. 10000 by default. |
| `--port <number>` | The port of Metro on this machine (npx expo start). 8081 by default. |
| `--timeout <number>` | How long to wait for the app after the open, in ms. 120000 by default. |
| `--hint <string>` | Touch the field with this hint: the placeholder that an empty field shows, the whole hint. For a field with no text or label, as on a web page. |
| `--id <string>` | Touch the element with this id: the resource-id on Android, or the part after ":id/". |
| `--label <string>` | Touch the element with this accessibility label (content-desc on Android). |
| `--text <string>` | Touch the element with this text: the whole text, not a part. |
| `--x <number>` | Across from the top-left corner of the screen, in dp (pt on iOS), not px. |
| `--y <number>` | Down from the top-left corner of the screen, in dp (pt on iOS), not px. |

## `background`

Send the app in front to the background with HOME, and with --for bring it back after that time.

```sh
loupe background [options]
```

| Option | Description |
| --- | --- |
| `--for <number>` | Milliseconds in the background. Then loupe brings the app back, as the foreground command does. With no value, the app stays in the background. |

It also takes these [shared options](#shared-options): `--wait-still`, `--wait-text`, `--wait-label`, `--wait-id`, `--wait-timeout`, `--app`, `--device`.

## `check`

Check the screen for layout defects: elements under an inset, cut at an edge, off centre, too small to touch, or not mirrored in the other direction.

It runs the [rules](rules.md). With Chrome or Safari in front, it checks the web page alone, as if the page were the screen: not the browser's bars. On an iOS simulator, the `inset` rule needs the probe.

It changes nothing on the device.

```sh
loupe check [options]
```

| Option | Description |
| --- | --- |
| `--rules <string>` | The rules to run, as a comma list. Each one by default: inset, overflow, centred, touch-target, mirrored (mirrored only with --mirror-of). |
| `--centred <string>` | For the centred rule: the element with this text (the whole text) must be at the centre of its container, whatever sits beside it. Give it once for each element. (can repeat) |
| `--centred-label <string>` | For the centred rule: the element with this accessibility label must be at the centre of its container, whatever sits beside it. Give it once for each element. (can repeat) |
| `--centred-id <string>` | For the centred rule: the element with this id must be at the centre of its container, whatever sits beside it. Give it once for each element. (can repeat) |
| `--mirror-of <string>` | For the mirrored rule: a file with this screen in the other layout direction, from loupe ui --json. Each element must sit where that screen puts it, mirrored. |

It also takes these [shared options](#shared-options): `--app`, `--device`.

## `devices`

List the Android emulators and devices, the iOS simulators, and the AVDs that don't run.

It lists the iOS simulators only on a Mac.

It changes nothing on the device.

```sh
loupe devices [options]
```

It has no options of its own.

## `dismiss`

Close the top layer over the app: the keyboard, a dialog, the app's own menu or sheet, a system sheet or the notification shade. With --all, each layer.

On an iOS simulator, it closes an alert of iOS or of the app, the share sheet, Safari's search intro, and the app's own menu or sheet, with a tap on its scrim where no item is. It doesn't close the keyboard there: iOS can't hide it with a key.

```sh
loupe dismiss [options]
```

| Option | Description |
| --- | --- |
| `--all` | Close each layer, from the top, until the app's own screen shows: at most 5. |

It also takes these [shared options](#shared-options): `--wait-still`, `--wait-text`, `--wait-label`, `--wait-id`, `--wait-timeout`, `--app`, `--device`.

## `double-tap`

Tap one point or element twice, as a double-tap, by text, label, hint or id.

```sh
loupe double-tap [x] [y] [options]
```

It takes these [shared options](#shared-options): `--x`, `--y`, `--text`, `--label`, `--hint`, `--id`, `--wait-still`, `--wait-text`, `--wait-label`, `--wait-id`, `--wait-timeout`, `--app`, `--device`.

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

It also takes these [shared options](#shared-options): `--wait-still`, `--wait-text`, `--wait-label`, `--wait-id`, `--wait-timeout`, `--app`, `--device`.

## `expo-open`

Open the app in Expo Go on the device, at a route, and wait until it shows.

It closes Expo Go's onboarding sheet and developer menu, and waits until the app's screen stays the same for 1 s. On an iOS simulator, it answers the "Open in “Expo Go”?" of iOS.

```sh
loupe expo-open [route] [options]
```

| Option | Description |
| --- | --- |
| `--route <string>` | The route to open, for example /settings. The root by default. When the app has the probe, loupe waits until the probe shows this route. |

It also takes these [shared options](#shared-options): `--port`, `--timeout`, `--device`.

## `expo-reload`

Stop Expo Go and open the app again, so its JavaScript starts again, and wait until it shows.

It keeps the route when the app has the probe.

```sh
loupe expo-reload [route] [options]
```

| Option | Description |
| --- | --- |
| `--route <string>` | The route to open after the stop, for example /settings. By default the route that the probe shows before the stop, else the root. |

It also takes these [shared options](#shared-options): `--port`, `--timeout`, `--device`.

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

It also takes these [shared options](#shared-options): `--port`, `--timeout`, `--device`.

## `expo-warm`

Ask Metro for the app and its bundle, so that the first open in Expo Go is fast, and give the hash of the bundle.

Metro is `npx expo start`. The hash is the SHA-256 of the bundle.

It changes nothing on the device.

```sh
loupe expo-warm [options]
```

| Option | Description |
| --- | --- |
| `--timeout <number>` | How long to wait at most, in ms, for the manifest, then for the bundle. 300000 by default: a cold bundle of a large app can take minutes. |

It also takes these [shared options](#shared-options): `--port`.

## `foreground`

Bring an app back to the front: its most recent task, as a person does from Recents.

On an iOS simulator, XCUITest brings the app back as it was.

```sh
loupe foreground <app> [options]
```

| Option | Description |
| --- | --- |
| `--app <string>` | The package of the app to bring back, for example host.exp.exponent for Expo Go, or its bundle id on iOS (com.apple.springboard for the home screen). (required) |

It also takes these [shared options](#shared-options): `--wait-still`, `--wait-text`, `--wait-label`, `--wait-id`, `--wait-timeout`, `--device`.

## `hold`

Touch one point or element and hold it (a long press), by text, label, hint or id.

```sh
loupe hold [x] [y] [options]
```

| Option | Description |
| --- | --- |
| `--duration <number>` | Milliseconds to hold the touch. (default: 1000) |

It also takes these [shared options](#shared-options): `--x`, `--y`, `--text`, `--label`, `--hint`, `--id`, `--wait-still`, `--wait-text`, `--wait-label`, `--wait-id`, `--wait-timeout`, `--app`, `--device`.

## `insets`

Read the safe-area insets and the cutout of the current orientation.

On an iOS simulator, it reads the safe area from the probe only. With Chrome or Safari in front, the safe area is the web page's (`source: "page"`).

It changes nothing on the device.

```sh
loupe insets [options]
```

| Option | Description |
| --- | --- |
| `--app <string>` | The package of the app under test, for example host.exp.exponent for Expo Go, or its bundle id on iOS. loupe then reads the app's probe only while that app is in front. On a real device, loupe reads the probe only with this option. An iOS simulator needs it. |

It also takes these [shared options](#shared-options): `--device`.

## `key`

Press one key, for example back, home or enter.

On an iOS simulator, only home, enter, tab, space and delete.

```sh
loupe key <key> [options]
```

| Option | Description |
| --- | --- |
| `--key back\|home\|recents\|enter\|tab\|space\|delete\|forward-delete\|escape\|up\|down\|left\|right\|page-up\|page-down\|menu\|search\|volume-up\|volume-down` | On iOS, only home, enter, tab, space and delete: an iPhone has no other keys. (required) |

It also takes these [shared options](#shared-options): `--wait-still`, `--wait-text`, `--wait-label`, `--wait-id`, `--wait-timeout`, `--app`, `--device`.

## `measure`

Measure the colour runs along a row or a column, or where an element sits on the screen and in the safe area.

On an iOS simulator with no probe, it takes the whole screen as the safe area (`safeAreaSource: "none"`).

It changes nothing on the device.

```sh
loupe measure [options]
```

| Option | Description |
| --- | --- |
| `--row <number>` | Measure the colour runs along this row of a new screenshot: y in dp, from the top-left corner. |
| `--column <number>` | Measure the colour runs along this column of a new screenshot: x in dp, from the top-left corner. |
| `--text <string>` | Measure the element with this text: the whole text, not a part. |
| `--label <string>` | Measure the element with this accessibility label (content-desc on Android). |
| `--id <string>` | Measure the element with this id: the resource-id on Android, or the part after ":id/". |
| `--tolerance <number>` | For a row or a column: a pixel stays in the run while no colour channel differs from the run's first pixel by more than this (0–255). 8 by default. |
| `--min-length <number>` | For a row or a column, in dp: two or more runs in a row that are each shorter than this become one run with no colour, for example text. 1 by default; 0 keeps each run. |

It also takes these [shared options](#shared-options): `--app`, `--device`.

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

It also takes these [shared options](#shared-options): `--wait-still`, `--wait-text`, `--wait-label`, `--wait-id`, `--wait-timeout`, `--device`.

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

It also takes these [shared options](#shared-options): `--x`, `--y`, `--text`, `--label`, `--hint`, `--id`, `--wait-still`, `--wait-text`, `--wait-label`, `--wait-id`, `--wait-timeout`, `--app`, `--device`.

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

It also takes these [shared options](#shared-options): `--timeout`, `--device`.

## `rotate`

Turn the screen, and wait until it has turned.

```sh
loupe rotate <to> [options]
```

| Option | Description |
| --- | --- |
| `--to portrait\|landscape-left\|landscape-right` | landscape-left: the device is turned to the left (counter-clockwise), so its top edge is on the left. landscape-right is the other way. (required) |
| `--timeout <number>` | Milliseconds to wait for the screen to turn. (default: 5000) |

It also takes these [shared options](#shared-options): `--app`, `--device`.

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

It also takes these [shared options](#shared-options): `--port`, `--timeout`, `--device`.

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
| `--scale <number>` | Scale the image down by this factor, for example 0.5 for half the width and half the height. A smaller file costs fewer tokens. |

It also takes these [shared options](#shared-options): `--app`, `--device`.

## `scroll-to`

Scroll until the element with a text, label, hint or id is in view, and give its frame.

In view means above the keyboard when one shows, and clear of the browser's bars with Chrome or Safari in front.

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
| `--in <string>` | The id of the scroll view to drag. By default, the innermost scroll view on the screen that scrolls along the direction; the largest one when there are more. |

It also takes these [shared options](#shared-options): `--app`, `--device`.

## `sweep`

Open each link in each orientation, theme and direction, check each screen, and write a report, the screenshots and a contact sheet for each variant.

It takes the pages of a web build too: each page's probe shows the path of its link, and each screenshot holds the page only. [Check many screens](sweep.md) says how it waits for each screen.

```sh
loupe sweep [options]
```

| Option | Description |
| --- | --- |
| `--url <string>` | A link to open and check: a deep link or a web page. Give it once for each screen. (required, can repeat) |
| `--orientation <string>` | The orientations to check, as a comma list of portrait, landscape-left, portrait-upside-down, landscape-right. Left out: only the one that the device has, and loupe turns nothing. |
| `--theme <string>` | The themes to check, as a comma list of light, dark. Left out: only the one that the device has, and loupe sets nothing. |
| `--rules <string>` | The rules to run on each screen, as a comma list. Each one by default: inset, overflow, centred, touch-target. |
| `--out <string>` | The folder for report.json, the screenshots (\<variant>/\<number>.png) and the contact sheets (\<variant>.png). Files that are there are replaced. (default: "loupe-sweep") |
| `--scroll` | Also scroll each screen down once, by 60 % of its largest vertical scroll view, and check it again: \<variant>/\<number>-scrolled.png and \<variant>-scrolled.png. Then loupe scrolls back to the top. |
| `--direction <string>` | The layout directions to check, as a comma list of ltr, rtl. It needs app. For an app in Expo Go (app host.exp.exponent, or host.exp.Exponent on iOS), loupe sets each one in app.json as expo-rtl does, opens the app again, and puts app.json back at the end. For another app, loupe sets React Native's forceRTL flag as rtl does, starts the app again, and removes the flag at the end; on Android that needs a debug build. Left out: only the direction that the app has. |
| `--port <number>` | The port of Metro on this machine, for direction: in Expo Go the port of npx expo start; for another app on Android, loupe gives it to the device with adb reverse when the app starts again. 8081 by default. |
| `--reload-every <number>` | Stop the app before each N-th link that the sweep opens, over all the variants, so the link starts it again: stacked screens slow an app down. After a restart, loupe waits up to 120 s until the app's probe shows the route of the link, when the probe gives its route. Needs app. Left out: no restart. |
| `--wait-timeout <number>` | How long each screen can take after its link opens, in ms: to show the route of the link when the app's probe gives its route, else to change, then to keep still. Each wait gets this time. 10000 by default. |
| `--app <string>` | The package of the app under test. Then only that app opens the links, and when a link's route doesn't come while the probe still shows the route from before the link, loupe stops the app and opens the link again. A real device needs it. |

It also takes these [shared options](#shared-options): `--device`.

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

It also takes these [shared options](#shared-options): `--wait-still`, `--wait-text`, `--wait-label`, `--wait-id`, `--wait-timeout`, `--app`, `--device`.

## `tap`

Tap one point of the screen, or the element with a text, label, hint or id.

The hint is the placeholder of an empty field, as on a web page.

```sh
loupe tap [x] [y] [options]
```

It takes these [shared options](#shared-options): `--x`, `--y`, `--text`, `--label`, `--hint`, `--id`, `--wait-still`, `--wait-text`, `--wait-label`, `--wait-id`, `--wait-timeout`, `--app`, `--device`.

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

It also takes these [shared options](#shared-options): `--wait-still`, `--wait-text`, `--wait-label`, `--wait-id`, `--wait-timeout`, `--app`, `--device`.

## `type`

Type text into the field that has the focus.

On an iOS simulator, loupe reads the field after it types, and gives `timeout` when the text didn't reach it.

```sh
loupe type <text> [options]
```

| Option | Description |
| --- | --- |
| `--text <string>` | The text to type. On Android, printable ASCII only; on iOS, any text. Press Enter with the key command. (required) |

It also takes these [shared options](#shared-options): `--wait-still`, `--wait-text`, `--wait-label`, `--wait-id`, `--wait-timeout`, `--app`, `--device`.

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

It also takes these [shared options](#shared-options): `--app`, `--device`.

## `version`

Print the loupe version and the host it runs on.

It changes nothing on the device.

```sh
loupe version [options]
```

It has no options of its own.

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

It also takes these [shared options](#shared-options): `--app`, `--device`.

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
| `--timeout <number>` | How long to wait at most, in ms, for the manifest, then for the bundle. 300000 by default: a cold bundle of a large app can take minutes. |

It also takes these [shared options](#shared-options): `--device`.
