import { type DisplayState } from './display'
import {
  describeFrame,
  type Element,
  elementsOnScreen,
  findElement,
  screenAboveKeyboard,
  type Selector,
} from './element'
import { LoupeError, throwIfCancelled } from './errors'
import {
  cutAtIncomingEdge,
  NUDGE_SHARE,
  type ScrollDirection,
  scrollStroke,
  scrollViewFor,
  shownFrame,
  viewContent,
} from './scroll'
import { type UiNode } from './ui'
import { intersection, type Platform, type Point, type Rect } from './units'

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
   * The tree of the screen, while the app is in front, and the keyboard
   * when the tree doesn't hold it (Android).
   */
  read(): Promise<{ nodes: UiNode[]; display: DisplayState; keyboard?: Rect }>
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
 * Drags the scroll view until the element shows, then once more by a
 * short way when the view cuts it at the edge where content comes in.
 * It stops when a drag doesn't change what the view shows: the end. The
 * on-screen keyboard hides what is under it (`screenAboveKeyboard`): the
 * element must show above it, and each drag stays above it.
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
  let nudged = false
  let ended = false

  const free = () => screenAboveKeyboard(ui.nodes, ui.display.size, ui.keyboard)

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
      // The keyboard cuts the view as its edge does.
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
      if (cut && !nudged && !ended && scrolls < maxScrolls) {
        nudged = true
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
      const covered =
        shown.height < ui.display.size.height &&
        elementsOnScreen(ui.nodes, selector, ui.display.size).length > 0
      throw new LoupeError(
        'element_not_found',
        covered
          ? `The element with the ${describeSelector(selector)} stays under the keyboard: the scroll view stopped moving after ${drags(scrolls)} ${direction}. The app doesn't move its content above the keyboard.`
          : `The element with the ${describeSelector(selector)} didn't show: the scroll view stopped moving after ${drags(scrolls)} ${direction}.`,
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
