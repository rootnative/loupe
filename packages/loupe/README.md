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
  screen. loupe doesn't drive an iPhone yet. See
  [The iOS simulator](https://github.com/rootnative/loupe/blob/main/docs/ios-simulator.md).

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
  [The web build](https://github.com/rootnative/loupe/blob/main/docs/web.md).

Outside Expo Go, the app id is the app's package name on Android and its
bundle id on iOS. To open a screen by a link, the app needs a link scheme.
On Android, `rtl` and `sweep --direction` need a debug build.

In each kind of app, render the [probe](#the-probe), so that loupe gets the
app's own safe area and route.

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
[The MCP server and the skill](https://github.com/rootnative/loupe/blob/main/docs/mcp.md)
says how to pick a device and pin a version, and how the server runs calls.

### The skill

`skills/loupe/SKILL.md` tells your agent how to use loupe: the workflow, the
rules, and what to do for each error. It also tells the agent to ask you
before it starts an emulator or opens an app.

The server serves the skill to your agent. When your client reads no skill
from the server, copy the skill into your skills folder: see
[The skill](https://github.com/rootnative/loupe/blob/main/docs/mcp.md#the-skill).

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
contact sheet of each variant.
[Check many screens](https://github.com/rootnative/loupe/blob/main/docs/sweep.md)
says how it waits for each screen, and how it checks both layout
directions.

## What loupe checks

`check` and `sweep` run these rules:

- `inset`: an element under a system bar or the cutout, or outside the safe
  area.
- `overflow`: an element that a screen edge cuts.
- `centred`: a text between two elements, off the centre of its container.
- `touch-target`: an element too small to touch.
- `mirrored`: in RTL, an element on the side where LTR puts it.

Each finding gives the element and its numbers in dp.
[The rules](https://github.com/rootnative/loupe/blob/main/docs/rules.md)
say when each rule fails.

## The output

Through a pipe, each command prints JSON. In a terminal, it prints text.
Exit codes: 0 passed, 1 failed, 2 a wrong command or option, 130 cancelled.
[The output and the errors](https://github.com/rootnative/loupe/blob/main/docs/output.md)
gives the JSON shape, and what to do for each error code.

## Known limits

- A screen that waits for data and shows a still skeleton can pass. See
  [How loupe waits for each screen](https://github.com/rootnative/loupe/blob/main/docs/sweep.md#how-loupe-waits-for-each-screen).
- On an iOS simulator, `pinch` and `drag --shot` give `unsupported`. See
  [The iOS simulator](https://github.com/rootnative/loupe/blob/main/docs/ios-simulator.md#known-limits).
- The web build has limits of its own. See
  [The web build](https://github.com/rootnative/loupe/blob/main/docs/web.md#known-limits).

## Docs

- [Command reference](https://github.com/rootnative/loupe/blob/main/docs/commands.md):
  each command and its options.
- [The rules](https://github.com/rootnative/loupe/blob/main/docs/rules.md):
  when each rule fails.
- [Check many screens](https://github.com/rootnative/loupe/blob/main/docs/sweep.md):
  `sweep` and its waits.
- [The output and the errors](https://github.com/rootnative/loupe/blob/main/docs/output.md):
  the JSON, the exit codes and each error code.
- [The MCP server and the skill](https://github.com/rootnative/loupe/blob/main/docs/mcp.md):
  adb, versions, and the skill.
- [The iOS simulator](https://github.com/rootnative/loupe/blob/main/docs/ios-simulator.md):
  the runner, the probe, and the limits on iOS.
- [The web build](https://github.com/rootnative/loupe/blob/main/docs/web.md):
  the pages of your app in Chrome and Safari.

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
| `expo-rtl` | Turn RTL on or off in the app.json of the app, and open the app again in that direction. `off` puts app.json back as it was. It works on an iOS simulator too. There, it turns only what React Native lays out: a native UIKit part, such as a native tab bar, keeps the direction of the simulator's language. To check such a part in RTL, set an RTL language on the simulator. Then two kinds of English names stop working: see [Language and RTL](https://github.com/rootnative/loupe/blob/main/docs/ios-simulator.md#language-and-rtl). |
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
