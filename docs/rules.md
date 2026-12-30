# The rules

`check` and `sweep` run these rules. They look only at what shows: an
element that its scroll view hides isn't checked. A screen with no element
that has text, a label or a touch fails the check: it can be blank or
loading.

With the probe of this version, loupe knows the elements in a turned view:
one with a `rotate`, a `skew` or a `matrix` in its `transform`. The tree
gives such an element the box around it, which can be larger than what
shows. So `inset` and `overflow` give a warning for it, not a finding, and
`touch-target` warns that the element can be smaller than its box.

Each finding gives the element and its numbers in dp (pt on iOS). To run
only some rules, give `--rules`, for example `--rules inset,overflow`.

## `inset`

An element with text, a label, or a touch fails when it sits under a system
bar or the cutout, or outside the safe area.

- Inside a scroll view, the edges along its axis don't count, because
  content scrolls under the bars. The bottom edge counts again when the view
  shows the end of its content: no scroll brings an element out from under
  the bar there. So run `check` again after `scroll-to` the last element.
- The Android tree gives no scroll position. There, loupe knows the end from
  the probe of this version, in the New Architecture. One of the last
  elements needs a `testID`, a label or a text that no other element in the
  scroll view has. Without that, the bottom edge doesn't count. On Android 11
  (API level 30) the tree ends above the bottom bar, so no rule sees an
  element under it.
- On iOS the rule runs only with the
  [probe](../packages/probe/README.md): with none, it doesn't run, and the
  check fails.
- The panel of a drawer, a sheet or a bar can fill an inset on purpose. So
  a view with only a label, no text and no touch, that holds other elements,
  doesn't count at an edge of the screen that it touches. The elements in it
  count.
- On iOS the rules leave out the on-screen keyboard: its keys fill the
  insets on purpose. A toolbar of the app over the keys counts.
- On iOS a tab bar's own frame doesn't count. UIKit draws the bar down to
  the screen edge, and keeps its items above the home indicator. Each item
  counts.

## `overflow`

An element at a screen edge fails when it's shorter than the elements like
it in its row or column: the edge cuts it.

## `centred`

A text with an element on each side fails when it's more than 4 dp from the
centre of its container. These don't count:

- A caption centred under or over its item.
- A text aligned to the start or the end of a box that fills the space
  between its neighbours.
- An entry of a list beside another one.
- A line of a column of texts that start, or end, at one edge, such as the
  title and the supporting text of a card. The text right above or below
  it, within 24 dp, starts or ends where it does, and has another centre.
  What sits beside such a column can be another part of the layout: a
  navigation rail, or the next card.

To check one element whatever sits beside it, give `check` its text with
`--centred`, its label with `--centred-label`, or its id with
`--centred-id`.

## `touch-target`

An element that you can press fails when it's smaller than 48 × 48 dp
(44 × 44 pt on iOS).

- With the probe, loupe adds the `hitSlop` of each view to its size. When
  the probe stopped at its limit of views with a `hitSlop`, or gave none for
  a screen with a finding, loupe also gives a warning.
- A view that a scroll brings to the screen gets its `hitSlop` too, with the
  probe of this version, when its name and its size match. A view with no
  name gets none after a scroll.
- With no probe, from 40 dp, loupe gives a warning: a `hitSlop` can make it
  whole.
- The elements of one size share a warning line.
- A target in a sentence gets a warning, not a finding: WCAG 2.5.8 exempts
  it from the size rule. loupe takes an element as in a sentence when a
  text holds its frame and holds its name with more words.
- When views with different `hitSlop`s share the element's name, loupe
  takes the view whose frame is the element's, from the probe of this
  version in the New Architecture or on the web. An element whose name the
  tree doesn't show, such as a switch with no label, gets the `hitSlop` of
  the view at its frame too. Else, when only the largest `hitSlop` makes it
  whole, loupe gives a warning, not a finding.
- A text field often has a pressable around its input: a press on the box
  focuses the input. With the probe of this version, in the New
  Architecture or on the web, loupe measures that box. It must have
  `accessible={false}`, one input in it, and a height of 96 dp at most.
  Without it, loupe measures the input alone, and the finding can be wrong.
- On iOS, the tree doesn't show that a tab, a radio button, a checkbox, a
  menu item or a `Pressable` with no role takes a press. loupe checks them
  only with the probe of this version, in the New Architecture. Without it,
  a selected element, such as a tab, gives a warning, and the others give
  no sign.
- In Safari, a link takes the size of its box from the page's probe:
  Safari's tree gives it the frame of its text.

## `mirrored`

In RTL, an element fails when it sits where LTR puts it. The rule runs only
with a saved screen of the other direction:

1. Save the screen in the other direction with `ui --out <file>`.
2. Run `check --mirror-of <file>`.

loupe compares the elements that have the same id, label or text on both
screens, once on each. With no such element, the rule doesn't run, and the
check fails (`ran: false`). This happens when the two directions show two
languages: give the elements a `testID`.

## `truncated`

The screen cuts a text and ends it in "…", because of its `numberOfLines`,
or of `text-overflow` on the web. The tree gives the whole text, so loupe
finds the "…" in a screenshot.

- By default, this gives a warning with each cut text and the place of its
  "…", and the rule passes: an app can cut a text on purpose, for example in
  a card. A sweep puts the warning in its report.
- To make each one a finding, name the rule: `--rules truncated`, or add it
  to your list of rules.
- A text that has "…" or "..." itself doesn't count, and neither does an
  image.
- loupe misses a text that is cut at its side with no "…"
  (`ellipsizeMode="clip"`), and some over a photo or in very small type.

The rule also finds a text that the screen cuts at the top or the bottom
of a line, which happens most at a large text size:

- The box of the text is lower than its line, or a view around the text
  clips it. In the screenshot, the ink of the text reaches the edge of that
  box and stops there. A whole line has rows with no ink above and below
  its glyphs.
- It's a warning by default and a finding with `--rules truncated`, as the
  "…" is. The warning or the finding gives the edge and its `y`.
- A text that runs out of a view which doesn't clip it doesn't count.
- loupe leaves out a text that its scroll view shows only in part, a text
  that another element with a name or a touch covers, and each text of a
  web page.

And it finds a text with no space in it that the screen breaks into two
lines or more, such as the figure "1,23,456.70" with its last digit on the
next line. A person reads two texts there. It's a warning by default too,
because a long word can break on purpose. A figure inside a sentence isn't
found: the screenshot doesn't show where a line of a sentence breaks.
