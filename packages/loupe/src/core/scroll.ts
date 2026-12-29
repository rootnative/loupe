import { findNode } from './element'
import { LoupeError } from './errors'
import { type Axis, isExpoGoOverlay, scrollsAlong, type UiNode } from './ui'
import {
  areaRect,
  intersection,
  type Point,
  type Rect,
  rectBottom,
  type Platform,
  rectRight,
  type Size,
} from './units'

/** Where new content comes from: `down` shows what is below. */
export const DIRECTIONS = ['down', 'up', 'left', 'right'] as const

export type ScrollDirection = (typeof DIRECTIONS)[number]

export function axisOf(direction: ScrollDirection): Axis {
  return direction === 'down' || direction === 'up' ? 'y' : 'x'
}

export function oppositeOf(direction: ScrollDirection): ScrollDirection {
  switch (direction) {
    case 'down':
      return 'up'
    case 'up':
      return 'down'
    case 'left':
      return 'right'
    case 'right':
      return 'left'
  }
}

/** The share of the scroll view that one scroll moves. */
export const SCROLL_SHARE = 0.6

/** The share of the last, short scroll that brings a cut element in. */
export const NUDGE_SHARE = 0.3

export function everyNode(nodes: readonly UiNode[]): UiNode[] {
  return nodes.flatMap((node) => [node, ...everyNode(node.children ?? [])])
}

export function namesOf({ text, label, hint, id }: UiNode) {
  return [text, label, hint, id]
}

export function isNamed(node: UiNode): boolean {
  return namesOf(node).some(Boolean)
}

function area({ width, height }: Rect): number {
  return width * height
}

/**
 * The least part of a scroll view on the screen, along each axis, that
 * loupe drags, in dp (pt on iOS): less leaves no room for a drag.
 */
export const MIN_SHOWN = 40

/** True for a scroll view with at least `MIN_SHOWN` on the screen. */
function canDrag(node: UiNode, screen: Rect): boolean {
  const shown = node.scrollable ? intersection(node.frame, screen) : null
  return shown !== null && shown.width >= MIN_SHOWN && shown.height >= MIN_SHOWN
}

/**
 * The part of `frame` on the screen, or in the part of it that `screen`
 * gives as a rect; the whole frame when none shows.
 */
export function shownFrame(frame: Rect, screen: Size | Rect): Rect {
  return intersection(frame, areaRect(screen)) ?? frame
}

/**
 * The scroll view to drag. With an id, that element, which must scroll.
 * Else the scroll views with at least `MIN_SHOWN` on the screen that scroll
 * along the direction (all of them when none does), without one of those
 * inside it: the largest of these. Null when the screen has no scroll view.
 */
export function scrollViewFor(
  nodes: readonly UiNode[],
  direction: ScrollDirection,
  screen: Size | Rect,
  platform: Platform,
  id?: string,
): UiNode | null {
  if (id !== undefined) {
    const named = findNode(
      nodes,
      { by: 'id', value: id },
      screen,
      'Name the scroll view by another id.',
    )
    if (!named.scrollable) {
      throw new LoupeError(
        'element_not_found',
        `The element with the id ${JSON.stringify(id)} doesn't scroll.`,
      )
    }
    return named
  }

  const screenRect = areaRect(screen)
  const scrollers = everyNode(nodes).filter((node) => canDrag(node, screenRect))
  const along = scrollers.filter(
    (node) => scrollsAlong(node, platform) === axisOf(direction),
  )
  const candidates = along.length > 0 ? along : scrollers
  const innermost = candidates.filter((node) => {
    const inside = new Set(everyNode(node.children ?? []))
    return !candidates.some((other) => inside.has(other))
  })
  return innermost.reduce<UiNode | null>(
    (best, node) =>
      !best || area(node.frame) > area(best.frame) ? node : best,
    null,
  )
}

/** Two scroll views with edges this close are one place, in dp (pt on iOS). */
const SAME_PLACE = 0.5

export function near(a: number, b: number): boolean {
  return Math.abs(a - b) <= SAME_PLACE
}

export function isSameFrame(a: Rect, b: Rect): boolean {
  return (
    near(a.x, b.x) &&
    near(a.y, b.y) &&
    near(a.width, b.width) &&
    near(a.height, b.height)
  )
}

/**
 * True for one scroll view in two readings. Its place doesn't count: a
 * scroll of the view around it moves it.
 */
export function isSameView(a: UiNode, b: UiNode): boolean {
  return (
    a.type === b.type &&
    a.id === b.id &&
    near(a.frame.width, b.frame.width) &&
    near(a.frame.height, b.frame.height)
  )
}

/** For each node that `isTarget` takes, the nodes around it, from the inside out. */
export function nodesAround(
  nodes: readonly UiNode[],
  isTarget: (node: UiNode) => boolean,
): UiNode[][] {
  const found: UiNode[][] = []
  const walk = (list: readonly UiNode[], around: UiNode[]) => {
    for (const node of list) {
      if (isTarget(node)) found.push(around)
      walk(node.children ?? [], [node, ...around])
    }
  }
  walk(nodes, [])
  return found
}

/**
 * The scroll views that can bring an element into view, from the inside
 * out: the ones around the first element that `isTarget` takes. When none
 * holds such an element, for example because Android's tree leaves out what
 * doesn't show, the view of `scrollViewFor` and the ones around it. A view
 * with the frame of the one inside it is left out: Safari's tree has a web
 * view in a web view.
 */
export function scrollViewsFor(
  nodes: readonly UiNode[],
  direction: ScrollDirection,
  screen: Size | Rect,
  platform: Platform,
  isTarget: (node: UiNode) => boolean,
): UiNode[] {
  const screenRect = areaRect(screen)
  const along = (around: readonly UiNode[]) =>
    around.filter(
      (node) =>
        canDrag(node, screenRect) &&
        scrollsAlong(node, platform) === axisOf(direction),
    )
  const holders = nodesAround(nodes, isTarget)
    .map(along)
    .find((views) => views.length > 0)
  const first = holders
    ? null
    : scrollViewFor(nodes, direction, screen, platform)
  const views =
    holders ??
    (first
      ? [first, ...along(nodesAround(nodes, (node) => node === first)[0] ?? [])]
      : [])
  return views.filter((view, index) => {
    const inside = views[index - 1]
    return !inside || !isSameFrame(inside.frame, view.frame)
  })
}

/**
 * The frames of the scroll views inside `view` that scroll along the
 * direction too: each takes a drag that starts on it.
 */
export function scrollersInside(
  view: UiNode,
  direction: ScrollDirection,
  platform: Platform,
): Rect[] {
  return everyNode(view.children ?? [])
    .filter(
      (node) =>
        node.scrollable && scrollsAlong(node, platform) === axisOf(direction),
    )
    .map(({ frame }) => frame)
}

/** The start and the end of a rect along one axis. */
export function span(
  { x, y, width, height }: Rect,
  axis: Axis,
): [number, number] {
  return axis === 'x' ? [x, x + width] : [y, y + height]
}

/**
 * The longest stretch of content with no named element that a page with all
 * its elements has, in pt: a margin, an image, the room for a tab bar. The
 * recorded pages end with up to 134 pt.
 */
const MOST_EMPTY = 150

/**
 * True when the tree has each element that a scroll in `direction` can bring
 * into `shown`, the part of `view` on the screen. XCUITest also gives what is
 * past the edge. A virtual list leaves out the rows that it didn't render yet,
 * but the frame of its content, the longest child of the scroll view, goes on
 * there with nothing in it. uiautomator gives nothing past the edge, and a
 * native list or a web page has no such frame, so loupe can't tell there.
 */
export function holdsRest(
  view: UiNode,
  shown: Rect,
  direction: ScrollDirection,
  platform: Platform,
): boolean {
  if (platform !== 'ios' || view.type !== 'scrollView') return false
  const axis = axisOf(direction)
  const lengthOf = ({ frame }: UiNode) => {
    const [start, end] = span(frame, axis)
    return end - start
  }
  const [content] = (view.children ?? [])
    .filter((child) => child.children?.length)
    .sort((a, b) => lengthOf(b) - lengthOf(a))
  if (!content) return false

  // A wrapper with an id holds the whole list, so only the deepest names count.
  const deepestNamed = (node: UiNode): UiNode[] => {
    if (node.scrollable && scrollsAlong(node, platform) === axis) return []
    const inside = (node.children ?? []).flatMap(deepestNamed)
    return inside.length === 0 && isNamed(node) ? [node] : inside
  }
  const [start, end] = span(content.frame, axis)
  const [first, last] = span(shown, axis)
  const isForward = direction === 'down' || direction === 'right'
  const [from, to] = isForward ? [last, end] : [start, first]
  let reached = from
  for (const [head, tail] of deepestNamed(content)
    .map(({ frame }) => span(frame, axis))
    .sort(([a], [b]) => a - b)) {
    if (tail <= reached) continue
    if (Math.min(head, to) - reached > MOST_EMPTY) return false
    reached = tail
  }
  return to - reached <= MOST_EMPTY
}

/**
 * How far an element is past the edge of the view where a scroll in
 * `direction` takes content out. Negative when it isn't past it.
 */
export function distancePassed(
  element: Rect,
  view: Rect,
  direction: ScrollDirection,
): number {
  switch (direction) {
    case 'down':
      return view.y - rectBottom(element)
    case 'up':
      return element.y - rectBottom(view)
    case 'right':
      return view.x - rectRight(element)
    case 'left':
      return element.x - rectRight(view)
  }
}

function isWithin(value: number, [start, end]: [number, number]): boolean {
  return value >= start && value <= end
}

/** The narrowest strip beside a scroll view that a drag starts in, in dp (pt on iOS). */
const MIN_STRIP = 8

/**
 * Where a drag that starts at `start` along `axis` lies on the other axis:
 * the middle of `frame`, or of the widest strip beside the scroll views in
 * `inside` when one of them is in the middle. With no such strip, the
 * middle.
 */
function clearOf(
  frame: Rect,
  axis: Axis,
  start: number,
  inside: readonly Rect[],
): number {
  const across: Axis = axis === 'x' ? 'y' : 'x'
  const [first, last] = span(frame, across)
  const middle = (first + last) / 2
  const taken = inside
    .filter((rect) => isWithin(start, span(rect, axis)))
    .map((rect) => span(rect, across))
    .sort(([a], [b]) => a - b)
  if (!taken.some((part) => isWithin(middle, part))) return middle

  let widest = { width: MIN_STRIP, middle }
  let free = first
  for (const [from, to] of [...taken, [last, last] as const]) {
    const end = Math.min(from, last)
    if (end - free > widest.width) {
      widest = { width: end - free, middle: (free + end) / 2 }
    }
    free = Math.max(free, to)
  }
  return widest.middle
}

/**
 * The start and the end of a drag that scrolls `frame` by `share` of its
 * length, centred in it. To show what is below, the touch moves up. It
 * starts beside the scroll views in `inside` where it can (`clearOf`).
 */
export function scrollStroke(
  frame: Rect,
  direction: ScrollDirection,
  share = SCROLL_SHARE,
  inside: readonly Rect[] = [],
): { from: Point; to: Point } {
  const axis = axisOf(direction)
  const [first, last] = span(frame, axis)
  const forward = direction === 'down' || direction === 'right'
  const at = (part: number) => first + (last - first) * part
  const start = at(forward ? 0.5 + share / 2 : 0.5 - share / 2)
  const end = at(forward ? 0.5 - share / 2 : 0.5 + share / 2)
  const across = clearOf(frame, axis, start, inside)
  const point = (value: number): Point =>
    axis === 'y' ? { x: across, y: value } : { x: value, y: across }
  return { from: point(start), to: point(end) }
}

/**
 * What the scroll view shows, as text: each node that has a part in
 * `frame`, with its frame. Two equal readings mean the view didn't move.
 * In Expo Go (`app`), its own overlay doesn't count.
 */
export function viewContent(
  nodes: readonly UiNode[],
  frame: Rect,
  platform: Platform,
  app?: string,
): string {
  const rows: unknown[][] = []
  const walk = (list: readonly UiNode[]) => {
    for (const node of list) {
      if (isExpoGoOverlay(node, app, platform)) continue
      if (intersection(node.frame, frame) !== null) {
        const { type, text, label, id } = node
        const { x, y, width, height } = node.frame
        rows.push([type, text, label, id, x, y, width, height])
      }
      walk(node.children ?? [])
    }
  }
  walk(nodes)
  return JSON.stringify(rows)
}

/**
 * How far a scroll in the direction can move the element before the view
 * cuts it at the other edge.
 */
export function roomInView(
  element: Rect,
  view: Rect,
  direction: ScrollDirection,
): number {
  switch (direction) {
    case 'down':
      return element.y - view.y
    case 'up':
      return rectBottom(view) - rectBottom(element)
    case 'right':
      return element.x - view.x
    case 'left':
      return rectRight(view) - rectRight(element)
  }
}

/** The length of the view that one short scroll moves (`NUDGE_SHARE`). */
export function nudgeLength(view: Rect, direction: ScrollDirection): number {
  return NUDGE_SHARE * (axisOf(direction) === 'y' ? view.height : view.width)
}

/**
 * True when the element touches the edge of the scroll view where new
 * content comes in: the view can cut it there.
 */
export function cutAtIncomingEdge(
  element: Rect,
  view: Rect,
  direction: ScrollDirection,
  tolerance: number,
): boolean {
  switch (direction) {
    case 'down':
      return rectBottom(element) >= rectBottom(view) - tolerance
    case 'up':
      return element.y <= view.y + tolerance
    case 'right':
      return rectRight(element) >= rectRight(view) - tolerance
    case 'left':
      return element.x <= view.x + tolerance
  }
}
