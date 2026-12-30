<!--
  Absolute URL, not a relative path: this README is the npm package page, and
  npm does not resolve repository-relative image paths.
-->
<img src="https://raw.githubusercontent.com/rootnative/loupe/main/assets/brand/loupe-mark.png" alt="" width="88" height="88" />

# @rootnative/loupe-probe

The in-app helper of [loupe](https://github.com/rootnative/loupe#readme).

Some facts about a screen are known only inside your app: the safe-area
insets of the current orientation, the window size, the layout direction,
and the `hitSlop` of each view. The probe reports them to loupe, in
development only.

## Install

```sh
npm install --save-dev @rootnative/loupe-probe
```

With pnpm, install it with `pnpm add -D @rootnative/loupe-probe`. With
Yarn, install it with `yarn add -D @rootnative/loupe-probe`.

The probe needs `react`, `react-native` and `react-native-safe-area-context`
in your app. It works the same in Expo Go, in a development build and in a
React Native CLI app.

## Use

Render `<LoupeProbe />` once, near the root of your app, inside your
`SafeAreaProvider`:

```tsx
import { LoupeProbe } from '@rootnative/loupe-probe'
import { SafeAreaProvider } from 'react-native-safe-area-context'

export default function App() {
  return (
    <SafeAreaProvider>
      <Navigation />
      <LoupeProbe />
    </SafeAreaProvider>
  )
}
```

Pass the current route, so that loupe can wait for it after each link of a
sweep, and show it in a report:

```tsx
<LoupeProbe route={pathname} />
```

The route is the path of the screen, as your links name it. loupe takes
the path of each link and compares it with the route: for
`myapp://settings` and `exp://127.0.0.1:8081/--/settings`, that's
`/settings`. With Expo Router, pass `usePathname()`. With React
Navigation, make the path from the navigation state with
`getPathFromState` and your linking config.

When your app keeps its own theme state, for example a theme that a button
switches, pass the theme that the app shows. Then loupe sees the app's
theme, not only the system's:

```tsx
<LoupeProbe colorScheme={theme} />
```

Keep the probe on the screen: not in a scroll view, and not in a screen that
is hidden. loupe reads it only while it is on the screen.

On iOS, a native modal hides the views under it from the tree that loupe
reads, the probe too: a screen that React Navigation or Expo Router presents
as `modal`, `transparentModal` or `formSheet`. Render one more probe in the
screen of such a modal, with the same props. When the tree holds two
probes, loupe reads the last one, the top screen.

## What it reports

The probe renders one view of 1 × 1 point at the top-left corner of its
parent. The view draws nothing and takes no touch. Its accessibility label
holds `loupe:` and a short JSON report:

| Field | What it is |
| --- | --- |
| `insets` | The safe-area insets of the current orientation, from the nearest `SafeAreaProvider`. Left out when there is no provider. |
| `window` | The window size. |
| `scale` | Pixels per point (pt on iOS, dp on Android). |
| `direction` | `ltr` or `rtl`. |
| `colorScheme` | `light` or `dark`: the `colorScheme` prop, else the system's. Left out when neither gives one. |
| `route` | The `route` prop, when you pass one. |
| `hitSlops` | Each view with a `hitSlop` and a `testID`, an accessibility label or text inside it: those names, the `hitSlop` of each side, and the view's `frame` in the window. A text input in a pressable that takes the press for it counts too, also with no name: its `hitSlop` reaches to the edges of that pressable. The views in the window come first, then the ones nearest to it, because a scroll can bring those in. 200 at most. Left out when React Native gives no React DevTools hook. |
| `origin` | The probe's own place in the window, in the unit of the frames. Left out when the probe can't measure itself. |
| `hitSlopsCut` | `true` when the app has more than 200 such views, so a view with a `hitSlop` can be missing. Left out otherwise. |
| `links` | On a web page only: each link (`<a href>`, `role="link"`) whose box is larger than its text, with an `aria-label` or text inside it: those names, and the width and height of its box in CSS px. 200 at most. Left out of a native app. |
| `linksCut` | `true` when `links` stopped at 200 links, so a link can be missing. Left out otherwise. |
| `seeThrough` | `true` when a stack of react-native-screens shows a see-through modal in front (`transparentModal`, `containedTransparentModal`). On Android, the screen below it stays in the tree, and loupe's `check` warns that its rules check it too. Left out otherwise. |
| `turned` | Each view in a turned view, with a `testID`, an accessibility label or text inside it: those names, and the view's `frame` in the window. A turned view has a `matrix` in its `transform`, or a `rotate` or a `skew` of an angle other than 0 or of an animated angle. The turned view counts too. A view outside the window is left out. 50 at most. Left out when there is none. |
| `turnedCut` | `true` when `turned` stopped at 50 views, so a view in a turned view can be missing. Left out otherwise. |
| `pressables` | On iOS only: each view that takes a press which the accessibility tree doesn't show, with a `testID`, an accessibility label or text inside it: those names, and the view's `frame` in the window. React Native gives iOS no trait for a tab, a radio button, a checkbox, a menu item or a `Pressable` with no role. A button isn't in the list, because the tree shows it. A view that the probe can't measure is left out. The views in the window come first, then the ones nearest to it. 100 at most. Empty when there is none. |
| `pressablesCut` | `true` when the window has more than 100 such views, so a view that takes a press can be missing. Left out otherwise. |
| `scrolls` | On Android only: each vertical scroll view in the window whose content is higher than it: its `frame`, and in `last` up to 3 of the lowest views in the content. Each of those has one name (`testID`, accessibility label or text) that no other view in the scroll view has, its height, and the distance from its bottom to the end of the content. The Android tree gives no scroll position, so loupe finds one of these views on the screen to know if the content ends there. A list with `inverted` isn't in it. 10 at most. Left out when there is none, and in the old architecture. |

loupe finds the label in the accessibility tree that it reads already, so
the probe needs no network and no port. The label holds these fields and
nothing else from your app. Don't put private data in the route. The
`hitSlops` field holds the text of each view with a `hitSlop`. The
`turned` field holds the text of each view in a turned view. On iOS, the
`pressables` field holds the text of each view in it. On Android, the
`scrolls` field can hold the text of the last views of a scroll view. On
the web, the `links` field holds the text of each link.

A stack navigator keeps each screen of its history mounted. With
react-native-screens (React Navigation's native stack, Expo Router), the
probe reads only the screen in front of each stack, and the screen below a
transparent modal. In a screen container, such as tabs, it skips each
inactive screen. With another navigator, it reads each mounted screen, and
a view of a screen that doesn't show can match an element by its name.

The accessibility tree doesn't show a `hitSlop`, so loupe's touch-target
rule adds each one to the size of the element with the same `testID`,
else the same label, else the same text. When views with different
`hitSlop`s share one name, loupe takes the view whose frame is the
element's. The probe measures a view only where a read gives its frame at
once: in the New Architecture and on the web. In the old architecture,
views with one name and different `hitSlop`s give loupe a warning, not a
finding: give each one its own `testID`. The probe reads the views when
the route, the theme, the safe area or the window changes, and 200 ms
after React changes the app's views. So a view that shows later on the
same route, such as an item of a menu that opens, is in the report a
moment after it shows. A scroll changes no view of React, so the probe
doesn't read again for it: the report already has the views that the scroll
brings in. loupe matches such a view by its name and its size.

A text field often has a pressable around its input, and a press on that
box focuses the input. The tree gives only the input, which can be as low as
one line of text. So the probe reports how far the box reaches past the
input. It takes a pressable with `accessible={false}` (on the web, one with
no keyboard stop), one text input in it, and a height of 96 dp at most. A
taller one, such as a pressable around the whole screen that closes the
keyboard, doesn't count.

Screen readers skip the view: TalkBack and VoiceOver don't read it.

## The web build

The probe also works in the web build of the app, on react-native-web and
on `@rootnative/web`. Give it the route as in the app. On a page, its
window is the page, and loupe finds the page on the screen from the
probe's own place. So on the web, the probe stays at the top-left corner
of the browser's view, also when the document scrolls. Render it outside
a view with a `transform`: the browser puts it at the corner of that view.
It renders only on the web dev server: an export is a release build.

On a page, the probe also reports the box of each link whose box is larger
than its text. Safari's tree gives a link the frame of its text, not of its
box, so a button that renders as a link (`<Link asChild>` around a button)
looks as small as its text there. A link in a sentence has the box of its
text, so the report leaves it out. The probe reads the links at the same
times as the `hitSlop`s.

## Release builds

`LoupeProbe` renders nothing unless `__DEV__` is true, so a release build
shows no probe.

## License

MIT
