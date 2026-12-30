---
name: loupe
description: Check the layout of a mobile app on an Android emulator or device, or an iOS simulator, with the loupe tools, and get numbers in dp (pt on iOS), not guesses from a screenshot. Use it when you check or fix how a screen looks in portrait or landscape, light or dark, LTR or RTL, near the system bars, the cutout, or the screen edges.
---

# loupe

loupe drives an Android emulator or device, or an iOS simulator, and
measures each screen of your app. It gives you exact numbers: element
frames, safe areas, cutouts, and edges. Use them to say "pass" or "fail"
with evidence.

Each loupe tool gives JSON. Each input field has a description in the tool's
schema, so this skill doesn't repeat them. loupe works on Android 11
(API level 30) and later, and on an iOS simulator with iOS 18.5 and later.
It doesn't drive an iPhone.

## Ask the user first

- Ask before you start an emulator or a simulator. Don't start one on your
  own.
- Ask before you open an app or a link on a device, unless the user asked
  for that run.
- On a real phone, give `app` in each call. loupe then reads the screen
  only while that app is in front, so it never shows you another app.
- Don't change a setting that the user didn't ask for. `rotate` and
  `theme` change the device. `expo-rtl` and `rtl` change the app: its
  app.json in Expo Go, and React Native's forceRTL flag in the app's data
  outside Expo Go. Put back what you changed: after `expo-rtl on`, run
  `expo-rtl off`, and after `rtl on`, run `rtl off`. `sweep` puts the
  orientation and the theme back itself.
- On Android, `rotate` locks the rotation, so auto-rotate stays off after it.
  This matters on a real phone. Before the first `rotate`, run `adb shell
  settings get system accelerometer_rotation`. When it gives `1`, run `adb
  shell settings put system accelerometer_rotation 1` at the end. `sweep`
  does this itself.

## Keep the run cheap

Over MCP, each result stays in your context, and each next call reads
it again. Images and `ui` trees cost the most.

- To check more than one screen, orientation or theme, run one `sweep`.
  Don't `rotate` or `theme` and `check` one by one.
- Give `scale` 0.5 or a `crop` in each `screenshot`. Take one only when
  a result leaves a question open.
- Run `ui` only when a call can't find an element. For the frame of one
  element, run `measure`.
- For a `row` or a `column` in `measure`, give `from` and `to`: the whole
  line of a busy screen has about 100 runs.
- To see if two things line up, such as an icon and the title beside it,
  compare their ink, not their frames: `measure` with `ink` for an element,
  or with `box` for a part of the screen.
- When a script reads the file and you don't, give `fileOnly` with `out`:
  `ui` then leaves the tree out of its result, and `screenshot` its image.
- Give the wait to the action itself (`waitText`, `waitLabel` or
  `waitId`), not in a separate `wait` call.

## Before the first check

1. Run `devices`. Only a device in the state `ready` takes commands.
2. When two or more devices are ready, give `device` in each call: the
   serial or the AVD name of an Android device. On an iOS simulator (its
   UDID or its name), each command works but `pinch` and `drag --shot`,
   which give `unsupported`. The first command on a simulator starts
   loupe's runner there, which can take more than 5 minutes on a busy Mac.
   loupe waits up to 10 minutes for it, and sends a progress note each
   10 s meanwhile (over MCP, and on the CLI with `--progress`). The result
   then gives `runnerStartMs`: the command's `ms` leaves that time out. The
   `timeout` of `expo-open`, `expo-reload`, `expo-rtl`, `reload` and `rtl`
   counts it: when the start takes longer, the call gives `timeout`, the
   start goes on, and your next call waits for the same runner, so call
   again. These calls end at their `timeout`, also in the middle of a
   request to the runner. Other limits leave the start out. To pay the
   start before a test, run `runner` with `action` `start` while you do
   other work; the runner then stays for the next calls, and stops after 10
   minutes with no call. At the end of a test, run `runner` with `action`
   `stop`, then shut the simulator down: a runner that still runs can boot
   the simulator again. `devices` shows the state of each runner. Run one loupe for each simulator at a time: two
   installs, or one with two `LOUPE_STATE_DIR` folders, stop each other's
   runner. `insets` on iOS reads only the
   app's probe. In the iOS tree, a static text has its words in `text`,
   `id` is the testID, and a touchable view with no role (a plain
   `Pressable`) isn't `clickable`, and neither is a tab, a radio button or
   a checkbox. `touch-target` checks these only with the probe of this
   version; with none, measure them in the `ui` tree. On iOS, `dismiss` closes an alert only
   with a button that cancels it (Cancel, Close, Not Now, Don’t Allow),
   closes the app's own menu or sheet with a tap on its scrim where no item
   is, and stops at the keyboard. loupe reads these labels in English: on
   a simulator in another language, `dismiss` closes no alert, so tell the
   user. An alert of iOS itself, such as the question for a permission,
   isn't in the `ui` tree: `ui` names it and its buttons in `warnings`. To
   say yes, `tap` its button by `label`, for example "Allow While Using
   App". Until it's gone, a touch elsewhere and `check` give
   `app_not_in_front`. The passcode sheet of iOS takes `type`, then `key`
   `enter`: a simulator with no passcode takes any text. In landscape,
   `rotate` to `portrait` before you tap an alert of iOS. It finds the scroll bars by their English name, or else by their
   shape and place, so a rule doesn't report one in another language.
   On iOS, a `drag` of a text selection handle doesn't put the handle
   where the touch ends. iOS leaves out about the first 24 pt of a
   vertical move. The start handle, whose knob is over the line, then
   follows the touch. The end handle, whose knob hangs under the line,
   stays about one line above the touch: to put it on another line, end
   the drag about one and a half lines below that line. Start the drag on
   the knob (a `holdStart` of 350 ms works), take a screenshot after it,
   and drag again from the new knob when the handle isn't there yet.
3. Give `app` in each call that reads or touches the screen. For Expo Go,
   it's `host.exp.exponent` on Android and `host.exp.Exponent` on iOS. For
   another app, it's the app's package name on Android and its bundle id
   on iOS. On an iOS simulator, loupe needs it, and
   `com.apple.springboard` is the home screen: loupe reads the orientation
   of the screen from that app.
4. Run one loupe call at a time on a device. Two touches at the same time
   lose events. The MCP server already runs its calls one after the other.
   Use a device alone: another agent on the same device changes its app in
   front, its orientation, its theme and RTL, so your results can show its
   screen. When a result says "Another loupe MCP server ... used" your
   device, don't trust that result. Tell the user, and use another device
   or wait until the other agent is done. The CLI gives no such note.

## An app in Expo Go

1. The user runs `npx expo start` in the folder of the app. loupe doesn't
   start Metro. Give `port` when Metro doesn't use 8081.
2. Open the app with `expo-open` and a route, for example `/settings`. It
   warms the bundle, closes Expo Go's onboarding sheet and developer menu,
   and waits until the app shows: on the route when the app has the probe,
   else until the screen has text, a label or a touch and keeps still.
   With no probe, loupe can't see the route, and a warning says so: a cold
   start can show the root, so take a screenshot to check. Then it waits until the screen stays the same for 1 s, so an entry
   animation ends before your check. A warning says when it didn't.
   On iOS it also answers the "Open in “Expo Go”?" of iOS with Open.
   A link doesn't always move an app that is open on another route (the
   root link doesn't): then loupe stops Expo Go once and opens the link
   again, and a warning says so. Then give `app` in each call: `host.exp.exponent` on Android,
   `host.exp.Exponent` on iOS. An animation that never stops, or a long
   one, hides a screen from loupe. With no probe and a link to another
   route, `expo-open` then gives `not_idle`: render the probe, or open a
   route with no such animation. With no probe and a link to the root, it
   takes the moving screen as the app after about 20 s. A warning then
   says that the screen didn't keep still.
3. After an edit of the app's code, run `warm`, and compare its `sha256`
   with the one before the edit. The same hash means that Metro didn't see
   the edit. Ask the user to restart Metro with `npx expo start --clear`.
   `warm` takes the bundle of the device's platform: give `platform` when
   more than one device runs.
4. To start the app again from a clean state, run `expo-reload`. It stops
   Expo Go and opens the app again, on the route that the probe shows.
   With no probe, it opens the root: give `route` for another screen.
   Run it also after a Metro restart or a new package: until then, Expo Go
   keeps the old JavaScript.
5. To see the app in RTL, run `expo-rtl on`. It writes `supportsRTL` and
   `forcesRTL` in the app's app.json, keeps the file as it was, and opens
   the app again in RTL. When you're done, run `expo-rtl off`: it puts
   app.json back. On iOS, `forcesRTL` turns only what React Native lays
   out. A native UIKit part, such as a native tab bar, keeps the direction
   of the simulator's language, so `mirrored` can report it. To check such
   a part in RTL, ask the user to set an RTL language on the simulator
   (Settings, General, Language & Region). Step 2 of "Before the first
   check" says what then stops working.

## A development build or a React Native CLI app

1. The user installs a debug build of the app on the device and starts
   Metro: `npx expo start` for a development build, `npx react-native
   start` for a React Native CLI app. loupe doesn't build, install or
   start either. Give `port` when Metro doesn't use 8081.
2. Give `app` in each call: the app's package name on Android, its bundle
   id on iOS.
3. Open a screen with `open-url` and a link of the app's own scheme, for
   example `myapp://settings`. A link of Expo's development client
   (`exp+…`) gives no route, so don't use it.
4. After an edit of the app's code, run `warm`, and compare its `sha256`
   with the one before the edit. The same hash means that Metro didn't see
   the edit. Ask the user to restart Metro with `npx expo start --clear` or
   `npx react-native start --reset-cache`. With no Expo manifest, `warm`
   asks for `index.bundle`: give `entry` for another entry file.
5. To start the app again from a clean state, run `reload`. It stops the
   app and opens the probe's route with a link of the app's own scheme,
   which loupe reads from the device. With no probe route or no scheme, it
   starts the app from its launcher. Give `route` for another screen, or
   `link` when the app's links don't name its routes by their path. On
   Android, `reload` first gives Metro's port to the device with `adb
   reverse`. Run it also after a Metro restart: until then, the app keeps
   the old JavaScript. A new package with native code needs a new build:
   ask the user.
6. A development build must open the project when it starts, not the
   launcher of the development client. Else `reload`, `rtl` and a sweep
   with `direction` don't get to the app. When a start shows the launcher,
   ask the user to open the project from `npx expo start` once.
7. To see the app in RTL, run `rtl on`. loupe sets React Native's forceRTL
   flag while the app is stopped, and starts it again on the route of
   `reload`. On Android that needs a debug build: a release build gives
   `unsupported`. When you're done, run `rtl off`: it removes the flag.
   When the app stays in LTR, its own config sets the direction (an Expo
   config with `forcesRTL`, or `android:supportsRtl="false"`): ask the
   user. On iOS, the flag turns only what React Native lays out, as in
   Expo Go (step 5 above).

## The web build of an app

loupe checks the web build of a React Native app in Chrome on an Android
emulator and in Safari on an iOS simulator.

1. The user runs the web dev server: `npx expo start --web` in the folder
   of the app. loupe doesn't start it. An export has no probe: use the dev
   server.
2. Give `app` in each call: `com.android.chrome` on Android,
   `com.apple.mobilesafari` on iOS.
3. Open a page with `open-url` and its link, for example
   `http://localhost:8081/settings`. On Android, loupe gives the port of a
   `localhost` link to the device itself. Read `warnings` in the result:
   - Chrome's first-run screens: tap the buttons that the warning names,
     then open the link again.
   - A Chrome older than 85: the page stays blank. Tell the user to use an
     emulator with a newer Chrome, such as the image of API 36.
4. Run `wait` with a `text` of the page, then `ui`. With a browser in
   front, `ui` gives `web`: the browser, and `page`, the frame of the page
   on the screen. The route in `probe` is the path of the link.
5. Run `check`, or `sweep` with the links of the pages. The rules look only
   at the page's own elements, and take the page as the screen. The safe
   area has the source `page`. A `screenshot` holds the page only; give
   `full` for the whole screen.

What differs from an app:

- A field with only a placeholder has no text and no label: name it with
  `hint`.
- On an Android emulator, loupe turns an accessibility service on for a
  read of a page (Select to Speak), because Chrome takes the page out of
  its tree with none on, and puts the settings back. When `check` gives
  `timeout` and says that Chrome's tree had no node of the page, open the
  link again. On a real phone, loupe turns none on: tell the user to turn
  one on.
- Chrome gives a touchable view with no role as plain text. Then
  `touch-target` doesn't see it, and `centred` can skip a title between
  such views. Tell the user to give each control an `accessibilityRole`.
- In Safari with no probe on the page, loupe takes the page from Safari's
  web area (`pageSource: "web-area"`), but not on a page that scrolls its
  document. A warning says when the page reaches an edge of the screen:
  there the safe area has no system inset, so `inset` can miss an element
  at the home indicator. When loupe finds no page, `inset` doesn't run and
  the safe area has the source `none`; the other rules check only the
  page's own elements. Tell the user to render the probe, or check the
  layout in Chrome.
- A text, label or id that the page and the browser both have, such as
  "Share", names the page's element in `tap` and the waits. A name that
  only the browser has names the browser's own: a wait for it passes with
  a warning that it is the browser's. Then wait for a text of the page.
- In Safari, `overflow` doesn't find an element that the page's edge cuts.
  Check that rule in Chrome.
- When a warning says that the page's probe is off the screen, the app has
  a probe older than loupe, and the page scrolls its document. In Safari,
  loupe then can't find the page. Tell the user to update
  `@rootnative/loupe-probe` to the version of loupe. Until then, scroll
  the page to the top before `check`.
- The direction commands (`rtl`, `expo-rtl`, `sweep` with `direction`)
  don't work for a page.

## Units

- Each position and size is in dp (pt on iOS), from the top-left corner of
  the current orientation.
- Each reading gives `scale`: the pixels in one dp or pt.
- Each screenshot is upright, in each orientation.

## Check one screen

1. Open the screen with `open-url` and its deep link (in Expo Go, with
   `expo-open`). Give `waitText` (a text on that screen), `waitLabel` (the
   label of an element with no text, such as an icon button) or
   `waitStill`, so the call ends when the screen is there.
   After a `tap` that must change the screen, wait for what it shows
   with `waitText`, `waitLabel` or `waitId`, not only `waitStill`: a busy
   app can act on a touch late. A warning in `waited` says when the screen
   didn't change after the touch. To check a screen with the keyboard,
   tap the field with a wait: a warning in `waited` says when no keyboard
   shows, as on an emulator or a simulator that sees a hardware keyboard.
   On a simulator, only the user can turn off "Connect Hardware Keyboard"
   in the Simulator app. On Android in landscape, the keyboard can fill
   the screen and hide the app, and Gboard can show only a toolbar and no
   keyboard: a warning in `waited` and in `check` says so.
   On a simulator, read the `warnings` of `type`: the keyboard can drop
   keys, and iOS can cover a password field with its own strong password.
2. Run `check`. Read `passed`, then the findings of each rule that failed.
3. For the landscapes, run one `sweep` with the screen's link and
   `orientation` `landscape-left,landscape-right`. In Expo Go, the link is
   `exp://127.0.0.1:<port>/--/<route>`. A cutout on one side shows only in
   one of the two landscapes. The sweep puts the orientation back.

Take a `screenshot` when you want to see the screen, but decide with
`check`. Over MCP, the result of `screenshot` also holds the image: give
`scale` 0.5 or a `crop` each time.

## Check many screens: sweep

Give `sweep` one `url` for each screen. Add `orientation`
(`portrait,landscape-left`) and `theme` (`light,dark`) to check each
screen in each of them. Add `scroll` to check each screen again after one
scroll down. For a long list, add `reloadEvery` (for example 10) with
`app`: loupe stops the app before each 10th link, so stacked screens
don't slow it down. A restarted screen has `reloaded` in the report.
After a restart, loupe waits up to 2 minutes for the probe's route, so it
doesn't check a splash screen. Add `direction` (`ltr,rtl`) with `app` to
check each screen in both layout directions. loupe sets each direction
once, and puts it back at the end: in app.json for Expo Go, and with React
Native's forceRTL flag for another app (on Android, a debug build). Each
variant name then ends with its direction:
`portrait-light-rtl`.

- The result lists each screen that failed, with each finding and its
  numbers. You don't need to check those screens again. `warned` lists
  each screen that passed with a warning about the screen itself, for
  example that it didn't change after its link: look at its screenshot,
  because its check can be of the screen before.
- A sweep writes to `out` (`loupe-sweep` by default): `report.json`, a
  screenshot of each screen, and a contact sheet of each variant. A red
  frame on the contact sheet marks a screen that failed. Over MCP, the
  result also holds each contact sheet as an image.
- A screen that loupe can't open or check gets its error in the report,
  and the sweep goes on.
- A link to the root doesn't move an Expo Router app that shows another
  route. When the probe shows another route, loupe stops the app and opens
  the root link cold, and the screen has `reloaded`. That needs `app`.
- Before it checks a screen, the sweep waits until the screen stays the
  same for 1 s (half of `waitTimeout` when that is shorter), so an entry
  animation that stops between its steps ends first. A screen that waits
  for data and shows a still skeleton passes that wait, so look at the
  contact sheet. For such a screen, name an element that only the loaded
  screen shows, with the number of its link: `waitId` `["2=station-list"]`,
  or `waitText` or `waitLabel` in the same form. loupe then checks link 2
  only when that element is on the screen. When it doesn't come in
  `waitTimeout`, the screen fails with `timeout` and gets no check.
- A screen that never keeps still, such as one with a loading indicator,
  gets its check with a warning when the probe showed the route of its
  link. With no probe route, it gets `timeout` and no check.
- When the app's probe keeps the other colour scheme, the app doesn't
  show that theme: `theme` gives `timeout` and puts the setting back, and
  a sweep gives each screen of that theme's variant the error, with no
  check, then goes on with the next variant. With no theme, `theme` reads
  the setting and the app's theme from its probe (`appTheme`); a warning
  says when they differ.
- When the app's probe gives its `route`, loupe waits after each link
  until the probe shows the route of that link: its path, so
  `myapp://settings` and `exp://…/--/settings` both give `/settings`, and
  a web link gives none. Each screen in the report
  then has `route`. A screen whose route doesn't come in `waitTimeout`
  gets `timeout`, not a check. With `app`, when the probe still shows the
  route from before the link, the app dropped the link: loupe stops the
  app and opens the link again, and the screen has `reloaded` and a
  warning. When many links in a row get `timeout`
  and the probe shows the route of the link before, the app is slow: its
  stack holds each screen of the sweep, or the Mac is busy. Sweep those
  links again with `reloadEvery`, or with a longer `waitTimeout`. With no probe route, loupe waits only until
  the screen changes after each link, so it can't tell that a screen is
  the screen of its link: the warnings name those links. A screen that
  didn't change gets a warning of its own.
- A sweep can take minutes. Over MCP, it sends its progress after each
  screen. On the CLI, add `--progress` to get a line on stderr after each
  screen; stdout keeps the JSON. When you cancel it, it stops before the next screen and puts
  the orientation and the theme back. It then writes no report.

## The rules

`check` runs each rule by default. Give `rules` (a comma list) to run
fewer. The rules look only at what shows: an element that its scroll view
hides isn't checked. A screen with no element that has text, a label or a
touch fails the check (`empty`): it can be blank or loading, so wait and
check again.

| Rule | Fails when | What to look at |
|---|---|---|
| `inset` | An element with text, a label, or a touch sits under a system bar or the cutout, or outside the safe area. Inside a scroll view, the bottom edge counts only at the end of its content: run `check` again after `scroll-to` the last element. On Android, loupe knows that end only from the probe of this version, in the New Architecture; `ui` shows it as `scrolledToEnd`. | The edge in the finding. In landscape, the left and the right insets can differ. A full-screen scrim doesn't count, nor does the frame of an iOS tab bar, or the labelled panel of a drawer or a sheet at the screen edge: the elements in them count. On iOS it runs only with the probe: with none, it doesn't run (`ran: false`) and fails. Render the probe, or leave `inset` out of `rules`. |
| `overflow` | An element at a screen edge is shorter than the elements like it in its row or column: the edge cuts it. | The row or the column of the element. Let it wrap or scroll, or make its items smaller. |
| `centred` | A text with an element on each side is more than 4 dp from the centre of its container. A caption centred under or over its item doesn't count, nor does a text aligned to the start or the end of a box that fills the space between its neighbours, an entry of a list beside another one, or a line of a column of texts that start or end at one edge, as in a card. | Centre the text in the whole bar, not in the space between the side items. Name a text with `centred`, `centredLabel`, or `centredId` to check it. |
| `touch-target` | An element that you can press is smaller than 48 × 48 dp (44 × 44 pt on iOS). | The probe reports each view's `hitSlop`, and loupe adds it to the size. A warning that the probe stopped at its limit, or that loupe has no `hitSlop` for the screen, means that a finding can be wrong: look in the code for a `hitSlop` before you change the size. With no `hitSlop` from the probe, from 40 dp, loupe gives a warning, not a finding: the tree doesn't show `hitSlop`. Look in the code for a `hitSlop` that makes it 48 dp. The elements of one size share a warning line. When views with different `hitSlop`s share the element's name, loupe takes the view whose frame is the element's (the probe of this version, in the New Architecture or on the web). An element whose name the tree doesn't show, such as a switch with no label, gets the `hitSlop` of the view at its frame too. When it can't, and only the largest makes it whole, loupe gives a warning: give each view its own `testID`. A warning for a target in a sentence, such as a link in a paragraph, needs no change: WCAG 2.5.8 exempts it. Don't make it a full-size button. A target on its own still gets a finding. For a text field, loupe measures the pressable around the input when the probe reports it: the probe of this version, in the New Architecture or on the web, and a pressable with `accessible={false}`, one input and a height of 96 dp at most. Else it measures the input alone: look in the code for a press on the box that focuses the input before you change the size. In Safari, loupe takes a link's box from the page's probe, because Safari's tree gives a link the frame of its text. A warning that the probe sent no link boxes means that a finding on a link can be wrong: measure the button in a screenshot, or check the page in Chrome. |
| `mirrored` | In RTL, an element sits where LTR puts it. | It runs only with `mirrorOf` (see below). It compares the elements with the same id, label or text on both screens, once on each. With none, for example when RTL shows another language, it doesn't run (`ran: false`) and fails: give the elements a `testID`. |
| `truncated` | The screen cuts a text with a "…", and you named the rule in `rules`. By default it only warns, because an app can cut a text on purpose. | The warning or the finding gives the text and the place of its "…". Look at each one: a name, a price or a number that is cut hides what the user needs. Let the text wrap, give it more room, or shorten it. The rule also names a text that the screen cuts at the top or the bottom of a line, because its box is lower than the line or a view around it clips it: give the text more height, or let its container grow with the text size. And it names a text with no space, such as a figure, that the screen breaks into two lines: give it more width, a smaller size, or `adjustsFontSizeToFit`. Both show most at a large text size: run `text-size` with `scale` 2, check again, then set the `before` scale of its result. In a `sweep`, give `textSize` `1,2`. A text that is cut at its side with no "…" isn't found: look at the screenshot. |

A warning can say that an element is in a turned view: one with a `rotate`,
a `skew` or a `matrix` in its `transform`. Its frame is the box around it,
and what shows can be smaller. For `inset` and `overflow`, look at the edge
in a screenshot, or use `measure`. For `touch-target`, look in the code for
the size of the element. Only the probe of this version finds a turned view:
with an older one, such a finding can be false.

To check `mirrored`:

1. Show the screen in LTR. Run `ui` with `out` set to a file, and
   `fileOnly`.
2. Show the same screen in RTL, in the same orientation. In Expo Go, run
   `expo-rtl on` with the route of the screen. Outside Expo Go, run
   `rtl on` with `app` and the route.
3. Run `check` with `mirrorOf` set to that file.
4. When you're done, run `expo-rtl off` in Expo Go, or `rtl off`
   outside Expo Go.

## Read a result

- `passed` is false when a rule failed. A failed check is still a
  success: the data has each finding. The CLI exits with 1 for it.
- Each finding has the `element`, a `message`, and `details` in dp.
- `safeAreaSource` says where the safe area came from: `probe` (the app's
  own numbers), `dumpsys` (Android's numbers), or `none` (an iOS screen with
  no probe, where the `inset` rule doesn't run).
- A `warnings` line says where loupe isn't sure. Read it before you decide.
- After a fix, reload the app and check the same screen again, in the same
  orientation.

## The probe

`@rootnative/loupe-probe` gives loupe the app's own safe area, layout
direction, colour scheme, and route. Render `<LoupeProbe route={path} />`
once, inside your `SafeAreaProvider`. `route` is the path of the screen,
as its links name it: `myapp://settings` gives `/settings`. The probe
renders nothing in a release build. Without it, loupe takes the safe area
from Android. iOS gives loupe no safe area: with no probe, `insets` gives
`unsupported`, and `check` skips the `inset` rule with a warning.
On iOS, a native modal (a route presented as `modal`, `transparentModal`
or `formSheet`) hides the views under it from the tree, the probe too: the
app then shows its screen with no probe, and `expo-open` waits for one.
Ask the user to render one more probe in the modal's screen. loupe reads
the last probe of the tree, the top screen.
On Android, a see-through modal (`transparentModal`) leaves the screen
below it in the tree, and the rules check that screen too. `check` then
gives a warning. Compare each finding with the screenshot: a finding on an
element that it doesn't show is about the screen below. Leave it, and
tell the user that an opaque modal fits the `modal` presentation better.

## Errors

A failed call has an error `code` and a `message`. The message says what
to do. After a long call, the message gives its time and the part that
the iOS runner start took. When it names a busy computer (its load
average), tell the user: a busy computer makes each device slow, so a
longer `timeout` or a calmer computer can help. The codes:

| Code | What to do |
|---|---|
| `no_device` | Ask the user to start an emulator or a simulator, or to connect an Android phone. |
| `device_ambiguous` | Run `devices`, then give `device`. |
| `device_unavailable` | The device is offline, not authorized, or still booting; on Android, also while its user still starts after the boot. Wait, or ask the user. |
| `tool_missing` | loupe can't find adb, Xcode's `xcrun`, its iOS runner, or its own folder. The message names which. For adb, ask the user to set `ANDROID_HOME`. For `xcrun`, ask the user to install Xcode. |
| `tool_failed` | adb, Metro or Expo Go failed. Read the message: for a bundle, it gives Metro's error, and for Expo Go, the text of its error page. |
| `app_not_in_front` | Another app or a dialog is in front. Run `dismiss` for a dialog or a sheet, or `foreground` for the app. For an "isn't responding" dialog on Android, give `dismiss` the `app`: when the dialog shows again, it closes the process that hangs, but never your app and nothing on a real phone. A warning says when it can't. When the message says that the app stopped, it can have crashed: don't try the same call again; read the simulator's or the device's log, then open the app again. |
| `not_idle` | The screen didn't keep still long enough to read it. Run `wait` with `still`, then try again. An animation that never stops, or a long one, keeps a screen from loupe: take a screenshot, wait until it ends, or open another route. On iOS, a Mac that is too busy can also give no screenshot in time: loupe tries once more, then gives this code. Wait until the Mac is less busy. |
| `element_not_found` | Run `ui`, find the element, and give its exact text, label, hint (the placeholder of an empty field), or id. When the message says that the element is off the screen, hidden by its scroll view, under a bar such as a sticky header, under the browser's bars or under the keyboard, run `scroll-to` first. When it gives a direction, run `scroll-to` again with that direction. When it lists close ones, use the name and the kind of the right one: on iOS, a button has its text only as a label. loupe knows such a header only by its shape: when a `screenshot` shows the element, touch it by its point. When the message says that the element stays under a bar, `scroll-to` can't bring it out: look at a `screenshot`. |
| `element_ambiguous` | More than one element matches. Give its `id`. |
| `orientation_locked` | The app sets its own orientation. Check the orientations it allows. |
| `timeout` | The screen didn't get there in time. The message says whether the action ran. When it says that the tree is the same as before the touch, take a `screenshot`: another part of the element can take the touch, so touch that part by its point. When adb itself timed out, the message says how to move to a second adb server: tell the user, because the MCP server needs their reconnect. |
| `no_handler` | No app on the device opens that link, or the app isn't on the device. With no Expo Go, ask the user to install it: press "a" in `npx expo start`. For another app, ask the user to install a debug build of it. |
| `no_server` | Nothing answers on the port after a wait of up to 20 s, or it isn't Metro. When you started Metro, wait until it prints its address, then try again. Else ask the user to run `npx expo start` (`npx react-native start` for a React Native CLI app), or give `port`. |
| `invalid_input` | Fix the input. The message names the field. |
| `unsupported` | loupe can't do this on this device or API level, or with this server. The message says why. |
| `cancelled` | The call was cancelled. loupe stopped at a safe point. |
| `internal` | An error that loupe didn't expect: a bug in loupe. Try once more. When it fails again, tell the user the message. |

## The CLI

The CLI has the same commands: run `loupe <command> --help`. A field such
as `waitText` is the flag `--wait-text`. When you read the output through a
pipe, it's JSON: `{ "ok": true, "command": …, "data": … }`, or `"ok": false`
with `"error": { "code": …, "message": … }`. Exit codes: 0 passed, 1
failed, 2 a wrong command or flag, 130 cancelled.

## Don't

- Don't decide pass or fail from a screenshot when a rule gives numbers.
- Don't run two loupe calls at the same time on one device.
- Don't leave the device turned, in another theme, or at another text size.
