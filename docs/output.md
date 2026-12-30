# The output and the errors

## The output

- Each position and size is in dp, from the top-left corner of the current
  orientation. Each reading gives `scale`, the pixels in one dp.
- Through a pipe, each command prints JSON: `{ "ok": true, "command": …,
  "data": … }`, or `"ok": false` with `"error": { "code": …, "message": …
  }`. In a terminal, it prints text. `--json` and `--no-json` choose.
- A long command (`sweep`, and the Expo commands) prints its progress to
  stderr, one line for each step or screen: in a terminal by default, and
  with JSON when you add `--progress`. stdout keeps only the result.
- Exit codes: 0 passed, 1 failed (also a check that ran and found a
  defect), 2 a wrong command or option, 130 cancelled.

On an iOS simulator, a result can also give `runnerStartMs`: see
[the runner](ios-simulator.md#the-runner).

## The errors

A failed command gives an error `code` and a `message`. The message says
what to do. After a call of 1 minute or more, the message also gives the
time of the call, and the part of it that the start of the iOS runner
took. After a long call, a `timeout` or a `not_idle`, it also names a busy
computer: one with a load average of 2 or more for each CPU. A busy
computer makes the devices, the iOS runner and Metro slow.

| Code | What to do |
| --- | --- |
| `no_device` | Start an emulator or a simulator, or connect an Android phone. |
| `device_ambiguous` | More than one device is ready. Run `devices`, then give `--device`. |
| `device_unavailable` | The device is offline, not authorized, or still booting. On Android, also when the boot ended but the user still starts: until then, Android opens only a few system apps. Wait, then try again. |
| `tool_missing` | loupe can't find adb, Xcode's `xcrun`, its iOS runner, or its own folder. The message names which. For adb, set `ANDROID_HOME`. For `xcrun`, install Xcode. |
| `tool_failed` | adb, Metro or Expo Go failed. Read the message: for a bundle, it gives Metro's error, and for Expo Go, the text of its error page. |
| `app_not_in_front` | Another app or a dialog is in front. Run `dismiss` for a dialog or a sheet, or `foreground` for the app. When the message says that the app stopped, it can have crashed: read the simulator's or the device's log, then open the app again. |
| `not_idle` | The screen didn't keep still long enough to read it. Run `wait --still`, then try again. An animation that never stops, or a long one, keeps a screen from loupe. On iOS, a Mac that is too busy can also give no screenshot in time. |
| `element_not_found` | Run `ui`, find the element, and give its exact text, label, hint (the placeholder of an empty field), or id. When the message says that the element is off the screen, under a bar such as a sticky header, under the browser's bars or under the keyboard, run `scroll-to` first. When it gives a direction, run `scroll-to` again with that direction. When it lists close ones, use the name and the kind of the right one: on iOS, a button has its text only as a label. loupe knows such a header only by its shape: when a `screenshot` shows the element, touch it by its point. |
| `element_ambiguous` | More than one element matches. Give its id. |
| `orientation_locked` | The app sets its own orientation. Check the orientations it allows. |
| `timeout` | The screen didn't get there in time. The message says whether the action ran. When it says that the tree is the same as before the touch, take a `screenshot`: another part of the element can take the touch, so touch that part by its point. When adb itself timed out, the message says how to move to a second adb server. |
| `no_handler` | No app on the device opens that link, or the app isn't on the device. For Expo Go, press `a` (Android) or `i` (iOS) in `npx expo start`: Expo CLI installs it. For another app, install a debug build of it. |
| `no_server` | Nothing answers on the port after a wait of up to 20 s, or it isn't Metro. When Metro is starting, wait until it prints its address, then try again. Else run `npx expo start` (`npx react-native start` for a React Native CLI app), or give `--port`. |
| `unsupported` | loupe can't do this on this device or API level, or with this server. The message says why. |
| `invalid_input` | Fix the option that the message names. The exit code is 2. |
| `unknown_command` | There's no command with that name. Run `loupe --help` for the list. The exit code is 2. |
| `cancelled` | You cancelled the call, for example with Ctrl-C. loupe stopped at a safe point. The exit code is 130. |
| `invalid_output` | A bug in loupe: a command gave a result that doesn't match its own schema. [Open an issue](https://github.com/rootnative/loupe/issues) with the message. |
| `internal` | A bug in loupe: an error that it didn't expect. [Open an issue](https://github.com/rootnative/loupe/issues) with the message. |
