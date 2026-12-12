# @rootnative/loupe

Layout checks for iOS and Android, built for AI agents.

loupe drives a simulator, an emulator or a device, opens each screen of
your app, and gives your agent exact numbers: element frames, safe areas,
cutouts, and edges, in dp (pt on iOS). Your agent can then say "pass" or
"fail" with evidence, not with a guess from a screenshot.

## What you need

- Node.js 22.13 or later.
- For Android: `adb` from the Android SDK platform tools, on your `PATH` or
  in `$ANDROID_HOME/platform-tools`, and an emulator or a device with
  Android 11 (API level 30) or later.
- For iOS: a Mac with Xcode 16.4 or later, and a simulator with iOS 18.5 or
  later. Each command that reads or touches the screen there needs `--app`:
  the bundle id of the app in front, or `com.apple.springboard` for the home
  screen. loupe doesn't drive an iPhone yet. loupe reads the buttons that
  close an alert in English: on a simulator in another language, `dismiss`
  closes no alert. It finds the scroll bars by their English name, or else
  by their shape and place in the scroll view.

### Your app

loupe works with React Native apps. Pick the part for your app:

- **In Expo Go.** Start Metro with `npx expo start`. When the device has no
  Expo Go, press `a` or `i` in `npx expo start`: Expo CLI installs it. The
  app id is `host.exp.exponent` on Android and `host.exp.Exponent` on iOS.
  The `expo-open`, `expo-reload`, `expo-rtl` and `expo-warm` commands work
  only in Expo Go.
- **In a development build.** Install a debug build of the app, for
  example with `npx expo run:android` or `npx expo run:ios`, and start
  Metro with `npx expo start`. Open your project in the app once. Then the
  app opens it when it starts, which `reload`, `rtl` and `sweep
  --direction` need. That's the default of `expo-dev-client`
  (`launchMode: "most-recent"`). Give links of the app's own scheme, such
  as `myapp://settings`: a link of the development client (`exp+…`) gives
  no route.
- **A React Native CLI app.** Install a debug build of the app, for
  example with `npx react-native run-android` or `npx react-native
  run-ios`, and start Metro with `npx react-native start`.

- **The web build of the app, in a mobile browser.** Start the web dev
  server with `npx expo start --web`, and give loupe the links of its
  pages, such as `http://localhost:8081/settings`. The app id is the
  browser: `com.android.chrome` on an Android emulator, and
  `com.apple.mobilesafari` on an iOS simulator. See
  [The web build](#the-web-build).

Outside Expo Go, the app id is the app's package name on Android and its
bundle id on iOS. To open a screen by a link, the app needs a link scheme.
On Android, `rtl` and `sweep --direction` need a debug build.

In each kind of app, render the [probe](#the-probe), so that loupe gets the
app's own safe area and route.

### The web build

loupe checks the web build of a React Native app in Chrome on an Android
emulator and in Safari on an iOS simulator. It works with react-native-web
and with `@rootnative/web`.

- **The dev server only.** The probe renders only in a development build,
  so use the web dev server, not an export. With no probe, loupe finds the
  page in Chrome, and in Safari when the page doesn't scroll its document,
  but it can't wait for the route of a link.
- **The page is the screen.** With a browser in front, `ui` gives the page
  on the screen (`web`), `check` and `sweep` look only at the page's own
  elements and measure against the page, and a screenshot holds the page
  only. `--full` on `screenshot` gives the whole screen.
- **The safe area is the page's** (`source: "page"`). A browser keeps its
  page out of most insets. In Safari in landscape, the page reaches the
  home indicator, so `inset` finds an element there.
- **Chrome 85 or later.** The emulator image of API 30 has Chrome 83, which
  shows a blank page for an Expo SDK 58 app. Use the image of API 36.
- **On Android, loupe needs an accessibility service for a page.** Chrome
  takes a page out of its accessibility tree while no service is on. On an
  emulator, loupe turns on Select to Speak for the read, and puts the
  settings back. On a real phone, turn a service on yourself.
- **Give each control a role.** Chrome gives a `Pressable` with no
  `accessibilityRole` as plain text. Then `touch-target` doesn't see it,
  and `centred` can skip a title between such controls.
- **A button that is a link.** Safari's tree gives a link the frame of its
  text, not of its box, so a button that renders as a link looks as small
  as its text. With the probe of this version on the page, `touch-target`
  takes the link's box from the probe. With no probe, or an older one, a
  finding on a link in Safari gets a warning that says so.
- **The page's element first.** A text, label or id that the page and the
  browser both have, such as "Share", names the page's element in `tap` and
  the waits. A name that only the browser has names the browser's own, and
  a wait for it gives a warning: the page can still be loading.
- **`localhost` works on both.** On Android, `open-url` gives the port of a
  `localhost` link to the device (`adb reverse`).
- **Known limits.** In Safari, `overflow` doesn't find an element that the
  page's edge cuts. In Chrome, `@rootnative/web` joins sibling texts into
  one element, so a rule can't measure each text there. RTL
  (`sweep --direction`, `rtl`) doesn't work for a page.

## Use it with an agent

### The MCP server

`loupe mcp` serves each loupe command as an MCP tool, over stdin and stdout.

In Claude Code:

```sh
claude mcp add loupe -- npx -y @rootnative/loupe mcp
```

In VS Code, add it to `.vscode/mcp.json`:

```json
{
  "servers": {
    "loupe": {
      "type": "stdio",
      "command": "npx",
      "args": ["-y", "@rootnative/loupe", "mcp"]
    }
  }
}
```

In another MCP client:

```json
{
  "mcpServers": {
    "loupe": {
      "command": "npx",
      "args": ["-y", "@rootnative/loupe", "mcp"]
    }
  }
}
```

When adb isn't on your `PATH`, set `ANDROID_HOME` in the server's `env`.
loupe uses the adb server on port 5037, or on the port in
`ANDROID_ADB_SERVER_PORT`: set it in the server's `env` too, or in your
shell for the CLI. When an adb call times out, the message says how to move
to a second adb server.
With more than one device, set `ANDROID_SERIAL`, or let the agent give
`device` in each call.

The server loads loupe's code once, when it starts. When that code changes
on disk after the start, for example after a global install of a new
version, each tool result says so in an extra text block. Reconnect the
server to run the new code.

With no version, `npx` runs the newest loupe, or the one in your project's
dependencies. To stay on one version, give it after the package name:
`npx -y @rootnative/loupe@<version> mcp`.

The server runs one call at a time, because two touches at the same time
lose events. A sweep sends its progress, and a cancelled call stops at a
safe point. `screenshot` and `sweep` also give their images in the result.

### The skill

`skills/loupe/SKILL.md` tells your agent how to use loupe: the workflow, the
rules, and what to do for each error. It also tells the agent to ask you
before it starts an emulator or opens an app.

The server serves the skill, so your agent gets the skill of the server's
version, in each project:

- A client with the MCP skills extension loads it as a skill. In Claude
  Code, [where it supports MCP skills](https://code.claude.com/docs/en/mcp#use-skills-from-mcp-servers),
  that's `loupe:loupe`.
- In another client, the server's instructions tell the agent to read the
  skill from the server, as the resource `skill://loupe/SKILL.md`.

An agent that reads neither gets the skill from a copy in its skills
folder. For Claude Code with npm:

```sh
npm install --save-dev @rootnative/loupe
mkdir -p .claude/skills
cp -R node_modules/@rootnative/loupe/skills/loupe .claude/skills/
```

With pnpm, install it with `pnpm add -D @rootnative/loupe`. With Yarn,
install it with `yarn add -D @rootnative/loupe`. The copy reads the skill
from `node_modules`. When you pin a version for the server, install the
same version here, so that the skill matches the server.

## Use it from the command line

```sh
npx @rootnative/loupe devices
npx @rootnative/loupe open-url "exp://127.0.0.1:8081/--/settings" --app host.exp.exponent --wait-still
npx @rootnative/loupe check --app host.exp.exponent
npx @rootnative/loupe rotate landscape-left
npx @rootnative/loupe check --app host.exp.exponent
```

For an app outside Expo Go, give its own id. `reload` starts the app again
on a route, and `rtl` turns RTL on or off:

```sh
npx @rootnative/loupe warm
npx @rootnative/loupe reload /settings --app com.example.myapp
npx @rootnative/loupe check --app com.example.myapp
npx @rootnative/loupe rtl on --app com.example.myapp
npx @rootnative/loupe check --app com.example.myapp
npx @rootnative/loupe rtl off --app com.example.myapp
```

Run `npx @rootnative/loupe --help` for the commands, and
`npx @rootnative/loupe <command> --help` for the options of one command.

To check many screens in one call:

```sh
npx @rootnative/loupe sweep \
  --url "exp://127.0.0.1:8081/--/settings" \
  --url "exp://127.0.0.1:8081/--/profile" \
  --orientation portrait,landscape-left \
  --theme light,dark \
  --app host.exp.exponent
```

A sweep writes `loupe-sweep/report.json`, a screenshot of each screen, and a
contact sheet of each variant. A red frame on the contact sheet marks a
screen that failed. At the end, loupe puts the orientation and the theme
back. When the app's probe gives its `route`, loupe waits after each link
until the app shows the route of that link, so each check is of the right
screen. The route of a link is its path: `myapp://settings` and
`exp://127.0.0.1:8081/--/settings` both give `/settings`. A web link gives
no route. With no probe route, loupe waits only until the screen changes
after each link. For a long list, `--reload-every 10` stops the app before
each 10th link, so stacked screens don't slow it down. After each restart,
loupe waits up to 2 minutes for the route of the link. An app can also drop
a link and stay on the screen before it. With `--app`, when the route of a
link doesn't come and the probe still shows the route from before the
link, loupe stops the app and opens the link again; the screen gets
`reloaded` and a warning. With `--app`,
`--direction ltr,rtl` checks each screen in both layout directions. In Expo
Go, loupe sets each one in `app.json`, as `expo-rtl` does, and puts the
file back at the end. For another React Native app, loupe sets React
Native's forceRTL flag, as `rtl` does, and removes the flag at the end. On
Android that needs a debug build.

## The output

- Each position and size is in dp, from the top-left corner of the current
  orientation. Each reading gives `scale`, the pixels in one dp.
- Through a pipe, each command prints JSON: `{ "ok": true, "command": …,
  "data": … }`, or `"ok": false` with `"error": { "code": …, "message": …
  }`. In a terminal, it prints text. `--json` and `--no-json` choose.
- A long command (`sweep`, and the Expo commands) prints its progress to
  stderr, one line for each step or screen: in a terminal by default, and
  with JSON when you add `--progress`. stdout keeps only the result.
- On an iOS simulator, the first command starts loupe's runner, which can
  take minutes. Its result then gives `runnerStartMs`. The command's own
  times and limits, such as `ms` and `--timeout`, leave that time out.
  To pay that time before a test, in the background, run one cheap call
  first, such as a screenshot of the home screen:
  `loupe screenshot home.png --device <udid> --app com.apple.springboard`.
  The runner then stays for the next calls, and stops after 10 minutes
  with no call.
- On a slow or busy Mac, an iOS command can take minutes, and the
  progress lines show that it still runs. When a link moves the app late,
  `expo-open` opens it again (`opens` and `reopens` in its result), and
  `sweep` gives that screen `timeout`. Then give a longer `--timeout` or
  `--wait-timeout`.
- Exit codes: 0 passed, 1 failed (also a check that ran and found a
  defect), 2 a wrong command or option, 130 cancelled.

## The rules

`check` and `sweep` run these rules. They look only at what shows: an
element that its scroll view hides isn't checked. A screen with no element
that has text, a label or a touch fails the check: it can be blank or
loading.

| Rule | Fails when |
| --- | --- |
| `inset` | An element with text, a label, or a touch sits under a system bar or the cutout, or outside the safe area. Inside a scroll view, the edges along its axis don't count, because content scrolls under the bars; on iOS the bottom edge counts again when the view shows the end of its content. On iOS it runs only with the probe: with none, it doesn't run, and the check fails. |
| `overflow` | An element at a screen edge is shorter than the elements like it in its row or column: the edge cuts it. |
| `centred` | A text with an element on each side is more than 4 dp from the centre of its container. A caption centred under or over its item doesn't count, nor does a text aligned to the start or the end of a box that fills the space between its neighbours, or an entry of a list beside another one. |
| `touch-target` | An element that you can press is smaller than 48 × 48 dp (44 × 44 pt on iOS). With the probe, loupe adds the `hitSlop` of each view to its size. When the probe stopped at its limit of views with a `hitSlop`, or gave none for a screen with a finding, loupe also gives a warning. With no probe, from 40 dp, loupe gives a warning: a `hitSlop` can make it whole. The elements of one size share a warning line. A target in a sentence gets a warning, not a finding: WCAG 2.5.8 exempts it from the size rule. loupe takes an element as in a sentence when a text holds its frame and holds its name with more words. When views with different `hitSlop`s share the element's name, loupe takes the view whose frame is the element's, from the probe of this version in the New Architecture or on the web. An element whose name the tree doesn't show, such as a switch with no label, gets the `hitSlop` of the view at its frame too. Else, when only the largest `hitSlop` makes it whole, loupe gives a warning, not a finding. For a text field, loupe measures the input, not the box around it. In Safari, a link takes the size of its box from the page's probe: Safari's tree gives it the frame of its text. |
| `mirrored` | In RTL, an element sits where LTR puts it. Save the other direction with `ui --out <file>`, then run `check --mirror-of <file>`. |

Each finding gives the element and its numbers in dp.

## Known limits

- A screen that waits for data and shows a still skeleton can pass:
  `sweep` and `check` take a screen that keeps still as ready. Look at the
  contact sheet. To check such a screen again, run `wait --text` with a
  text of the loaded screen, then `check`.
- On an iOS simulator, `pinch` and `drag --shot` give `unsupported`.
- The web build has limits of its own: see [The web build](#the-web-build).

## The commands

The [command reference](https://github.com/rootnative/loupe/blob/main/docs/commands.md)
gives the options of each command.

| Command | What it does |
| --- | --- |
| `devices` | List the Android emulators and devices, the AVDs that don't run, and on a Mac the iOS simulators. |
| `open-url` | Open a link (a deep link or a web page), and wait until it opens. On Android, a web link to `localhost` with a port first gives that port to the device (`adb reverse`), and Chrome opens loupe's web links in one tab. On an iOS simulator, with `--app`: loupe waits until that app is in front, and answers iOS's "Open in …?" for it. |
| `reload` | Stop the app (`--app`) and start it again, so its JavaScript starts again, and wait until it shows and its screen stays the same for 1 s. It opens the route that the probe showed, with a link of the app's own scheme, which loupe reads from the device. `--route` opens another route, and `--link` opens your own link. With no route or no scheme, loupe starts the app from its launcher. On Android, loupe first gives Metro's port to the device with `adb reverse`. For Expo Go, it does what `expo-reload` does. It works on an iOS simulator too. |
| `rtl` | Turn RTL `on` or `off` for the app (`--app`), then start it again in that direction, on the route of `reload`. loupe sets React Native's forceRTL flag while the app is stopped, and `off` removes it: in the app's data on Android, which needs a debug build, and in the app's defaults on an iOS simulator. When the probe shows the other direction after the start, loupe writes the flag and starts the app once more. An app whose own config sets the direction gives `unsupported`. For Expo Go, it does what `expo-rtl` does. |
| `warm` | Ask Metro for the app's bundle, so that the first start is fast, and give the SHA-256 of the bundle: the same hash after an edit means that Metro didn't see the edit. It takes the bundle of the device's platform, or of `--platform`. With an Expo manifest (`npx expo start`), it takes the launch bundle that the manifest names; with none (`npx react-native start`), `index.bundle`, or `--entry`. |
| `check` | Check the screen for layout defects with the rules above. With Chrome or Safari in front, it checks the web page alone, as if the page were the screen: not the browser's bars. It works on an iOS simulator too, with `--app`; there the `inset` rule needs the probe. |
| `sweep` | Open each link in each orientation and theme, check each screen, and write a report, the screenshots, and a contact sheet of each variant. It takes the pages of a web build too: each page's probe shows the path of its link, and each screenshot holds the page only. It works on an iOS simulator too, with `--app`. |
| `screenshot` | Save the screen as a PNG file, upright in each orientation. With Chrome or Safari in front, the file holds the web page only, with no browser bars, so it shows no other tab and no address; `--full` saves the whole screen. It works on an iOS simulator too, with `--app`. |
| `ui` | Read the accessibility tree of the screen, with frames in dp (pt on iOS). With Chrome or Safari in front, it also gives the web page on the screen. It works on an iOS simulator too, with `--app`. |
| `insets` | Read the safe-area insets and the cutout of the current orientation. On an iOS simulator, with `--app`, it reads the safe area from the probe only. With Chrome or Safari in front, the safe area is the web page's (`source: "page"`). |
| `measure` | Measure the colour runs along a row or a column, or where an element sits on the screen and in the safe area. It works on an iOS simulator too, with `--app`; there the safe area needs the probe. |
| `wait` | Wait until the screen keeps still, or until an element is on the screen. It works on an iOS simulator too, with `--app`. |
| `rotate` | Turn the screen, and wait until it has turned. It works on an iOS simulator too, with `--app`. |
| `theme` | Set the system theme to light or dark, and wait until the app shows it. When the app's probe keeps the other scheme, it gives `timeout` and puts the setting back. With no theme, read it, and the app's theme from its probe (`appTheme`). It works on an iOS simulator too: reading the setting needs nothing, reading the app's theme and setting need `--app`. |
| `tap` | Tap one point, or the element with a text, label, hint, or id. The hint is the placeholder of an empty field, as on a web page. It works on an iOS simulator too, with `--app`. |
| `double-tap` | Tap one point or element twice. It works on an iOS simulator too, with `--app`. |
| `hold` | Touch one point or element and hold it: a long press. It works on an iOS simulator too, with `--app`. |
| `swipe` | Move one touch in a straight line from one point to another. It works on an iOS simulator too, with `--app`. |
| `drag` | Touch, hold, move, hold, and lift, with a screenshot while the touch is down. It works on an iOS simulator too, with `--app`, but with no screenshot. |
| `pinch` | Pinch or spread two fingers around a point or an element, and turn them. On an Android emulator only: a real device and an iOS simulator give `unsupported`. |
| `scroll-to` | Scroll until the element with a text, label, hint, or id is in view, and give its frame. In view means above the keyboard when one shows, and clear of the browser's bars with Chrome or Safari in front. It works on an iOS simulator too, with `--app`. |
| `type` | Type text into the field that has the focus. It works on an iOS simulator too, with `--app`, and takes any text there. On iOS it reads the field after it types, and gives `timeout` when the text didn't reach it. |
| `key` | Press one key, for example `back`, `home`, or `enter`. On an iOS simulator, with `--app`: only home, enter, tab, space and delete. |
| `dismiss` | Close the top layer over the app: the keyboard, a dialog, a menu or a sheet of the app, a system sheet, or the notification shade. On an iOS simulator, with `--app`: an alert of iOS or of the app, the share sheet, Safari's search intro, and the app's own menu or sheet (a tap on its scrim where no item is); not the keyboard, which iOS can't hide with a key. |
| `background` | Send the app in front to the background. With `--for`, bring it back after that time. It works on an iOS simulator too, with `--app`. |
| `foreground` | Bring an app back to the front, as a person does from Recents. On an iOS simulator, XCUITest brings the app back as it was. |
| `expo-open` | Open the app in Expo Go at a route, close Expo Go's onboarding sheet and developer menu, and wait until the app shows and its screen stays the same for 1 s. It works on an iOS simulator too, and answers the "Open in “Expo Go”?" of iOS. |
| `expo-reload` | Stop Expo Go and open the app again, so its JavaScript starts again. Keep the route when the app has the probe. It works on an iOS simulator too. |
| `expo-rtl` | Turn RTL on or off in the app.json of the app, and open the app again in that direction. `off` puts app.json back as it was. It works on an iOS simulator too. There, it turns only what React Native lays out: a native UIKit part, such as a native tab bar, keeps the direction of the simulator's language. To check such a part in RTL, set an RTL language on the simulator. Then two kinds of English names stop working: see "What you need". |
| `expo-warm` | Ask Metro (`npx expo start`) for the app and its bundle, so that the first open in Expo Go is fast. Give the SHA-256 of the bundle. |
| `version` | Print the loupe version and the host it runs on. |

## The probe

With [`@rootnative/loupe-probe`](https://github.com/rootnative/loupe/tree/main/packages/probe#readme)
in your app, `insets` and the rules use the app's own safe area. Without it,
loupe takes the safe area from Android. On an iOS simulator, `insets` reads
only the probe.

## Privacy

- On a real phone, give `--app`. loupe then reads the screen only while that
  app is in front, so it never shows another app to your agent.
- loupe makes no call over the network. It talks to the device through adb,
  and `warm` and the Expo commands talk to Metro on this machine
  (127.0.0.1) only.
- In Expo Go, `expo-rtl`, `rtl` and `sweep --direction` are the only
  commands that write in your project: they edit `app.json`, keep the file
  as it was in `.expo/loupe-rtl.json`, and put it back (`expo-rtl off`,
  `rtl off`, or the end of the sweep).
- Outside Expo Go, `rtl` and `sweep --direction` write in the app's data on
  the device: React Native's forceRTL flag of the app. `rtl off`, or the end
  of the sweep, removes it.
- For a web page in Chrome on an emulator, loupe can turn on an
  accessibility service of the emulator (Select to Speak) while it reads
  the page, because Chrome takes the page out of its tree with none on. It
  puts the two settings back after the read, or at the end of a sweep. On a
  real phone it changes no accessibility setting.

## License

MIT
