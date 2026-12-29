import { type DisplayState } from './display'
import {
  type Cover,
  describeFrame,
  type Element,
  elementsOnScreen,
  findElement,
  hiddenByScrollView,
  matches,
  onScreen,
  screenAboveKeyboard,
  type Selector,
} from './element'
import { LoupeError, throwIfCancelled } from './errors'
import {
  coverOf,
  fullShareOf,
  isInBar,
  likelyCover,
  shareToUncover,
  stayingBars,
  TOUCH_SLOP,
} from './pinned'
import {
  axisOf,
  cutAtIncomingEdge,
  everyNode,
  isSameFrame,
  isSameView,
  nudgeLength,
  NUDGE_SHARE,
  oppositeOf,
  roomInView,
  type ScrollDirection,
  scrollersInside,
  scrollStroke,
  scrollViewFor,
  scrollViewsFor,
  shownFrame,
  viewContent,
} from './scroll'
import { type UiNode } from './ui'
import {
  areaRect,
  intersection,
  type Platform,
  type Point,
  type Rect,
} from './units'
import { BROWSER_NAMES, browserOf, pageTouchArea, type WebScreen } from './web'

export interface ScrollOptions {
  direction: ScrollDirection
  /** The most drags, the short last one included. */
  maxScrolls: number
  /** The id of the scroll view to drag. */
  in?: string
}

export interface ScrollTo {
  display: DisplayState
  element: Element
  scrolls: number
  /** The scroll view of the last drag. Left out with no drag. */
  scrollView?: Element
}

/** What `scrollTo` needs of a platform. */
export interface ScrollToDriver {
  platform: Platform
  app?: string
  /** Stops the scroll with `cancelled`, before its next drag. */
  signal?: AbortSignal
  /**
   * The screen, while the app is in front, and the keyboard when the tree
   * doesn't hold it (Android).
   */
  read(): Promise<WebScreen & { keyboard?: Rect }>
  /**
   * One stroke in the scroll view `view`, that doesn't fling: `scrollTo`
   * reads the screen right after it.
   */
  drag(from: Point, to: Point, view: Rect): Promise<void>
}

function toElement({ type, text, label, id, frame }: UiNode): Element {
  return { type, text, label, id, frame }
}

function describeSelector({ by, value }: Selector): string {
  return `${by} ${JSON.stringify(value)}`
}

/** The most drags back for an element under a bar (`shareToUncover`). */
const MAX_BACKS = 3

function drags(count: number): string {
  return `${count} ${count === 1 ? 'drag' : 'drags'}`
}

/**
 * Drags the scroll view until the element shows, then by a short way when
 * the view cuts it at the edge where content comes in: once, and again
 * while the view still cuts it and the other edge has room for one more. So
 * an element of up to 70 % of the view shows as a whole. An element that the
 * last short drag didn't move, such as a sticky one, stays.
 * It drags the scroll view that holds the element (`scrollViewsFor`). When a
 * drag doesn't change what the view shows, the view is at its end, and
 * `scrollTo` goes on with the scroll view around it, if there is one. A bar
 * that stays at the edge while the content moves, such as a sticky header,
 * hides what is under it. A drag shows such a bar (`stayingBars`); before
 * the first one, its shape does (`likelyCover`). The
 * on-screen keyboard hides what is under it (`screenAboveKeyboard`), and
 * on a web page so do the browser's bars (`pageTouchArea`): the element
 * must show in the rest of the screen, and each drag stays there.
 */
export async function scrollTo(
  driver: ScrollToDriver,
  selector: Selector,
  options: ScrollOptions,
): Promise<ScrollTo> {
  const { direction, maxScrolls } = options
  const { platform, app } = driver
  let ui = await driver.read()
  let scrolls = 0
  let view: UiNode | undefined
  let nudgedFrom: Rect | undefined
  let ended = false
  /** The scroll views that a drag didn't move any more. */
  const atEnd: UiNode[] = []
  /** The bars that stayed in a drag. */
  const barShapes = new Set<string>()
  let backs = 0

  const aboveKeyboard = () =>
    areaRect(screenAboveKeyboard(ui.nodes, ui.display.size, ui.keyboard))
  const free = () => {
    const above = aboveKeyboard()
    const page = pageTouchArea(ui)
    return (page && intersection(above, page)) ?? above
  }

  const views = (isTarget: (node: UiNode) => boolean) => {
    if (options.in === undefined) {
      return scrollViewsFor(ui.nodes, direction, free(), platform, isTarget)
    }
    const named = scrollViewFor(
      ui.nodes,
      direction,
      free(),
      platform,
      options.in,
    )
    return named ? [named] : []
  }
  const nextView = () =>
    views((node) => matches(node, selector)).find(
      (each) => !atEnd.some((other) => isSameView(each, other)),
    )

  /** Undefined when one match shows with no bar over it. */
  const coverBeforeDrag = () => {
    const covers = onScreen(ui.nodes, selector, free()).map(({ node, part }) =>
      views((each) => each === node)
        .map((around) => likelyCover(around, node, part, free(), platform))
        .find((found) => found !== undefined),
    )
    return covers.every((found) => found !== undefined) ? covers[0] : undefined
  }
  /** What the bars cover: in `view`, after a drag. */
  let cover: Cover | undefined = coverBeforeDrag()

  const coverOver = ({ frame }: UiNode) =>
    cover && isSameFrame(frame, cover.view.frame) ? cover : undefined

  /** The part of a scroll view that shows, with no bar over it. */
  const edgeOf = (node: UiNode) => {
    const shown = shownFrame(node.frame, free())
    const over = coverOver(node)
    return (over && intersection(shown, over.free)) ?? shown
  }

  const inReading = ({ frame }: UiNode) =>
    everyNode(ui.nodes).find(
      (node) => node.scrollable && isSameFrame(node.frame, frame),
    )

  const scroll = async (next: UiNode, share?: number, way = direction) => {
    view = next
    const was = inReading(next)
    const before = viewContent(ui.nodes, next.frame, platform, app)
    const over = coverOver(next)
    const { from, to } = scrollStroke(
      edgeOf(next),
      way,
      share ?? (over && fullShareOf(over, axisOf(way))),
      scrollersInside(next, way, platform),
    )
    try {
      await driver.drag(from, to, next.frame)
    } catch (error) {
      // The points come from loupe, not from the caller.
      if (!(error instanceof LoupeError) || error.code !== 'invalid_input') {
        throw error
      }
      throw new LoupeError(
        'internal',
        `loupe computed a drag off the screen for the scroll view ${describeFrame(next.frame)}: ${error.message}`,
        { cause: error },
      )
    }
    scrolls += 1
    ui = await driver.read()
    const stopped = viewContent(ui.nodes, next.frame, platform, app) === before
    ended = way === direction && stopped
    if (way !== direction && stopped) backs = MAX_BACKS

    const now = inReading(next)
    cover = undefined
    if (!was || !now) return
    const shown = shownFrame(now.frame, free())
    for (const shape of stayingBars(was, now, shown, way)) barShapes.add(shape)
    cover = coverOf(now, barShapes, shown, axisOf(direction))
  }

  for (;;) {
    const shown = free()
    const back =
      cover && backs < MAX_BACKS && scrolls < maxScrolls
        ? shareToUncover(cover, (node) => matches(node, selector), direction)
        : undefined
    if (cover && back !== undefined) {
      throwIfCancelled(driver.signal)
      backs += 1
      await scroll(cover.view, back, oppositeOf(direction))
      continue
    }
    if (elementsOnScreen(ui.nodes, selector, shown, cover).length > 0) {
      const { element } = findElement(
        ui.nodes,
        selector,
        shown,
        'Scroll to one by another selector.',
        cover,
      )
      const { frame } = element
      const isElement = (node: UiNode) =>
        matches(node, selector) &&
        node.frame.x === frame.x &&
        node.frame.y === frame.y
      const stays = backs > 0 || (cover && isInBar(cover, isElement))
      const cut = (stays ? [] : views(isElement))
        // The keyboard, the browser's bars and a bar over the content cut the
        // view as its edge does.
        .map((around) => ({ around, edge: edgeOf(around) }))
        .find(
          ({ edge }) =>
            intersection(frame, edge) !== null &&
            cutAtIncomingEdge(frame, edge, direction, 0.5 / ui.display.scale),
        )
      if (cut && !ended && scrolls < maxScrolls) {
        const room = roomInView(frame, cut.edge, direction)
        const usual = nudgeLength(cut.edge, direction)
        const isFirst = nudgedFrom === undefined
        const moved = nudgedFrom?.x !== frame.x || nudgedFrom.y !== frame.y
        // Beside a bar, even the first short drag goes no further than the
        // room: the bar would hide the other end of the element.
        const byBar = coverOver(cut.around) !== undefined
        const helps = byBar
          ? moved && room >= TOUCH_SLOP
          : isFirst || (moved && room >= usual)
        if (helps) {
          nudgedFrom = frame
          const part = byBar ? Math.min(1, room / usual) : 1
          await scroll(cut.around, part * NUDGE_SHARE)
          continue
        }
      }
      return {
        display: ui.display,
        element,
        scrolls,
        ...(view ? { scrollView: toElement(view) } : {}),
      }
    }
    if (ended && view) atEnd.push(view)
    const next = nextView()
    if (!next && view) {
      const what = `The element with the ${describeSelector(selector)}`
      const stopped = `the scroll view stopped moving after ${drags(scrolls)} ${direction}`
      if (elementsOnScreen(ui.nodes, selector, shown).length > 0) {
        throw new LoupeError(
          'element_not_found',
          `${what} stays under a bar that keeps its place while the content moves, such as a sticky header: ${stopped}.`,
        )
      }
      const browser = browserOf(ui.app)
      if (
        browser !== undefined &&
        elementsOnScreen(ui.nodes, selector, aboveKeyboard()).length > 0
      ) {
        const name = BROWSER_NAMES[browser]
        throw new LoupeError(
          'element_not_found',
          `${what} stays under ${name}'s own bars: ${stopped}. The page doesn't scroll it out from under them.`,
        )
      }
      if (elementsOnScreen(ui.nodes, selector, ui.display.size).length > 0) {
        throw new LoupeError(
          'element_not_found',
          `${what} stays under the keyboard: ${stopped}. The app doesn't move its content above the keyboard.`,
        )
      }
      const hidden = hiddenByScrollView(ui.nodes, selector, ui.display.size)
      throw new LoupeError(
        'element_not_found',
        hidden
          ? `${what} is at ${describeFrame(hidden.frame)}, outside the part that its scroll view shows: ${stopped}. Another view, such as a bar, can be at that place.`
          : `${what} didn't show: ${stopped}.`,
      )
    }
    if (scrolls >= maxScrolls) {
      throw new LoupeError(
        'element_not_found',
        `The element with the ${describeSelector(selector)} didn't show after ${drags(scrolls)} ${direction}. Give a higher max-scrolls to go on.`,
      )
    }
    if (!next) {
      throw new LoupeError(
        'element_not_found',
        `The element with the ${describeSelector(selector)} isn't on the screen, and no scroll view on the screen scrolls ${direction}.`,
      )
    }
    throwIfCancelled(driver.signal)
    await scroll(next)
  }
}
