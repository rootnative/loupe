# Changelog

All notable changes to `@rootnative/loupe-probe` are in this file. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/). Versions follow modified semver: a breaking change bumps the middle digit (`0.1.0`), and fixes and additions bump the last digit (`0.0.2`).

## [Unreleased]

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

[unreleased]: https://github.com/rootnative/loupe/compare/loupe@0.0.0-alpha.5...HEAD
[0.0.0-alpha.5]: https://github.com/rootnative/loupe/releases/tag/loupe@0.0.0-alpha.5
[0.0.0-alpha.4]: https://github.com/rootnative/loupe/releases/tag/loupe@0.0.0-alpha.4
[0.0.0-alpha.3]: https://github.com/rootnative/loupe/releases/tag/loupe@0.0.0-alpha.3
[0.0.0-alpha.2]: https://github.com/rootnative/loupe/releases/tag/loupe@0.0.0-alpha.2
[0.0.0-alpha.1]: https://github.com/rootnative/loupe/releases/tag/loupe@0.0.0-alpha.1
