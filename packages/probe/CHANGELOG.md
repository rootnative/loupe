# Changelog

All notable changes to `@rootnative/loupe-probe` are in this file. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/). Versions follow modified semver: a breaking change bumps the middle digit (`0.1.0`), and fixes and additions bump the last digit (`0.0.2`).

## [Unreleased]

### Added

- **The frame of each view with a `hitSlop`.** Views with one name and different `hitSlop`s, such as a "Send" button in three sizes, gave loupe no way to tell them apart, so its touch-target rule gave a warning, not a finding. Now the probe reports each view's `frame` in the window, and its own `origin`, so loupe can take the view whose frame is the element's. A view outside the window, such as a row of a long list, is left out. The probe measures a view only where a read gives its frame at once: in the New Architecture and on the web. In the old architecture the report has no frames, as before. Older versions of loupe ignore the new fields.

## [0.0.0-alpha.10] - 2026-12-10

On a web page, the probe stays at the corner of the browser's view when the document scrolls, and it reports the box of each link that is larger than its text. So loupe keeps the right page frame after a scroll, and measures a button that is a link by its box. The probe also says when a see-through modal is in front.

### Added

- **On a web page, the probe reports the box of each link that is larger than its text.** Safari's tree gives a link the frame of its text, not of its box. So a button that renders as a link, such as `<Link asChild>` around a button, looks as small as its text, and loupe's touch-target rule reported it. The report now has `links`: the `aria-label` or the text of each such link, and the width and height of its box, 200 at most, with `linksCut: true` when there are more. A link whose box is its text, such as a link in a sentence, stays out, so the label stays small on a page with many links. Native apps don't change.

- **The probe says when a see-through modal is in front.** A stack of react-native-screens that shows a `transparentModal` or a `containedTransparentModal` in front keeps the screen below it, and on Android that screen stays in the tree. The report now has `seeThrough: true` then, so loupe can warn that its rules check the screen below too.

### Fixed

- **The probe stays at the top-left corner of the browser's view when the document scrolls.** On a page that scrolls its document, not a view inside it, the probe sat at the top of the document, and a scroll moved it off the screen. loupe takes the probe's place as the page's corner, so after a scroll it saw a page a few points tall, and `check` passed a screen that it didn't check. Now, on the web, the probe has `position: fixed` at the corner of the view. A page that scrolls inside a view, and native apps, don't change.

## [0.0.0-alpha.9] - 2026-12-05

The probe keeps its 1 × 1 size on a web page whose stylesheet styles views by depth. On iOS, a native modal hides the probe of the app's root, so you can render one more probe in the modal's screen: loupe reads the last probe of the tree, and the README says how.

### Fixed

- **The probe stays a 1 × 1 view on a web page when a stylesheet rule of the app reaches it.** A rule by depth under `#root`, such as `#root>div>div>div { position: relative; min-height: 100vh }`, beats the runtime's classes, because an id selector is stronger than a class. The probe then grew to a blank box one screen tall at the end of the page, and loupe saw a page one screen taller than the app. Now, on the web, the probe sets its own position and size as inline declarations with `!important`, which no stylesheet rule beats. Native apps don't change.

## [0.0.0-alpha.8] - 2026-12-04

The probe reports the `hitSlop` of a view that shows after its route opens. It also works in the web build of an app, on the web dev server: the README has a new part, "The web build".

### Fixed

- **The probe reports the `hitSlop` of a view that shows after its route opens.** The probe read the views only after its own renders: when the route, the window or the colour scheme changed. A view that mounted later on the same route, such as a sheet, a menu or a row of chips, stayed out of the report, so loupe's touch-target rule gave it a false finding. Now the probe also reads the views 200 ms after React changes the app's views, at most once in that time.

## [0.0.0-alpha.7] - 2026-12-02

No change in the probe since 0.0.0-alpha.6. Its README now says that `route` is the path of the screen, as your links name it.

## [0.0.0-alpha.6] - 2026-12-01

The probe reports only the views of the screens that show, and it says when its list of `hitSlop` views is cut.

### Added

- **`hitSlopsCut` in the report.** It is `true` when `hitSlops` stopped at its limit of 200 views, so loupe can say that a view with a `hitSlop` can be missing. It is left out otherwise.

### Fixed

- **The probe reports only the views of the screens that show.** A stack navigator keeps each screen of its history mounted, and the probe read them all. In an app with many screens, the views of the screen in front fell past the limit of 200, and a view of a screen behind could match an element in front by its name, so loupe's touch-target rule gave false findings. Now, with react-native-screens (React Navigation's native stack, Expo Router), the probe reads only the screen in front of each stack and the screen below a transparent modal, and it skips each inactive screen of a container, such as tabs. With another navigator, it reads each mounted screen, as before.

## [0.0.0-alpha.5] - 2026-11-30

The probe reports the `hitSlop` of each view, and it takes the theme of an app that keeps its own.

### Added

- **A `colorScheme` prop for an app that keeps its own theme.** Pass the theme that the app shows, for example a theme that a button switches. The probe then reports it as `colorScheme` in place of the system's colour scheme, so loupe sees the theme of the app.
- **The probe reports the `hitSlop` of each view.** In development, after each of its renders, it reads the app's React tree through the React DevTools hook that React Native installs, and reports each view with a `hitSlop` and a `testID`, an accessibility label or text inside it, as `hitSlops`. loupe adds each `hitSlop` to the size of the matching element in its touch-target rule. With no hook, or when the read fails, the field is left out, and the app goes on as before.

## [0.0.0-alpha.4] - 2026-11-30

No change since 0.0.0-alpha.3.

## [0.0.0-alpha.3] - 2026-11-28

No change since 0.0.0-alpha.2.

## [0.0.0-alpha.2] - 2026-11-25

No change since 0.0.0-alpha.1.

## [0.0.0-alpha.1] - 2026-11-24

### Added

- **`<LoupeProbe />`**. Render it once, inside your `SafeAreaProvider`. In development it gives loupe the safe-area insets, the window size, the scale, the layout direction, the colour scheme, and the `route` that you pass. It renders nothing in a release build.
- Peer dependencies: `react` 18 or later, `react-native` 0.73 or later, and `react-native-safe-area-context` 4 or later.

[unreleased]: https://github.com/rootnative/loupe/compare/loupe@0.0.0-alpha.10...HEAD
[0.0.0-alpha.10]: https://github.com/rootnative/loupe/releases/tag/loupe@0.0.0-alpha.10
[0.0.0-alpha.9]: https://github.com/rootnative/loupe/releases/tag/loupe@0.0.0-alpha.9
[0.0.0-alpha.8]: https://github.com/rootnative/loupe/releases/tag/loupe@0.0.0-alpha.8
[0.0.0-alpha.7]: https://github.com/rootnative/loupe/releases/tag/loupe@0.0.0-alpha.7
[0.0.0-alpha.6]: https://github.com/rootnative/loupe/releases/tag/loupe@0.0.0-alpha.6
[0.0.0-alpha.5]: https://github.com/rootnative/loupe/releases/tag/loupe@0.0.0-alpha.5
[0.0.0-alpha.4]: https://github.com/rootnative/loupe/releases/tag/loupe@0.0.0-alpha.4
[0.0.0-alpha.3]: https://github.com/rootnative/loupe/releases/tag/loupe@0.0.0-alpha.3
[0.0.0-alpha.2]: https://github.com/rootnative/loupe/releases/tag/loupe@0.0.0-alpha.2
[0.0.0-alpha.1]: https://github.com/rootnative/loupe/releases/tag/loupe@0.0.0-alpha.1
