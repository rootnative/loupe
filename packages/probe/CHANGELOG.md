# Changelog

All notable changes to `@rootnative/loupe-probe` are in this file. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/). Versions follow modified semver: a breaking change bumps the middle digit (`0.1.0`), and fixes and additions bump the last digit (`0.0.2`).

## [Unreleased]

## [0.1.6] - 2026-12-31

### Added

- On Android, the report has a `scrolls` field: each vertical scroll view whose content is higher than it, with the lowest views in it and the distance from each to the end of the content. The Android tree gives no scroll position, and loupe takes from this field if a scroll view shows the end of its content. It needs the New Architecture. An older loupe ignores the field.

### Fixed

- The report left out each view outside the window. The probe reads the views after a change of React, and a scroll is no such change, so a view that a scroll brought to the screen was missing from the report. loupe then failed `touch-target` for a control whose `hitSlop` makes it large enough, such as a switch of 32 dp. On iOS, it also didn't check a tab or a `Pressable` with no role after a scroll. `hitSlops` and `pressables` now hold the views in the window first, then the ones nearest to it, up to the same limits. Update loupe too: an older one can match a view outside the window to an element with the same name.

## [0.1.5] - 2026-12-30

No change in the probe. It has the version of loupe, because the two packages release together.

## [0.1.4] - 2026-12-30

No change in the probe. It has the version of loupe, because the two packages release together.

## [0.1.3] - 2026-12-29

No change in the probe. It has the version of loupe, because the two packages release together.

## [0.1.2] - 2026-12-28

### Added

- The report has a `turned` field: each view in a turned view, with its names and its frame. A turned view has a `rotate`, a `skew` or a `matrix` in its `transform`, and it turns the views in it too. The UI tree gives each of them the box around it, which can be larger than the view. `turnedCut` says when the list stopped at its limit of 50 views. An older loupe ignores both fields.
- On iOS, the report has a `pressables` field: each view that takes a press which the iOS tree doesn't show, with its names and its frame. React Native gives iOS no trait for a tab, a radio button, a checkbox, a menu item or a `Pressable` with no role, so the tree shows them as plain views. `pressablesCut` says when the list stopped at its limit of 100 views. An older loupe ignores both fields.

### Fixed

- The report gave nothing for a text input in a pressable that focuses it, as many text field components have. So loupe measured the input alone, about 24 dp high, and failed `touch-target` for a field that a finger can hit. `hitSlops` now holds such an input, and its `hitSlop` reaches to the edges of the pressable. The pressable must have `accessible={false}` (on the web, no keyboard stop), one text input in it, and a height of 96 dp at most. This works with an older loupe too.

## [0.1.1] - 2026-12-22

### Fixed

- On a screen whose views move, such as during a scroll, the probe read the views again after each of its own updates. React stopped that loop with "Maximum update depth exceeded", and its red error toast covered the bottom of the app, where a screenshot and a check saw it as part of the app. The probe now reads the views when the route, the theme, the safe area or the window changes, and 200 ms after each change of the app's views.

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

[unreleased]: https://github.com/rootnative/loupe/compare/loupe@0.1.5...HEAD
[0.1.6]: https://github.com/rootnative/loupe/releases/tag/loupe@0.1.6
[0.1.5]: https://github.com/rootnative/loupe/releases/tag/loupe@0.1.5
[0.1.4]: https://github.com/rootnative/loupe/releases/tag/loupe@0.1.4
[0.1.3]: https://github.com/rootnative/loupe/releases/tag/loupe@0.1.3
[0.1.2]: https://github.com/rootnative/loupe/releases/tag/loupe@0.1.2
[0.1.1]: https://github.com/rootnative/loupe/releases/tag/loupe@0.1.1
[0.1.0]: https://github.com/rootnative/loupe/releases/tag/loupe@0.1.0
[0.0.3]: https://github.com/rootnative/loupe/releases/tag/loupe@0.0.3
[0.0.2]: https://github.com/rootnative/loupe/releases/tag/loupe@0.0.2
[0.0.1]: https://github.com/rootnative/loupe/releases/tag/loupe@0.0.1
