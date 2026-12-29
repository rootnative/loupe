import { type Cover, type CoverLookup, MIN_BESIDE } from './element'
import {
  axisOf,
  everyNode,
  isSameFrame,
  MIN_SHOWN,
  near,
  nodesAround,
  NUDGE_SHARE,
  SCROLL_SHARE,
  type ScrollDirection,
  span,
} from './scroll'
import { type Axis, scrollsAlong, type UiNode } from './ui'
import {
  areaRect,
  containsRect,
  intersection,
  type Platform,
  type Rect,
  rectCentre,
  type Size,
} from './units'

/** The least share of the scroll view that a bar takes across it. */
const MIN_ACROSS = 0.5

/** The most of the scroll view that a bar takes along it, for `likelyCover`. */
const MOST_ALONG = 0.5

/** Frames come from whole px, so a move can differ by this much, in dp (pt on iOS). */
const MOVE_SLACK = 1

/** What a drag can lose before the content follows the touch, in dp (pt on iOS). */
export const TOUCH_SLOP = 24

function lengthOf(rect: Rect, axis: Axis): number {
  return axis === 'y' ? rect.height : rect.width
}

function namesOf({ text, label, hint, id }: UiNode) {
  return [text, label, hint, id]
}

function isNamed(node: UiNode): boolean {
  return namesOf(node).some(Boolean)
}

/** The types and the names of a node and of all in it, as text. */
function shapeOf(node: UiNode): string {
  const shape = (each: UiNode): unknown[] => [
    each.type,
    ...namesOf(each),
    (each.children ?? []).map(shape),
  ]
  return JSON.stringify(shape(node))
}

/**
 * The edge of `shown` that the node lies against: `start` is the top or the
 * left. Undefined for a node at both edges or at none, and for one that is
 * narrow across the scroll view.
 */
function edgeOf(
  { frame }: UiNode,
  shown: Rect,
  axis: Axis,
): 'start' | 'end' | undefined {
  const [start, end] = span(frame, axis)
  const [first, last] = span(shown, axis)
  const atStart = near(start, first)
  if (atStart === near(end, last)) return undefined
  const across = axis === 'y' ? 'x' : 'y'
  const part = intersection(frame, shown)
  return part && lengthOf(part, across) >= MIN_ACROSS * lengthOf(shown, across)
    ? atStart
      ? 'start'
      : 'end'
    : undefined
}

/** The nodes that `keyOf` gives a key that no other node has, by that key. */
function byUniqueKey(
  nodes: readonly UiNode[],
  keyOf: (node: UiNode) => string,
): Map<string, UiNode> {
  const found = new Map<string, UiNode>()
  const twice = new Set<string>()
  for (const node of nodes) {
    const key = keyOf(node)
    if (found.has(key)) twice.add(key)
    found.set(key, node)
  }
  for (const key of twice) found.delete(key)
  return found
}

/**
 * The nodes that move with the content of `view`: none of a scroll view
 * inside it, which can take the drag and move alone. Safari's tree has a web
 * view in a web view, with one frame: these are one scroll view.
 */
function contentOf(view: UiNode): UiNode[] {
  const walk = (nodes: readonly UiNode[]): UiNode[] =>
    nodes.flatMap((node) => [
      node,
      ...(node.scrollable && !isSameFrame(node.frame, view.frame)
        ? []
        : walk(node.children ?? [])),
    ])
  return walk(view.children ?? [])
}

/** How far a node moved the way that a scroll in `direction` moves content. */
function moveOf(
  before: UiNode,
  after: UiNode,
  direction: ScrollDirection,
): number {
  const axis = axisOf(direction)
  const move = span(after.frame, axis)[0] - span(before.frame, axis)[0]
  return direction === 'down' || direction === 'right' ? -move : move
}

/**
 * The bars that a scroll in `direction` left at an edge of the scroll view,
 * by their shape (`shapeOf`), for `coverOf`. `before` and `after` are the
 * scroll view in the readings around the scroll, and `shown` its part on the
 * screen.
 *
 * One reading can't tell what is on top: XCUITest and uiautomator sort the
 * views by their place. But a view of the content moves with the content, so
 * one that moved less is over it: a sticky header, which first moves up to
 * the edge and then stays. The content moved as far as the named view that
 * moved most: uiautomator cuts frames at the edge, which makes a move look
 * shorter, not longer. A bar must keep its length for the same reason. At
 * least half of the other named views must have moved that far too: a view
 * that moves alone, such as an animated one, is no scroll.
 */
export function stayingBars(
  before: UiNode,
  after: UiNode,
  shown: Rect,
  direction: ScrollDirection,
): string[] {
  const axis = axisOf(direction)
  const nameOf = (node: UiNode) => JSON.stringify([node.type, namesOf(node)])
  const oldByName = byUniqueKey(contentOf(before).filter(isNamed), nameOf)
  const moves = new Map<UiNode, number>()
  for (const [name, node] of byUniqueKey(
    contentOf(after).filter(isNamed),
    nameOf,
  )) {
    const twin = oldByName.get(name)
    if (twin) moves.set(node, moveOf(twin, node, direction))
  }
  const moved = Math.max(0, ...moves.values())
  if (moved <= MOVE_SLACK) return []

  const old = everyNode(before.children ?? [])
  const all = everyNode(after.children ?? [])
  const bars = new Map<UiNode, string>()
  for (const node of all) {
    if (!edgeOf(node, shown, axis) || !everyNode([node]).some(isNamed)) continue
    const shape = shapeOf(node)
    const isTwin = (each: UiNode) =>
      each.type === node.type &&
      near(lengthOf(each.frame, axis), lengthOf(node.frame, axis)) &&
      shapeOf(each) === shape
    const [twin, ...more] = old.filter(isTwin)
    if (
      twin &&
      more.length === 0 &&
      all.filter(isTwin).length === 1 &&
      moveOf(twin, node, direction) < moved - MOVE_SLACK
    ) {
      bars.set(node, shape)
    }
  }

  const inBars = new Set(everyNode([...bars.keys()]))
  const others = [...moves].filter(([node]) => !inBars.has(node))
  const along = others.filter(([, move]) => move >= moved - MOVE_SLACK)
  return along.length > 0 && along.length * 2 >= others.length
    ? [...bars.values()]
    : []
}

/**
 * The part of the scroll view that its bars cover. `shapes` are the bars
 * that `stayingBars` found in this or an earlier reading. Undefined when none
 * is at an edge, or when they leave no room for a drag.
 */
export function coverOf(
  view: UiNode,
  shapes: ReadonlySet<string>,
  shown: Rect,
  axis: Axis,
): Cover | undefined {
  if (shapes.size === 0) return undefined
  const bars = everyNode(view.children ?? []).filter(
    (node) => edgeOf(node, shown, axis) && shapes.has(shapeOf(node)),
  )
  return coverWith(view, bars, shown, axis)
}

function coverWith(
  view: UiNode,
  bars: readonly UiNode[],
  shown: Rect,
  axis: Axis,
): Cover | undefined {
  let [start, end] = span(shown, axis)
  for (const bar of bars) {
    const [first, last] = span(bar.frame, axis)
    if (edgeOf(bar, shown, axis) === 'start') start = Math.max(start, last)
    else end = Math.min(end, first)
  }
  if (bars.length === 0 || end - start < MIN_SHOWN) return undefined
  const free =
    axis === 'y'
      ? { ...shown, y: start, height: end - start }
      : { ...shown, x: start, width: end - start }
  return { view, bars: new Set(bars), shown, free }
}

/**
 * The bars of `view` that look like they cover the middle of `part`, the
 * part of `target` that shows, in one reading: for a touch, and before the
 * first drag of a scroll. One reading can't prove it (`stayingBars`), so a
 * bar must have the shape of a sticky header:
 *
 * - It holds a named view, and takes at most half of the scroll view.
 *   uiautomator gives the text of a plain card of React Native beside the
 *   card, not in it. So a card at the edge looks like a bar over its own
 *   text, but it holds nothing. A sticky header holds its content.
 * - On iOS, the content goes on past the edge of the bar. Else the bar can
 *   be the first view of a page that didn't scroll. uiautomator cuts each
 *   frame at the scroll view, so Android's tree can't tell that.
 */
export function likelyCover(
  view: UiNode,
  target: UiNode,
  part: Rect,
  screen: Rect,
  platform: Platform,
): Cover | undefined {
  const axis = scrollsAlong(view, platform)
  const shown = intersection(view.frame, screen)
  if (!axis || !shown || !holds(view, target)) return undefined

  const content = contentOf(view)
  const [first, last] = span(shown, axis)
  const goesOn = {
    start: content.some(
      ({ frame }) => span(frame, axis)[0] < first - MOVE_SLACK,
    ),
    end: content.some(({ frame }) => span(frame, axis)[1] > last + MOVE_SLACK),
  }
  const bars = content.filter((node) => {
    const edge = edgeOf(node, shown, axis)
    return (
      edge !== undefined &&
      (platform === 'android' || goesOn[edge]) &&
      lengthOf(node.frame, axis) <= MOST_ALONG * lengthOf(shown, axis) &&
      everyNode(node.children ?? []).some(isNamed) &&
      intersection(node.frame, part) !== null &&
      node !== target &&
      !holds(node, target) &&
      !holds(target, node)
    )
  })
  const middle = { ...rectCentre(part), width: 0, height: 0 }
  return bars.some(({ frame }) => containsRect(frame, middle))
    ? coverWith(view, bars, shown, axis)
    : undefined
}

function holds(outer: UiNode, inner: UiNode): boolean {
  return everyNode(outer.children ?? []).includes(inner)
}

/** `likelyCover` for a touch, in the scroll views around the element, from the inside out. */
export function likelyCovers(
  nodes: readonly UiNode[],
  screen: Size,
  platform: Platform,
): CoverLookup {
  return (target, part) => {
    const [around = []] = nodesAround(nodes, (node) => node === target)
    for (const view of around) {
      if (!view.scrollable) continue
      const cover = likelyCover(view, target, part, areaRect(screen), platform)
      if (cover) return cover
    }
    return undefined
  }
}

/** The most of `Cover.free` that one drag moves: more could skip a small element. */
const MOST_OF_FREE = 0.9

/**
 * The share of `cover.free` for a full drag: as long as a drag on the view
 * with no bar, where that fits. A share of the free part alone would take
 * many more drags under a tall header.
 */
export function fullShareOf({ shown, free }: Cover, axis: Axis): number {
  const usual = SCROLL_SHARE * lengthOf(shown, axis)
  return Math.min(MOST_OF_FREE, usual / lengthOf(free, axis))
}

/** True when a bar of `cover` is, or holds, a node that `isTarget` takes. */
export function isInBar(
  { bars }: Cover,
  isTarget: (node: UiNode) => boolean,
): boolean {
  return everyNode([...bars]).some(isTarget)
}

/**
 * The share of `cover.free` to scroll back, against `direction`, to bring
 * the element out from under a bar at the edge where content leaves. The
 * first drag can put it there, before loupe knows the bar. Undefined when no
 * such bar covers it, or when enough of it shows for a touch and the way back
 * would push its other end out.
 */
export function shareToUncover(
  { view, bars, shown, free }: Cover,
  isTarget: (node: UiNode) => boolean,
  direction: ScrollDirection,
): number | undefined {
  const axis = axisOf(direction)
  const forward = direction === 'down' || direction === 'right'
  const [first, last] = span(shown, axis)
  const [start, end] = span(free, axis)
  const targets = (nodes: readonly UiNode[]): UiNode[] =>
    nodes
      .filter((node) => !bars.has(node))
      .flatMap((node) => [
        ...(isTarget(node) ? [node] : []),
        ...targets(node.children ?? []),
      ])
  for (const { frame } of targets(view.children ?? [])) {
    const [from, to] = span(frame, axis)
    if (to <= first || from >= last) continue
    const under = forward ? start - from : to - end
    const room = forward ? end - to : from - start
    const beside = forward ? to - start : end - from
    const isUnder = beside < MIN_BESIDE
    if (under > MOVE_SLACK && (isUnder || under <= room)) {
      const share = (under + TOUCH_SLOP) / (end - start)
      return Math.min(SCROLL_SHARE, Math.max(NUDGE_SHARE, share))
    }
  }
  return undefined
}
