# Changelog

All notable changes to `@rootnative/loupe-probe` are in this file. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/). Versions follow modified semver: a breaking change bumps the middle digit (`0.1.0`), and fixes and additions bump the last digit (`0.0.2`).

## [Unreleased]

## [0.1.0] - 2026-12-21

No change in the probe. It has the version of loupe, because the two packages release together.

## [0.0.3] - 2026-12-16

No change in the probe. It has the version of loupe, because the two packages release together.

## [0.0.2] - 2026-12-13

No change in the probe. It has the version of loupe, because the two packages release together.

## [0.0.1] - 2026-12-12

The first stable version. The probe gives loupe the facts about a screen that only your app knows, in development only.

### Added

- **`<LoupeProbe />`.** Render it once, inside your `SafeAreaProvider`. In development it reports the safe-area insets, the window size, the scale, the layout direction, the colour scheme, and the `route` that you pass. It renders nothing in a release build.
- **A `colorScheme` prop** for an app that keeps its own theme. The probe then reports the theme that the app shows, not the system's.
- **The `hitSlop` of each view**, for loupe's touch-target rule. In the New Architecture and on the web, each view comes with its frame, so loupe can tell apart views with one name. With react-native-screens, the probe reads only the screens that show. The list stops at 200 views, and `hitSlopsCut` says so.
- **See-through modals.** The report has `seeThrough: true` while a transparent modal is in front, so loupe can warn that its rules check the screen below too.
- **The web build.** On a page, the probe stays at the corner of the browser's view, and it reports the box of each link that is larger than its text.
- Peer dependencies: `react` 18 or later, `react-native` 0.73 or later, and `react-native-safe-area-context` 4 or later.

[unreleased]: https://github.com/rootnative/loupe/compare/loupe@0.1.0...HEAD
[0.1.0]: https://github.com/rootnative/loupe/releases/tag/loupe@0.1.0
[0.0.3]: https://github.com/rootnative/loupe/releases/tag/loupe@0.0.3
[0.0.2]: https://github.com/rootnative/loupe/releases/tag/loupe@0.0.2
[0.0.1]: https://github.com/rootnative/loupe/releases/tag/loupe@0.0.1
