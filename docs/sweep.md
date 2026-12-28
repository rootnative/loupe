# Check many screens: sweep

`sweep` opens each link in each orientation and theme, checks each screen
with the [rules](rules.md), and writes a report.

```sh
npx @rootnative/loupe sweep \
  --url "exp://127.0.0.1:8081/--/settings" \
  --url "exp://127.0.0.1:8081/--/profile" \
  --orientation portrait,landscape-left \
  --theme light,dark \
  --app host.exp.exponent
```

The [command reference](commands.md#sweep) lists each option.

## What it writes

A sweep writes `loupe-sweep/report.json`, a screenshot of each screen, and a
contact sheet of each variant. `--out` gives another folder. A red frame on
the contact sheet marks a screen that failed. At the end, loupe puts the
orientation and the theme back. On Android, it also turns auto-rotate on
again when it was on before.

With `--scroll`, loupe also checks each screen once more after it scrolls
it down.

## How loupe waits for each screen

When the app's [probe](../packages/probe/README.md) gives its `route`,
loupe waits after each link until the app shows the route of that link, so
each check is of the right screen. The route of a link is its path:
`myapp://settings` and `exp://127.0.0.1:8081/--/settings` both give
`/settings`. A web link gives no route. With no probe route, loupe waits
only until the screen changes after each link.

A screen that waits for data and shows a still skeleton can pass: loupe
takes a screen that keeps still as ready. Look at the contact sheet. To
check such a screen again, run `wait --text` with a text of the loaded
screen, then `check`.

## A long list of links

For a long list, `--reload-every 10` stops the app before each 10th link,
so stacked screens don't slow it down. After each restart, loupe waits up
to 2 minutes for the route of the link.

## A link that the app drops

An app can drop a link and stay on the screen before it. With `--app`, when
the route of a link doesn't come and the probe still shows the route from
before the link, loupe stops the app and opens the link again. The screen
gets `reloaded` and a warning.

## Both layout directions

With `--app`, `--direction ltr,rtl` checks each screen in both layout
directions.

- In Expo Go, loupe sets each one in `app.json`, as `expo-rtl` does, and
  puts the file back at the end.
- For another React Native app, loupe sets React Native's forceRTL flag, as
  `rtl` does, and removes the flag at the end. On Android that needs a
  debug build.
