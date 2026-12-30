# The iOS simulator

loupe drives an iOS simulator on a Mac. It needs Xcode 16.4 or later, and a
simulator with iOS 18.5 or later. loupe doesn't drive an iPhone yet.

## Give `--app`

Each command that reads or touches the screen needs `--app`: the bundle id
of the app in front, or `com.apple.springboard` for the home screen. Expo Go
is `host.exp.Exponent`, and Safari is `com.apple.mobilesafari`.

## The runner

The first command starts loupe's runner on the simulator, which can take
minutes. Its result then gives `runnerStartMs`. The command's own times,
such as `ms`, leave that time out. loupe waits up to 10 minutes for a
start, then stops it.

The `--timeout` of `expo-open`, `expo-reload`, `expo-rtl`, `reload` and
`rtl` counts the start. When the start takes longer than `--timeout`, the
call gives `timeout`, and the start goes on. Call again: the next call
waits for the same runner, and doesn't start a second one. The wait for
the app then gets what is left of `--timeout`, and a request to the
runner that still runs at the end of `--timeout` ends then. The other
limits, such as the `--timeout` of `rotate` or `wait`, leave the start
out.

To pay that time before a test, start the runner in the background:

```sh
npx @rootnative/loupe runner start --device <udid>
```

The runner then stays for the next calls, and stops after 10 minutes with
no call. At the end of a test, stop it before you shut the simulator down:
a runner that still runs can boot the simulator again.

```sh
npx @rootnative/loupe runner stop --device <udid>
```

`devices` shows the state of the runner of each simulator.

Run one loupe for each simulator at a time. Two loupe installs, or one with
two `LOUPE_STATE_DIR` folders, run the same runner app, so each start of a
runner stops the other's. The other loupe's call then fails with
`tool_failed`, and its next call starts its runner again.

## A slow Mac

On a slow or busy Mac, an iOS command can take minutes, and the progress
lines show that it still runs. When a link moves the app late, `expo-open`
opens it again (`opens` and `reopens` in its result), and `sweep` gives that
screen `timeout`. Then give a longer `--timeout` or `--wait-timeout`.

## The safe area needs the probe

iOS gives loupe no safe area, so loupe reads it from the
[probe](../packages/probe/README.md) in your app. With no probe:

- `insets` gives `unsupported`.
- `measure` takes the whole screen as the safe area
  (`safeAreaSource: "none"`).
- The `inset` rule doesn't run, and the check fails.

## Language and RTL

- loupe reads the buttons that close an alert in English. On a simulator in
  another language, `dismiss` closes no alert.
- loupe finds the scroll bars by their English name, or else by their shape
  and place in the scroll view.
- `expo-rtl` turns only what React Native lays out. A native UIKit part,
  such as a native tab bar, keeps the direction of the simulator's
  language. To check such a part in RTL, set an RTL language on the
  simulator. Then the two English names above stop working.

## Alerts and the passcode sheet of iOS

iOS shows some questions itself, over the app: a permission alert, such as
the one for the location, and the passcode sheet of an app that asks for Face
ID or the passcode. They aren't in the tree of the app. loupe finds them:

- `ui` names the alert and its buttons in `warnings`.
- `tap`, `double-tap` and `hold` touch only the alert or the sheet while it
  shows. To give a permission, tap the button by its label, for example
  `loupe tap --label "Allow While Using App"`. A touch beside it, or a name
  that isn't in it, gives `app_not_in_front` with the buttons.
- `swipe`, `drag` and `scroll-to` give `app_not_in_front`, and so do `type`
  and `key` with an alert that has no field.
- `check` gives `app_not_in_front` too: the rules read the tree of the app,
  so they could pass on a screen that a person can't use. A `sweep` fails
  that screen with the same code, keeps its screenshot, and goes on. So does
  `measure` for the colours of a line and for the ink, because an alert dims
  the app.
- On the passcode sheet, `type` and `key enter` go to its field. A simulator
  with no passcode takes any text.
- `dismiss` closes both. A permission then gets a no, and the app that asked
  for the passcode gets a cancel.
- iOS shows the passcode sheet in portrait, also over an app in landscape.
  There, loupe can't place a touch on it: `type`, `key` and `dismiss` work,
  and for a `tap`, run `loupe rotate portrait` first.

A website can ask a second time: after the alert of iOS, Safari shows its own
for the site. That one is in the tree of Safari, so `tap` finds it as any
button.

## Known limits

- `pinch` and `drag --shot` give `unsupported`. `drag` with no `--shot`
  works.
- `key` presses only home, enter, tab, space and delete.
- The first keyboard after a new start of an app can drop keys. So `type`
  sends the first character alone, then the rest, and reads the field after
  it. When only a part of the text is there, `type` gives a warning with what
  the field holds.
- iOS can cover a password field with its own strong password after the
  first character. The field then takes no more text, and `type` gives the
  same warning.
- `dismiss` closes an alert of iOS or of the app, the passcode sheet, the
  share sheet, Safari's search intro, and the app's own menu or sheet. It
  doesn't close the keyboard: iOS can't hide it with a key.
- In the icon view of the file picker, only the icon of a file takes a tap,
  not its name. So a `tap` by name goes to the icon there. A `tap` by point
  goes where you send it.
