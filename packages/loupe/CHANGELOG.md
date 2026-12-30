# Changelog

All notable changes to `@rootnative/loupe` are in this file. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/). Versions follow modified semver: a breaking change bumps the middle digit (`0.1.0`), and fixes and additions bump the last digit (`0.0.2`).

## [Unreleased]

## [0.1.6] - 2026-12-31

### Added

- `sweep --wait-id 2=station-list`: the element that a link must show before its check, by the number of the link in the list. `--wait-text` and `--wait-label` name it by its text or its accessibility label. A screen that waits for its data behind a still skeleton keeps still, so a sweep checked the skeleton and passed it. With the option, loupe checks the screen only when the element is on it. When the element doesn't come in `--wait-timeout`, the screen fails with `timeout`, and gets no check. Links with no such option wait as before.
- The option `fileOnly` on `ui` and `screenshot`, for a file that a script or `check` reads. With it, `ui` writes the tree to `out` and gives only the number of nodes, `nodeCount`, in its result. Before, `out` gave the whole tree in the result too, about 50 KB for a long page. Over MCP, `screenshot` gives the file with no image. A call with no `fileOnly` gives the same result as before.
- `measure` with `--from` and `--to`: the runs of only a part of a row or a column. Before, it gave the whole line, about 100 runs for a column through a page with photos.
- `measure` gives the ink of an element with `--ink`, or of a part of the screen with `--box 16,60,40,40`: the smallest frame that holds the pixels which differ from the background, in dp. The frame of a text holds its whole line, and the frame of an icon holds its padding, so frames don't show if an icon and a title line up. Before, an agent had to read the pixels of a screenshot with its own script.

### Fixed

- On Android, `inset` passed an element that rests under the bottom bar at the end of a page that scrolls, such as a Save button with no padding below it. Inside a scroll view, the rule leaves out the bottom edge, because content scrolls under the bar, but at the end no scroll brings the element out. The rule already counted that edge on iOS. The Android tree gives no scroll position, so loupe now takes the end from the probe of this version, in the New Architecture. `ui` shows it as `scrolledToEnd`. A screen that passed before can now fail at the end of its page.
- iOS: `check` and `sweep` could pass a screen that an alert or the passcode sheet of iOS covers, because the rules read the tree of the app under it. `check` now gives `app_not_in_front` with the name of the alert and its buttons, as for a permission dialog on Android. `sweep` fails that screen with the same code, keeps its screenshot, and goes on. `measure` gives the same error for the colours of a line and for the ink, because an alert dims the app.
- `inset` failed an open modal drawer, or a side sheet, whose panel has a label. Such a panel goes from the top edge to the bottom edge of the screen on purpose, and pads its content by the insets. A view with only a label that holds other elements now doesn't count at an edge of the screen that it touches. The elements in it still count, and so does a view with nothing in it, with a text, or with a touch.
- On iOS, `inset` failed each screen with the on-screen keyboard open. The keys Emoji and Dictate reach into the bottom inset, and in landscape the keys at both ends reach into the side insets. The rules now leave out the keyboard and its bar of suggestions. They still check the app, and a toolbar of the app over the keys.
- `touch-target` failed a control that a scroll brought to the screen, such as a switch of 32 dp whose `hitSlop` makes it large enough. The probe didn't report the views outside the window, and it doesn't read them again after a scroll. The rule now takes the `hitSlop` of such a view when its name and its size match. On iOS, the rule also checks a tab or a `Pressable` with no role that a scroll brought in: before, it passed them with no check. This needs the probe of this version.
- iOS: a permission alert, such as the one for the location, could only get a no. Its buttons aren't in the tree of the app, so `tap` by name didn't find them. A `tap` by point on "Allow While Using App", and any swipe, made iOS refuse the permission, with no error. Now `tap`, `double-tap` and `hold` find the buttons of an alert of iOS by their label, and touch them, also by point. `ui` names the alert and its buttons in `warnings`. While the alert covers the app, `swipe`, `drag`, `scroll-to`, and a touch or a text for the app under it give `app_not_in_front`, and the permission stays open.
- iOS: with an app in landscape, `dismiss` tapped beside the button of an alert of iOS, and gave `timeout`. The answer to the question of iOS "Open in …?" had the same fault. iOS gives the alert in portrait there, so loupe now turns its frames to the screen.
- iOS: the passcode sheet of an app that asks for Face ID or the passcode stopped a test. `type` found no field on it, and `dismiss` said that nothing was open. `type` and `key` now go to its field, and a simulator with no passcode takes any text. `dismiss` closes it, with the layer `passcode-sheet` and the way `cancel-key`, and the app gets a cancel.
- iOS: `type` could write only the first character of a text, or a few of them, and still give a success. The first keyboard after a new start of an app takes one key, then can drop the others. loupe now sends the first character alone and then the rest, and all of them arrive. It also reads the field until it holds the text. When only a part is there, `type` gives a warning with what the field holds, or the number of characters of a password field. Before, any change of the field counted as a success.
- `expo-open`, `expo-reload` and the other commands that open an app in Expo Go took Expo Go's error page for the app when the app has no probe, and gave a success. When loupe knew that the app has the probe, or when the page showed no text, they waited their whole time. Now they stop Expo Go and open the link once more, and when the page comes back, they give `tool_failed` with its text. For an error that a new try can't pass, such as an app that needs another version of Expo Go, they give it at once.
- On Android, Gboard can show only a small floating toolbar in place of the keyboard, for example when the emulator has a hardware keyboard. loupe gave no warning, so a check for the screen with a keyboard could pass on a screen without one. Now `tap` with a wait and `check` warn, and say how to get the keyboard back. Android gives the same state for the toolbar and for the keyboard, so loupe tells them apart by their height.
- An iOS command could fail with `internal` and "loupe can't find its package folder" while the MCP server ran, when its disk didn't answer for a moment. loupe now finds its folder when it starts, and keeps it. When the folder is really gone, for example after a clean-up of npm's cache, the error is `tool_missing` with the path and what to do. Before, the iOS runner then told you to install loupe from npm.

## [0.1.5] - 2026-12-30

### Added

- MCP server: a note when two agents use one device. Each agent then changes the screen of the other, such as the app in front or the orientation, and a check could pass or fail on the wrong screen with no sign of it. A server now records its last call on each device. When another server that still runs used the device of a call in the last 10 minutes, the result has an extra text block with the process of that server, its last command and the time since then. The call still runs. The CLI gives no such note. A later release will refuse such a call with an error, in place of the note: that will be a breaking change.
- The command `text-size`. It sets the text size of the system as a scale, where 1 is the default and 2 is two times as large, and with no scale it reads the size. On an iOS simulator it takes the size of iOS that is the nearest, and on Android it writes the font scale. The result gives the size before, to put back at the end. A large text size shows the texts that a fixed height cuts and the figures that break: `truncated` warns of them. On Android, the system starts the screen of the app again for a new font scale, and Expo Go then shows an empty screen: start the app again with `reload` or `expo-reload` after each change.
- `sweep --text-size 1,2` checks each screen at each text size, as scales where 1 is the default of the system. The name of such a variant ends in the size, for example `portrait-light-text-2`, and each screen and variant of the report has `textScale`, the scale that the device had. loupe puts the text size back at the end. A sweep with no `--text-size` is the same as before. On Android, give `--app`: loupe then starts the app again after each change of the size.
- The option `adbPort` on each command that names a device, and on `devices`: the port of adb's server for that call. When the adb server on the usual port hangs, start a second one on another port and give its port. Before, an MCP server could move to it only through `ANDROID_ADB_SERVER_PORT` in its `env` and a reconnect.
- `insets` gives `keyboard`: the frame of the on-screen keyboard, in dp, when it shows. On iOS it holds the bar of suggestions over the keys. Compare its `y` with the bottom of a view that must stay above the keyboard, such as a sheet or a Save button. Before, an agent had to find the top of the keyboard by its colour in a screenshot.
- The command `runner`, for loupe's runner on an iOS simulator. `runner start` starts it ahead of a test and waits until it's ready, so the first call of the test doesn't pay the start. `runner stop` ends it: run it before you shut the simulator down, because a runner that still runs can boot the simulator again. It returns when the runner's process is gone. Before, the only way was to find the runner's process and stop it by hand. `devices` shows `runner` (`starting` or `ready`) for each simulator that has one. On an Android device, both actions change nothing.
- `truncated` also finds a text that the screen cuts at the top or the bottom of a line, with no "…": the box of the text is lower than its line, or a view around it clips it. It happens most at a large text size, and no rule saw it. In the screenshot, the ink of such a text reaches the edge of its box and stops there. As for a "…", it's a warning by default, and a finding when you name `truncated` in `--rules`. A text that runs out of a view which doesn't clip it doesn't count. loupe leaves out a text that its scroll view shows only in part, a text that another named element covers, and a web page.
- `truncated` also finds a text with no space in it that the screen breaks into two lines or more, such as a figure with its last digit on the next line. The tree gives such a text whole, so each rule passed it. It's a warning by default, because a long word can break on purpose, and a finding when you name `truncated` in `--rules`. A figure inside a sentence isn't found.

### Fixed

- `centred` failed the start-aligned texts of a card beside a navigation rail, or beside another card: it took the rail item as the element on the left, and the whole screen as the container. A text now doesn't count when the text right above or below it, within 24 dp, starts or ends at the same edge and has another centre: the two are lines of one column, aligned to that edge. Two lines with one centre still count. Name a text with `--centred` to check it in each case.

## [0.1.4] - 2026-12-30

### Added

- The rule `truncated`, in `check` and `sweep`: a text that the screen cuts with a "…", because of its `numberOfLines` or of `text-overflow` on the web. The tree gives the whole text, so loupe finds the "…" in the screenshot, with no probe. By default the rule passes and gives a warning with each cut text, because an app can cut a text on purpose. Name it in `--rules` to make each one a finding.

### Fixed

- `tap`, `double-tap`, `hold` and `pinch` by name touched a sticky header when it covered the element, with no error. They now touch the part of the element that shows beside the header. When the header covers all of it, or leaves less than 8 dp, they give `element_not_found` and touch nothing: run `scroll-to`, then try again. loupe knows the header by its shape in one reading: a wide view with named content, at one edge of the scroll view, that takes at most half of it. When a screenshot shows the element, touch it by its point.
- `scroll-to` took an element as in view when a sticky header covered it before the first drag. It now drags until the element shows beside the header.
- `scroll-to` dragged to the end for an element on the other side, such as one above the screen with `direction` `down`, and its error didn't say so. The error now gives the place of the element and the direction to it.
- `scroll-to` dragged to the end for a `text` that only a label has, such as the text of a button on iOS, and its error named no close element. The error now lists the close ones, as the one of `tap` does. On Android, it also names such a label that a drag took off the screen.
- iOS: in both cases, `scroll-to` now fails with no more drags when the tree has the rest of the scroll view. In a virtual list that didn't render each row yet, in a native list and on a web page, it still drags to the end first.
- The close ones in an `element_not_found` start with the elements that have exactly the name.
- `tap`, `double-tap` and `hold` by name: when the wait after the touch ran out, the error said only that the touch ran, also when nothing on the screen changed. It now says when the tree is the same as before the touch, and to touch another part of the element by its point.
- iOS: a `tap` by name on a file or a folder in the icon view of the file picker did nothing, with no error, because only the icon takes the tap there. `tap`, `double-tap` and `hold` by name now go to the icon. In the Files app itself, they still go to the name, where a tap can start a rename.

## [0.1.3] - 2026-12-29

### Fixed

- `mirrored` passed when no element had the same id, label or text on both screens, for example when RTL shows a translation and the elements have no `testID`. It had compared nothing, and gave no sign of it. The rule now doesn't run then (`ran: false`), so the check fails, and a warning says what to do. A check that passed before can now fail.
- Android: a `sweep` with more than one orientation left auto-rotate off, also on a real phone. It now turns auto-rotate on again at the end when it was on before. `rotate` still leaves it off, because it locks the rotation: its help, the docs and the skill now say so, and how to turn it on again.
- `scroll-to` took an element as in view when a sticky header of its scroll view covered it, so a `tap` by name then touched the header. After a drag, loupe now finds a bar that stays at the edge while the content moves, and the element must show beside it. `scroll-to` drags on, or a short way back, until it does. When the bar still covers it at the end, the result is `element_not_found`. Only a drag shows such a bar: an element that is in the scroll view before the first drag still counts as in view.
- iOS, MCP server: after an update of loupe, a server that still ran the old code stopped a runner of the new version, for example the one of the CLI, and then refused to start its own. The simulator could shut down with it. The server now leaves that runner alone, and only says to reconnect.

## [0.1.2] - 2026-12-28

### Fixed

- Android: `dismiss` always tapped Wait in an "isn't responding" dialog. A process that hangs, such as System UI after a cold boot, gets its next dialog seconds later, so an agent could call `dismiss` again and again. When the dialog of the same process shows again within 10 minutes, `dismiss` now taps Close app on an emulator. The new `way` is `tap-close`, with the process in `label`. It never closes the app under test, so give `app`: without it, `dismiss` closes only System UI. When it taps Wait again, the result has a warning that says why. The CLI sees that a dialog shows again only in one call, so use `--all` there.
- iOS: `scroll-to`, `tap` and the waits took an element as on the screen when its scroll view hid it, but its frame was still on the screen: under a bottom bar or a top bar beside the scroll view. `scroll-to` then stopped too early, and a `tap` by name touched the bar, with no error. An element now counts only where its scroll view shows it, and a tap goes to the centre of that part. `scroll-to` drags on, and a `tap` gives `element_not_found` and names `scroll-to`. So a `waitText` that passed on a text under a bar can now give `timeout`.
- `scroll-to` made only one short drag for an element that the edge of its scroll view cuts, so a tall card could stay half under a bar. It now goes on until the whole element shows, or until one more short drag would push its other end out.
- iOS: `touch-target` never checked a tab, a radio button, a checkbox, a menu item or a `Pressable` with no role, and gave no sign of it. The iOS tree doesn't show that such an element takes a press. With the probe of this release, in the New Architecture, the rule now checks them. So a check that passed before can now give a finding for a real small target. When a selected element shows, such as a tab, and the probe doesn't give the presses, the rule has a warning.
- `inset` and `overflow` gave a false finding for an element in a turned view, such as a round button with a `rotate`: the UI tree gives it the box around it, which can reach past what shows. With the probe of this release, they now give a warning that names the box. `touch-target` could pass a turned element that is smaller than its box, and now warns about it.
- `touch-target` failed a text field whose input is small, also when a pressable around it takes the press and focuses it. With the probe of this release, in the New Architecture or on the web, loupe measures that pressable.
- `scroll-to` dragged the innermost scroll view on the screen, also when the element was outside it. On a page with a vertical carousel in it, `scroll-to` then dragged the carousel, and gave `element_not_found` while the page could still scroll. It now drags the scroll view that holds the element, and starts each drag beside the scroll views inside that one, where there is room. When the tree doesn't hold the element yet, it starts with the innermost scroll view, and goes on with the one around it at the end.

## [0.1.1] - 2026-12-22

### Fixed

- `rotate` on an iOS simulator returned as soon as the screen turned, but React Native lays the app out again a moment later, so a read right after it could give frames of the old layout. With the probe, `rotate` now waits up to 5 s until the probe gives the window of the new orientation. When the probe doesn't follow, the result has a warning in its new `warnings` field.
- MCP server: after loupe's code on disk changed, a call that needed a new iOS runner started it from the old code, and could wait 10 minutes for a runner that never answered. Each result named the old code only in a note under the error. The server now starts no new runner from old code: the call fails at once, and says to reconnect the server. A runner that already runs still works.
- Android: right after a boot, Android still starts the user, and until then it opens only a few system apps. `expo-open`, `expo-reload`, `open-url`, `reload` and `rtl` gave `no_handler` then, and told you to install Expo Go or the app, which was there. They now give `device_unavailable` with the state of the user. `devices` shows such a device as `booting`, with the user's state in `detail`.

## [0.1.0] - 2026-12-21

### Added

- An error after a call of 1 minute or more gives the time of the call, and the part of it that the start of the iOS runner took. An error after a long call, a `timeout` or a `not_idle` also names a busy computer, with its load average and its CPUs. A busy computer makes the devices, the iOS runner and Metro slow, so the error now shows that cause. On an iOS simulator, a runner start on a busy computer sends a progress note that says so at once.

### Changed

- Breaking: on an iOS simulator, the `timeout` of `expo-open`, `expo-reload`, `expo-rtl`, `reload` and `rtl` counts a new start of loupe's runner. When the start takes longer than `timeout`, the call gives `timeout`, and the start goes on. The next call waits for the same runner, and doesn't start a second one. The wait for the app gets what is left of `timeout`. Before, a start took up to 10 minutes on top of `timeout`, so a call with a `timeout` of 5 minutes could run for 11 minutes. To update: when one of these calls gives `timeout` with "The iOS runner still starts", call it again.

### Fixed

- On an iOS simulator, `expo-open`, `expo-reload`, `expo-rtl`, `reload` and `rtl` end at their `timeout`. A request to the runner that still runs then ends with `timeout`. Before, one request could run up to 2 minutes past it.

## [0.0.3] - 2026-12-16

### Added

- `llms.txt` in the package: a short guide to loupe for an LLM, with the setup, the rules for an agent, and a link to each command and each docs page.

### Changed

- When the iOS runner stops during a call, the error says that another loupe that starts its runner on the same simulator can cause it, and gives the runner's log. Two loupe installs, or one with two `LOUPE_STATE_DIR` folders, run the same runner app, so each start of a runner stops the other's.

### Fixed

- `expo-open` and `expo-reload` with no probe and a link to the root: a screen that keeps moving shows after about 20 s, with a warning that it didn't keep still. An example is the home screen of a new Expo app, whose glow runs for 4 minutes. Before, loupe opened the link again every 20 s until the animation ended. A link to another route still gives `not_idle`, because there a moving screen can be the wrong screen.
- `inset` on iOS: a native tab bar passes. UIKit draws the bar's own frame down to the screen edge, under the home indicator, so each app with a native tab bar failed on its first screen. Each item of the bar still counts.

## [0.0.2] - 2026-12-13

### Changed

- Each option has a help text, in `--help` and in the MCP input schema. Each field of a result has one in the MCP output schema, also a field inside another field.

### Fixed

- `tap`, `double-tap`, `hold` and `pinch` by text, label, hint or id: when one match takes a touch and holds each other match, such as a button and the text inside it, loupe touches that match. It gave `element_ambiguous` before. Matches side by side still give it.
- `wait`, and the wait after an action: when no element comes in time, the message quotes an error only when the last read failed. Before, it gave the error of an earlier read as the last read's, also when each read after it worked. So it could say that the app has no window while the app showed.
- `check` on Android, and the wait after `tap`: a warning when the keyboard fills the screen. An Android keyboard can use its full-screen mode in landscape, and then the app doesn't show. Before, the rules checked the hidden screen with no warning.
- `expo-open`, `reload` and `rtl` on an iOS simulator: loupe waits up to 120 s for the folder of the app, with a progress note every 10 s. Right after a cold boot on a busy Mac, `simctl` took more than the 30 s that loupe gave it, and `timeout` didn't change that limit.
- `expo-open`, `expo-reload` and `expo-rtl` with a route, for an app with no probe: a warning that loupe can't tell that the app shows the route. A cold start of Expo Go can drop the route and show the root. Before, the result had only `probe: false`.
- `warm`, `expo-warm`, `expo-open`, `expo-reload` and `expo-rtl`: when nothing answers on the port, loupe asks again for up to 20 s, with a progress note, so a Metro that is starting can answer. Before, it gave `no_server` at once and told the agent to ask the user. In `warm` and `expo-warm`, a `timeout` under 20 s makes the wait shorter.
- `element_not_found`: the close names come from the text, the label and the hint of each element (for an id, from the ids), each with its kind and its frame. When no name holds the whole value, loupe names the ones with a word that starts with the first word of the value. Before, a label that differed from the guess only in its marks gave no close name.

## [0.0.1] - 2026-12-12

The first stable version. loupe drives an emulator, a device, or a simulator, opens each screen of your React Native app, and measures it in dp (pt on iOS). Your agent then gives "pass" or "fail" with the numbers, not with a guess from a screenshot.

### Added

- **Android:** an emulator or a device with Android 11 (API level 30) or later.
- **The iOS simulator:** iOS 18.5 or later, on a Mac with Xcode 16.4 or later. Each command works there but `pinch` and `drag --shot`.
- **The web build of your app:** in Chrome on an Android emulator, and in Safari on an iOS simulator, on the web dev server.
- **Each kind of React Native app:** in Expo Go, in a development build, and a React Native CLI app.
- **The CLI**, `loupe`. It prints JSON through a pipe and text in a terminal. Exit codes: 0 passed, 1 failed, 2 a wrong command or option, 130 cancelled.
- **The MCP server**, `loupe mcp`. Each command is a tool, with the schemas of its input and its output. A sweep sends its progress, and a cancelled call stops at a safe point. `screenshot` and `sweep` also give their images in the result.
- **The skill**, `skills/loupe/SKILL.md`: the workflow, the rules, and what to do for each error. It tells your agent to ask you before it starts an emulator or opens an app. The MCP server serves it too.
- **`check`**, with five rules: `inset`, `overflow`, `centred`, `touch-target`, and `mirrored`. Each finding gives the element and its numbers in dp.
- **`sweep`**: it checks each link in each orientation, theme, and layout direction, and with `--scroll` once more after a scroll down. With the probe, it waits until the app shows the route of each link. With `--app`, it starts the app again on a link that the app dropped. It writes `report.json`, a screenshot of each screen, and a contact sheet of each variant. Then it puts the device back as it was.
- **Reads:** `screenshot`, `ui`, `insets`, `measure`, and `wait`. With Chrome or Safari in front, `screenshot` and `ui` give the web page alone, `insets` gives its safe area, and `check` checks it as if the page were the screen.
- **Touches:** `tap`, `double-tap`, `hold`, `swipe`, `drag`, `pinch`, `type`, `key`, and `scroll-to`. A touch aims at a point in dp, or at an element by its text, label, hint, or id. Each touch but `scroll-to` can then wait for a text or a still screen.
- **The device:** `devices`, `open-url`, `rotate`, `theme`, `background`, `foreground`, and `dismiss`. `dismiss` closes the keyboard, a dialog, a system sheet, the notification shade, or a menu or a sheet of your app.
- **The app:** `reload` starts it again on a route, `rtl` turns RTL on or off, and `warm` asks Metro for its bundle. In Expo Go, `expo-open` opens the app at a route, and `expo-reload`, `expo-rtl`, and `expo-warm` do what `reload`, `rtl`, and `warm` do, with no app id.
- **The probe:** when your app renders `<LoupeProbe />` from `@rootnative/loupe-probe`, loupe uses the app's own safe area, route, theme, and the `hitSlop` of each view.

[unreleased]: https://github.com/rootnative/loupe/compare/loupe@0.1.5...HEAD
[0.1.6]: https://github.com/rootnative/loupe/releases/tag/loupe@0.1.6
[0.1.5]: https://github.com/rootnative/loupe/releases/tag/loupe@0.1.5
[0.1.4]: https://github.com/rootnative/loupe/releases/tag/loupe@0.1.4
[0.1.3]: https://github.com/rootnative/loupe/releases/tag/loupe@0.1.3
[0.1.2]: https://github.com/rootnative/loupe/releases/tag/loupe@0.1.2
[0.1.1]: https://github.com/rootnative/loupe/releases/tag/loupe@0.1.1
[0.1.0]: https://github.com/rootnative/loupe/releases/tag/loupe@0.1.0
[0.0.3]: https://github.com/rootnative/loupe/releases/tag/loupe@0.0.3
[0.0.2]: https://github.com/rootnative/loupe/releases/tag/loupe@0.0.2
[0.0.1]: https://github.com/rootnative/loupe/releases/tag/loupe@0.0.1
