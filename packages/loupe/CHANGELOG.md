# Changelog

All notable changes to `@rootnative/loupe` are in this file. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/). Versions follow modified semver: a breaking change bumps the middle digit (`0.1.0`), and fixes and additions bump the last digit (`0.0.2`).

## [Unreleased]

### Added

- **The `sweep` result lists the screens that passed with a warning.** The result gave only the failed screens and the sweep's own warnings, so a warning about a screen that passed, such as "the screen didn't change after the link", was only in `report.json`. Now `warned` lists each screen that passed with a warning about the screen itself (its number, variant, link and warnings), and each failure also gives its screen's warnings. The warnings of each rule stay in the report.
- **The CLI prints the progress of a long command.** A sweep of 45 links wrote nothing for minutes, so neither a person nor an agent could see how far it was. Now each progress update of a command (`sweep` after each screen, the Expo commands at each step: the same updates as the MCP progress notes) prints one line to stderr, for example `loupe sweep: 3/45 portrait-light, link 3 of 45: passed`. In a terminal this is the default. With JSON, add the new global `--progress` flag: without it, stderr stays empty, so a script that captures stderr with stdout still gets JSON alone.
- **`theme` with no value also gives the app's theme.** When loupe can read the screen (with `--app` on an iOS simulator or a real device), it gives `appTheme`, the theme that the app's probe shows, sets `source` to `probe`, and warns when the app shows another theme than the setting. An app that keeps its own theme state can pass that theme to the probe's new `colorScheme` prop. A screen that loupe can't read now gives the setting alone, with a warning.

### Changed

- **`theme` gives `timeout` when the app doesn't show the theme.** When the app's probe kept the other colour scheme, `theme dark` ended with `ok` and only a warning, so a script went on and checked a light screen as a dark one. Now it gives `timeout`, and loupe first puts the setting back; the message says so. An app can keep one theme (for example `userInterfaceStyle` in Expo) or its own theme state. In `sweep`, the first link of each theme now checks the probe also when the setting is that theme already, and a theme that the app doesn't show gives each screen of that variant the error, with no check: the sweep goes on with the next variant.
- **`touch-target` adds the `hitSlop` that the probe reports.** The UI tree doesn't show a `hitSlop`, so a chip of 32 dp with a `hitSlop` of 8 dp failed. A probe from this release reports the `hitSlop` of each view with a `testID`, a label or text inside it, and loupe adds it to the size of the element with the same `testID`, label or text. When more views match, loupe takes the smallest `hitSlop` of each side. An element under the minimum with its known `hitSlop` is a finding, also from 40 dp, and its message gives both sizes. An element that no view matches works as before.
- **`touch-target` gives one warning line for each size.** A screen with many icon buttons of 40 dp gave one line for each button, so a real warning was hard to see. Now the elements of one size share a line, with the first 5 names and how many more: `7 elements are 40 × 40 dp: …`. One element of a size keeps its own line, as before.

### Fixed

- **`sweep` checks a screen with an animation that never stops.** A screen with a loading indicator never kept still, so the sweep gave it `timeout` and no check, while `check` alone read it. Now, when the app's probe showed the route of the link, loupe checks such a screen all the same, with a warning: an element can move between the reads of the check. With no probe route, nothing proves the screen, so it keeps `timeout`.
- **`expo-open` moves an app that a link leaves on another route.** A link to the root of an Expo Router app (`exp://…` or `exp://…/--/`) doesn't move the app when it is open on another route, so `expo-open /` opened the link again and again, then gave `timeout`. Now, when the app's probe still shows another route after one more open, loupe stops Expo Go and opens the link again, so the app starts on the route of the link, as in `expo-reload`. It does this once, and a warning says so. A `timeout` with the app on another route now names `expo-reload --route`, or, after the stop, says that the app can send the link to another route. Also, once the probe has shown, the open takes no screen with no probe for the app: after the stop, a splash screen comes first.
- **`sweep` waits until the app shows the route of each link.** It read the screen as soon as the screen kept still, so an app that was slow to change its route gave the check and the screenshot of the screen before, under the next link, with no warning. Now, when the app's probe gives its route, loupe reads the screen after each link until the probe shows the route of that link, for up to `waitTimeout`, and then waits until the screen keeps still. A screen whose route doesn't come gets `timeout`, and no check. So does a screen whose checked tree shows another route. Each screen in the report, and each failure in the result, has `route`: the route that the probe showed. When a screen shows no probe with a route, or loupe can't tell the route of a link (it knows the route of an Expo Go link), a warning names those links.
- **`sweep` waits until the screen changes after a link when no probe route proves the screen.** That is an app with no probe route, or a link whose route loupe can't tell. loupe takes a screenshot before the link. After the link, it waits until the screen differs from that screenshot, for up to `waitTimeout`, and then until the screen keeps still. A screen that didn't change gets a warning: its check can be of the screen of the link before. A cold open, and the same link again, skip this wait.
- **`sweep` no longer checks a splash screen or a blank screen after a restart.** With `--reload-every`, the open after a restart took a screen with content, such as the app's splash screen, for the app, and its check passed with no warning. Now, when the app showed a probe with a route before, loupe waits after a restart until the probe shows the route of the link, for up to 2 minutes, not `waitTimeout`. In Expo Go it opens the link again when the app isn't there 20 s after an open. On an iOS simulator, a cold open in Expo Go also reads the app's name from Metro, so Expo Go's blank screen with only that name isn't the app, as in `expo-reload`. A route that doesn't come in time gives `timeout`.
- **`inset` and `overflow` no longer fail for a row that its scroll view hides, on an iOS simulator.** XCUITest gives the whole frame of each row, also of a row past the end of its scroll view, so a row that the screen didn't show reached "into the bottom inset", or was "cut at the bottom edge of the screen". Now each rule looks only at the part of an element that shows: on the screen, and inside each scroll view around it. An element with no part that shows isn't checked. Also, loupe took a vertical scroll view with one element past a side for a horizontal one, so the bottom inset counted for its rows. Now a scroll view on iOS is horizontal only when its content goes further past its sides than past its top or bottom.
- **`centred` no longer fails for a caption under one item of a row.** In a row of items that starts at the left, each with its caption below it, the middle caption sat between the caption on its left and the item on its right, so the rule took it for a title and gave it the centre of the whole row. Now a text whose ink is centred on an element right above or below it (within 24 dp, pt on iOS) is that element's caption, and the rule leaves it out. A text above or below another text still counts, so a title and a subtitle off the centre together still fail.

## [0.0.0-alpha.4] - 2026-11-30

loupe drives the iOS simulator on a Mac. Each command works there but `pinch` and `drag --shot`, and the Expo helpers open your app in Expo Go there too.

### Added

- **`screenshot` works on an iOS simulator.** The first call for a simulator starts loupe's test runner on it with `xcodebuild`, which takes from 10 seconds to more than 5 minutes on a busy Mac. loupe waits up to 10 minutes for it. The runner stays after the command, so the next call is fast. It stops by itself after 10 minutes with no call, and when the simulator stops. The image is upright in each orientation, and the JSON has the size of the screen in pt. On a simulator, `screenshot` needs `app`: the bundle id of the app in front, or `com.apple.springboard` for the home screen. loupe reads the orientation of the screen from that app, so the image is upright also when the app keeps its own orientation on a turned simulator. loupe takes the screenshot only while that app is in front.
- **`rotate` works on an iOS simulator**, with `app`. loupe turns the simulator, and waits until the app in front has turned. An app that keeps its own orientation gives `orientation_locked`, and loupe turns the simulator back. The home screen of an iPhone stays in portrait, so it gives `orientation_locked` in landscape.
- **`ui` works on an iOS simulator**, with `app`. It gives the windows of the app, with frames in pt: an alert and the share sheet are in them. A static text has its words in `text`, and the testID of a view is its `id`. Buttons, cells, switches and fields are `clickable`, but a touchable view with no role isn't: the iOS tree doesn't tell. The probe's report is in `probe`, as on Android.
- **`insets` works on an iOS simulator**, with `app`, and reads the safe area only from the app's probe: iOS gives loupe no system numbers. With no probe, or a probe with no SafeAreaProvider above it, it gives `unsupported`.
- **`wait` works on an iOS simulator**, with `app`: `--text`, `--label` and `--id` read the iOS tree, and `--still` compares the whole screen (the clock in the status bar ticks once a minute, which costs one more screenshot).
- **`tap` works on an iOS simulator**, with `app`: at a point in pt, or on the element with a text, label or id, with `--wait-text` and `--wait-still`. XCUITest makes the touch on the simulator, so it never moves the pointer of your Mac or reaches another window, and `tap` returns after the app has taken it.
- **`double-tap` and `hold` work on an iOS simulator**, with `app`, as `tap` does. XCUITest makes the double-tap with the system's time between the taps, so `gap` is left out on iOS.
- **`swipe` and `drag` work on an iOS simulator**, with `app`. XCUITest moves at one speed, so loupe gives it the speed that takes `duration`, and presses for 50 ms at least before a move. `drag --shot` gives `unsupported` on iOS for now: XCUITest runs the whole drag as one call. On iOS a list can still fling after `--hold-end`.
- **`type` and `key` work on an iOS simulator**, with `app`. `type` takes any text there, into the field that has the keyboard focus; with none, it gives `element_not_found`. `key` presses the keys that an iPhone has: home, enter, tab, space and delete. The others, `back` among them, give `unsupported` with the reason.
- **`open-url`, `background` and `foreground` work on an iOS simulator**, with `app`. `open-url` opens the link with `simctl openurl`, waits until that app is in front, and answers the "Open in …?" of iOS with Open, only when it names that app; the JSON gives the question as `alert`. `background` sends the app away with the home button. `foreground`, and `background --for`, bring it back as it was, as the app switcher does (`way: "activate"`).
- **`theme` works on an iOS simulator**: with no theme it reads the appearance (`simctl ui … appearance`), and with `app` it sets light or dark, reads it back, and waits until the app's probe shows it, as on Android.
- **`dismiss` works on an iOS simulator**, with `app`. It closes, from the top, an alert of iOS over the app (layer `system-alert`, for example the "Open in …?" of a link or a permission), an alert of the app, and the share sheet, each with a tap (`tap-button`, or `tap-outside` above a sheet with no Close button). It taps only a button that cancels: Cancel, Close, Not Now, Don’t Allow, or the only button; an alert with none, and the keyboard, end the call as `next`, with the reason in `warnings`.
- **`scroll-to` works on an iOS simulator**, with `app`. An iOS list keeps the speed of a touch through a hold and flings at the lift, so on iOS each drag is slow (800 ms), and loupe reads until the list keeps still before it looks for the element.
- **`check` works on an iOS simulator**, with `app`, with each rule. `touch-target` asks 44 × 44 pt there, as Apple does, and the messages give pt. `inset` runs only with the probe: with none, the check says `safeAreaSource: "none"`, and `inset` gives a warning and no findings. The rules leave out Expo Go's gear and the scroll bars of the iOS tree. XCUITest gives the whole frame of an element, also past the screen edge, so `overflow` measures only the part on the screen. The iOS tree doesn't say which way a scroll view scrolls, so loupe takes one whose content goes past its left or right side as horizontal, as a carousel.
- **`measure` works on an iOS simulator**, with `app`: the colour runs of a row or a column of the upright screenshot, and where an element sits. The safe area comes from the probe; with none, `safeAreaSource` is `none`, the safe area is the whole screen, and a warning says so.
- **`sweep` works on an iOS simulator**, with `app`: each link in each orientation and theme, checked, with its screenshot and the contact sheets, and with `--scroll` and `--reload-every`. With `--direction`, for your app in Expo Go (`app host.exp.Exponent`), it sets each direction in app.json as on Android. At the end it puts the device orientation, the appearance and the direction back.
- **`expo-open`, `expo-reload` and `expo-rtl` work on an iOS simulator.** The simulator reaches Metro on your Mac with no port forward. loupe answers the "Open in “Expo Go”?" of iOS with Open, closes Expo Go's developer menu, and waits until the app shows, as on Android. After a stop, Expo Go on iOS can keep "Opening project..." or a blank screen until the link comes again, so loupe opens it again after 20 s. After `expo-reload` and `expo-rtl` of an app with the probe, loupe waits for the probe. An app with no probe whose screen never keeps still gives `not_idle`. `expo-reload` stops Expo Go with `simctl terminate`. On iOS the JSON has no `launchState`. With no Expo Go on the simulator, they give `no_handler`: press "i" in `npx expo start`, and the Expo CLI installs it.
- **`background` and `foreground` on iOS read the home screen first.** XCUITest can still say for many seconds that an app runs in front after it left, so while the home screen shows, loupe takes no app as in front. When the app is still in front 3 s after the home press, `background` presses home once more.
- `pinch` stays on Android emulators. On an iOS simulator it gives `unsupported` with the reason: XCUITest pinches an element around its own centre, so it can't take the point, the span, the angle and the turn of a loupe pinch.
- `rotate` takes `app` on Android too. With it, loupe rotates only while that app is in front.
- The runner listens on 127.0.0.1 only, and takes only requests with a token that loupe makes at each start. loupe keeps the port and the token, and the log of `xcodebuild`, in `~/Library/Caches/loupe`.

### Changed

- In the JSON of `double-tap`, `gap` is optional, and in the JSON of `drag`, `moveTime` is optional: iOS leaves them out.
- In the JSON of `insets`, `systemBars`, `cutout` and `cutoutRects` are optional: iOS leaves them out. Android gives them as before.
- In the JSON of `check` and of `measure`, `safeAreaSource` can be `none`: an iOS screen with no probe.
- `CommandContext` has `spawnDetached`, which starts a tool that stays after the command. `createContext()` sets it. A context that you build by hand needs it.

### Fixed

- `background --for` waits the whole time before it brings the app back. A timer could end 1 ms early, and `away` was then 1 ms short of `for`.
- On a busy Mac, `simctl list` can take more than 30 seconds right after a simulator boots. loupe stopped it then, so `devices` gave a warning in place of the simulators, and `device` didn't find a simulator. loupe now gives it 2 minutes.

## [0.0.0-alpha.3] - 2026-11-28

The first step to iOS: on a Mac, `devices` lists the iOS simulators, and `device` takes one. loupe doesn't drive a simulator yet.

### Added

- **`devices` lists the iOS simulators** on a Mac, after the Android devices: each simulator that Xcode can start, with `platform: "ios"`, `kind: "simulator"`, its `udid`, its `name`, and its runtime in `os` (for example `iOS 18.6`). A simulator that runs is `ready`, and the others are `stopped`. loupe doesn't drive a simulator yet. On a Mac with no Xcode, or with no Android SDK, `devices` gives the other list and a warning. On Linux and Windows it asks only the Android tools, as before.
- **`device` takes an iOS simulator** on a Mac: its UDID, or its name when one simulator with that name runs. With no `device`, loupe takes the only ready device of both platforms, and `device_ambiguous` lists the devices of both. Each command that works on a device gives `unsupported` on a simulator for now, and says how to choose an Android device. `ANDROID_SERIAL` still chooses the Android device.

### Changed

- The table of `devices` has the columns `Id` and `OS` in place of `Serial` and `API`, and an Android device shows `API 34` there. The JSON of an Android device doesn't change.
- `CommandContext` has `hostPlatform`, the system of the machine. `createContext()` sets it. A context that you build by hand needs it.
- On a Mac where an iOS simulator runs and an Android device is ready, a command with no `device` now gives `device_ambiguous`. Give `device`, or set `ANDROID_SERIAL`.
- The package holds the test runner for the iOS simulator in `dist/ios-runner` (0.8 MB), built for Apple silicon and Intel Macs. No command starts it yet.

## [0.0.0-alpha.2] - 2026-11-25

The Expo helpers: loupe warms, opens, and restarts your app in Expo Go, and switches it to RTL and back.

### Added

- **`expo-warm`**: it asks Metro (`npx expo start`) for the manifest of your app and its launch bundle, as Expo Go does on its first open. Then the first open doesn't wait for a cold bundle. It gives the SDK version and the folder of the app, and the time, the size, and the SHA-256 of the bundle: after an edit, the same hash means that Metro didn't see the edit. It asks Metro on 127.0.0.1 only.
- **`expo-open`**: it opens your app in Expo Go at a route, through `adb reverse` of the port of Metro. It warms the bundle first, closes Expo Go's onboarding sheet and developer menu, opens the link again when Expo Go loses it, and waits until the app shows: on the route when your app has the probe. With no probe, it waits until the screen has text, a label or a touch and keeps still, then reads it once more, so a loading screen or a sheet that comes a moment later isn't taken for your app. It warns when Expo Go isn't for the SDK of your app, and with no Expo Go it says how to install it. When Expo Go's screen never keeps still for uiautomator (an animation that never stops, or a long one), it gives `not_idle` with what to do.
- **`expo-reload`**: it stops Expo Go and opens your app again, so its JavaScript starts again in a new process. It opens the route that the probe shows before the stop, or the route that you give, else the root. It warms the bundle first, so it stops nothing when Metro doesn't run. After the stop, it waits until the process of Expo Go is gone, then opens the link. It warns when Android didn't start Expo Go cold.
- **`expo-rtl`**: `expo-rtl on` writes `supportsRTL` and `forcesRTL` in the `extra` of your app.json, and opens your app again in RTL, as `expo-reload` does. It keeps app.json as it was in `.expo/loupe-rtl.json`, and `expo-rtl off` puts it back byte for byte. It finds app.json through the manifest of Metro, waits until the manifest has the change, and waits until the probe shows the direction. When the manifest doesn't get the change (an `app.config.js` that replaces `extra`), it puts app.json back and says why. A project with no app.json gets `unsupported`, with the two lines to add.
- **`direction` and `reopens`** in the output of `expo-open`, `expo-reload` and `expo-rtl`: the layout direction that the probe shows, and what loupe saw before each time that it opened the link again.
- **`sweep --reload-every <n>`**: it stops the app before each n-th link that the sweep opens, over all the variants, and the link starts it again, so stacked screens don't slow the app down. In Expo Go, loupe then waits until the app shows the route of the link, as `expo-open` does. It needs `--app`. Each screen in the report has `reloaded`.
- **`sweep --direction ltr,rtl`**: in Expo Go, it checks each screen in each layout direction. loupe sets each direction once, before its variants, in your app.json, as `expo-rtl` does, opens the app again, and waits until the probe shows that direction. At the end it puts app.json back byte for byte and opens the app again in its direction. Each variant has `direction`, and its name ends with it: `portrait-light-rtl`. `--port` gives the port of Metro.
- **The error code `no_server`**: nothing answers on the port of Metro, or the server there isn't Metro.

### Fixed

- `scroll-to` and `sweep --scroll` leave out Expo Go's own overlay when they compare what a scroll view shows. A fresh Expo Go shows a "Tools" label for a few seconds. loupe took the change of that label for a change of the list: `sweep --scroll` warned that the list didn't show its top again, and a scroll that didn't move could count as one.
- `dismiss` sends Back or Escape only when the input focus is on the layer that it closes. On a busy device, Android moves the input focus a moment after the window focus. A Back right after the notification shade closed could reach the shade, and the share sheet under it stayed open. When the input focus doesn't arrive within the limit, `dismiss` gives `timeout` and sends no key.

## [0.0.0-alpha.1] - 2026-11-24

loupe drives an Android emulator or device, measures each screen of your app in dp, and gives your agent "pass" or "fail" with the numbers. It works on Android 11 (API level 30) and later.

### Added

- **The CLI**, `loupe`. It prints JSON through a pipe and text in a terminal. Exit codes: 0 passed, 1 failed, 2 a wrong command or flag, 130 cancelled.
- **The MCP server**, `loupe mcp`. Each command is a tool, with the schemas of its input and its output. A sweep sends its progress, and a cancelled call stops at a safe point. `screenshot` and `sweep` also give their images in the result.
- **The skill**, `skills/loupe/SKILL.md`: the workflow, the rules, and what to do for each error. It tells your agent to ask you before it starts an emulator or opens an app. The MCP server serves it too.
- **`check`**, with five rules: `inset`, `overflow`, `centred`, `touch-target`, and `mirrored`. Each finding gives the element and its numbers in dp.
- **`sweep`**: it checks each link in each orientation and theme, and with `scroll` once more after a scroll down. It writes `report.json`, a screenshot of each screen, and a contact sheet of each variant. Then it puts the orientation and the theme back.
- **Reads:** `screenshot` (upright, with a crop and a scale), `ui` (the accessibility tree, with frames in dp), `insets` (the system bars, the cutout, and the safe area), `measure` (the colour runs along a row or a column, and where an element sits), and `wait`.
- **Touches:** `tap`, `double-tap`, `hold`, `swipe`, `drag`, `pinch`, `type`, `key`, and `scroll-to`. `tap`, `double-tap`, `hold`, and `pinch` aim at a point in dp, or at an element by its text, label, or id. Each touch but `scroll-to` can then wait for a text or a still screen.
- **The device:** `devices`, `open-url`, `rotate`, `theme`, `background`, `foreground`, and `dismiss`. `dismiss` closes a system sheet, a dialog, the keyboard, or an overlay of your app.
- **The probe:** when your app renders `<LoupeProbe />` from `@rootnative/loupe-probe`, `insets` and the rules use the app's own safe area.

[unreleased]: https://github.com/rootnative/loupe/compare/loupe@0.0.0-alpha.4...HEAD
[0.0.0-alpha.4]: https://github.com/rootnative/loupe/releases/tag/loupe@0.0.0-alpha.4
[0.0.0-alpha.3]: https://github.com/rootnative/loupe/releases/tag/loupe@0.0.0-alpha.3
[0.0.0-alpha.2]: https://github.com/rootnative/loupe/releases/tag/loupe@0.0.0-alpha.2
[0.0.0-alpha.1]: https://github.com/rootnative/loupe/releases/tag/loupe@0.0.0-alpha.1
