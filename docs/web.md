# The web build

loupe checks the web build of a React Native app in Chrome on an Android
emulator and in Safari on an iOS simulator. It works with react-native-web
and with `@rootnative/web`.

## Start

Start the web dev server with `npx expo start --web`, and give loupe the
links of its pages, such as `http://localhost:8081/settings`. The app id is
the browser: `com.android.chrome` on an Android emulator, and
`com.apple.mobilesafari` on an iOS simulator.

## How it works

- **The dev server only.** The [probe](../packages/probe/README.md#the-web-build)
  renders only in a development build, so use the web dev server, not an
  export. With no probe, loupe finds the page in Chrome, and in Safari when
  the page doesn't scroll its document, but it can't wait for the route of a
  link.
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

## Known limits

- In Safari, `overflow` doesn't find an element that the page's edge cuts.
- In Chrome, `@rootnative/web` joins sibling texts into one element, so a
  rule can't measure each text there.
- RTL (`sweep --direction`, `rtl`) doesn't work for a page.
