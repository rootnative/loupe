import { type DisplayState } from './display'
import {
  describeFrame,
  type Element,
  elementsOnScreen,
  findElement,
  hiddenByScrollView,
  screenAboveKeyboard,
  type Selector,
} from './element'
import { LoupeError, throwIfCancelled } from './errors'
import {
  cutAtIncomingEdge,
  nudgeLength,
  NUDGE_SHARE,
  roomInView,
  type ScrollDirection,
  scrollStroke,
  scrollViewFor,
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

function drags(count: number): string {
  return `${count} ${count === 1 ? 'drag' : 'drags'}`
}

/**
 * Drags the scroll view until the element shows, then by a short way when
 * the view cuts it at the edge where content comes in: once, and again
 * while the view still cuts it and the other edge has room for one more. So
 * an element of up to 70 % of the view shows as a whole. An element that the
 * last short drag didn't move, such as a sticky one, stays.
 * It stops when a drag doesn't change what the view shows: the end. The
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

  const aboveKeyboard = () =>
    areaRect(screenAboveKeyboard(ui.nodes, ui.display.size, ui.keyboard))
  const free = () => {
    const above = aboveKeyboard()
    const page = pageTouchArea(ui)
    return (page && intersection(above, page)) ?? above
  }

  const scroll = async (share?: number) => {
    const next = scrollViewFor(
      ui.nodes,
      direction,
      free(),
      platform,
      options.in,
    )
    if (!next) {
      throw new LoupeError(
        'element_not_found',
        `The element with the ${describeSelector(selector)} isn't on the screen, and no scroll view on the screen scrolls ${direction}.`,
      )
    }
    view = next
    const before = viewContent(ui.nodes, next.frame, platform, app)
    const { from, to } = scrollStroke(
      shownFrame(next.frame, free()),
      direction,
      share,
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
    ended = viewContent(ui.nodes, next.frame, platform, app) === before
  }

  for (;;) {
    const shown = free()
    if (elementsOnScreen(ui.nodes, selector, shown).length > 0) {
      const { element } = findElement(
        ui.nodes,
        selector,
        shown,
        'Scroll to one by another selector.',
      )
      const around =
        view ?? scrollViewFor(ui.nodes, direction, shown, platform, options.in)
      // The keyboard and the browser's bars cut the view as its edge does.
      const edge = around && shownFrame(around.frame, shown)
      const cut =
        edge !== null &&
        intersection(element.frame, edge) !== null &&
        cutAtIncomingEdge(
          element.frame,
          edge,
          direction,
          0.5 / ui.display.scale,
        )
      const { frame } = element
      const helps =
        nudgedFrom === undefined ||
        ((nudgedFrom.x !== frame.x || nudgedFrom.y !== frame.y) &&
          edge !== null &&
          roomInView(frame, edge, direction) >= nudgeLength(edge, direction))
      if (cut && helps && !ended && scrolls < maxScrolls) {
        nudgedFrom = frame
        await scroll(NUDGE_SHARE)
        continue
      }
      return {
        display: ui.display,
        element,
        scrolls,
        ...(view ? { scrollView: toElement(view) } : {}),
      }
    }
    if (ended) {
      const what = `The element with the ${describeSelector(selector)}`
      const stopped = `the scroll view stopped moving after ${drags(scrolls)} ${direction}`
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
    throwIfCancelled(driver.signal)
    await scroll()
  }
}
