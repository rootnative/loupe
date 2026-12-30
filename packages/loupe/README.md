<!--
  Absolute URL, not a relative path: this README is the npm package page, and
  npm does not resolve repository-relative image paths.
-->
<img src="https://raw.githubusercontent.com/rootnative/loupe/main/assets/brand/loupe-mark.png" alt="" width="88" height="88" />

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
- `truncated`: a text that the screen cuts with a "…", or at the top or
  the bottom of a line. It's a warning, or a finding when you name the rule.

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
- The tree doesn't tell which view is on top, so `tap` by name finds a sticky
  header over the element by its shape: a wide view with named content, at one
  edge of the scroll view. It misses a header that sits outside the scroll
  view, and one that has only a single text and no view around it. Look at a
  `screenshot` when the app has such a header.
- No rule finds a text that its container clips, or that is cut with no "…".
  The tree gives the whole text, so look at the screenshot too, most of all
  at a large text size.
- On iOS, `inset` fails keys of the system keyboard, such as Emoji and
  Dictate. While the keyboard shows, leave `inset` out with `--rules`.
- On Android, `inset` fails the surface of an open drawer that fills the
  height of the screen on purpose. Its items are the ones to look at: they
  get findings of their own.
- The web build has limits of its own. See
  [The web build](https://github.com/rootnative/loupe/blob/main/docs/web.md#known-limits).

## Docs

- [Command reference](https://github.com/rootnative/loupe/blob/main/docs/commands.md):
  each command, what it does on each platform, its options and its result.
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
- [llms.txt](https://github.com/rootnative/loupe/blob/main/packages/loupe/llms.txt):
  a short guide for an LLM, with a link to each command and each page. The
  package ships it: `node_modules/@rootnative/loupe/llms.txt`.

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
