import { type CommandContext } from '../../core/context'
import {
  type Aim,
  describeSelector,
  type Element,
  findAboveKeyboard,
  screenAboveKeyboard,
  type TouchTarget,
} from '../../core/element'
import { LoupeError } from '../../core/errors'
import { likelyCovers } from '../../core/pinned'
import { describePoint, pixelsOnScreen, type Touch } from '../../core/touch'
import { containsRect, type Point } from '../../core/units'
import { type WaitInput, type Waited } from '../../core/wait'
import { aimOnPage, selectorNodes } from '../../core/web'
import { type IosTarget } from '../select'
import { readIosDisplay, requireIosApp, SPRINGBOARD } from './display'
import { aimAtFileIcon } from './file-grid'
import { withKeyboardWarningIos } from './keyboard'
import { withRunner } from './runner'
import {
  EVENT_TIMEOUT_MS,
  type RunnerClient,
  type RunnerRequest,
} from './runner-client'
import { coveredError, readSystemCover, type SystemCover } from './system-cover'
import { readIosUi } from './ui'
import { screenBeforeActionIos, waitAfterActionIos } from './wait'

/**
 * The point to touch: the one in the input, or the centre of the element
 * that the tree shows for the selector. On a web page, the page's own
 * element first (`selectorNodes`), and only its part where a touch reaches
 * the page (`aimOnPage`), with no bar over it (`likelyCovers`). Reading the tree checks that the app is in front.
 */
export async function aimIos(
  runner: RunnerClient,
  target: IosTarget,
  app: string,
  touchTarget: TouchTarget,
): Promise<Aim> {
  if (touchTarget.point) return { point: touchTarget.point }
  const ui = await readIosUi(runner, target, app)
  const { nodes, browser } = selectorNodes(ui, touchTarget.selector)
  // The keyboard's nodes are outside a web page's nodes: read them all.
  const free = screenAboveKeyboard(ui.nodes, ui.display.size)
  const found = findAboveKeyboard(
    nodes,
    touchTarget.selector,
    ui.display.size,
    free,
    likelyCovers(nodes, ui.display.size, 'ios'),
  )
  const aim = aimAtFileIcon(ui.nodes, aimOnPage(ui, found, browser), app)
  return { ...aim, tree: ui.nodes }
}

/**
 * The point to touch while an alert or the passcode sheet of iOS covers the
 * app: only a point of the cover, or an element in it. A touch beside it
 * reaches nothing.
 */
async function aimOnCover(
  runner: RunnerClient,
  target: IosTarget,
  app: string,
  cover: SystemCover,
  { point, selector }: TouchTarget,
): Promise<Aim> {
  const { size } = await readIosDisplay(runner, target, app)
  if (size.width > size.height) {
    // Springboard keeps its own frame in portrait there (iOS 18.6), so a point
    // of its tree can lie elsewhere on the screen.
    throw coveredError(
      cover,
      app,
      'a touch must go to it, and loupe can place that touch only in portrait: run loupe rotate portrait first',
    )
  }
  if (point) {
    if (containsRect(cover.node.frame, { ...point, width: 0, height: 0 })) {
      return { point }
    }
    throw coveredError(
      cover,
      app,
      `a touch at ${describePoint(point)} beside it reaches nothing`,
    )
  }
  try {
    return findAboveKeyboard([cover.node], selector, size, size)
  } catch (error) {
    if (!(error instanceof LoupeError) || error.code !== 'element_not_found') {
      throw error
    }
    throw coveredError(
      cover,
      app,
      `loupe looked only there for the ${describeSelector(selector)}, and didn't find it`,
      error,
    )
  }
}

/**
 * One touch at a point in pt, through the runner, after a check that `app`
 * is in front. There's no check after it: a touch can open another app on
 * purpose. XCUITest makes the touch on the simulator, so it never moves the
 * pointer of the Mac or reaches another window; it answers after the app is
 * idle, so the touch has arrived when this returns.
 *
 * `through` is the app that XCUITest gives the touch to: Springboard for an
 * alert of iOS over `app`. Through `app`, XCUITest first closes that alert
 * itself: a touch on "Allow While Using App" refused the permission (iOS
 * 18.6).
 */
async function touchIos(
  runner: RunnerClient,
  target: IosTarget,
  app: string,
  at: Point,
  request: RunnerRequest,
  through: string = app,
  duration?: number,
): Promise<Touch> {
  const display = await readIosDisplay(runner, target, app)
  const pixels = [pixelsOnScreen(display, at, 'pt')]
  await runner.request(
    { ...request, app: through, x: at.x, y: at.y },
    { timeout: (duration ?? 0) + EVENT_TIMEOUT_MS },
  )
  return {
    orientation: display.orientation,
    unit: 'pt',
    points: [at],
    pixels,
    duration,
  }
}

export function tapIos(
  runner: RunnerClient,
  target: IosTarget,
  app: string,
  at: Point,
  through?: string,
): Promise<Touch> {
  return touchIos(runner, target, app, at, { cmd: 'tap' }, through)
}

/** XCUITest's double-tap, with the system's time between the taps. */
export function doubleTapIos(
  runner: RunnerClient,
  target: IosTarget,
  app: string,
  at: Point,
  through?: string,
): Promise<Touch> {
  return touchIos(runner, target, app, at, { cmd: 'doubleTap' }, through)
}

export function holdIos(
  runner: RunnerClient,
  target: IosTarget,
  app: string,
  at: Point,
  duration: number,
  through?: string,
): Promise<Touch> {
  return touchIos(
    runner,
    target,
    app,
    at,
    { cmd: 'hold', ms: duration },
    through,
    duration,
  )
}

/**
 * XCUITest presses at least this long before a move: round 11 proved it,
 * and it's far from a long press.
 */
const MIN_PRESS_MS = 50

/**
 * One move from `from` to `to`, through the runner's `drag`: a press, a
 * move at one speed in pt/s, then a hold before the lift. XCUITest knows a
 * speed, not a time, so loupe gives it the speed that takes `moveMs`.
 */
async function moveIos(
  runner: RunnerClient,
  target: IosTarget,
  app: string,
  from: Point,
  to: Point,
  {
    pressMs,
    moveMs,
    holdEndMs,
  }: { pressMs: number; moveMs: number; holdEndMs: number },
): Promise<Touch> {
  const display = await readIosDisplay(runner, target, app)
  const pixels = [from, to].map((point) => pixelsOnScreen(display, point, 'pt'))
  const distance = Math.hypot(to.x - from.x, to.y - from.y)
  await runner.request(
    {
      cmd: 'drag',
      app,
      x: from.x,
      y: from.y,
      toX: to.x,
      toY: to.y,
      pressMs,
      velocity: (distance * 1000) / Math.max(moveMs, 1),
      holdEndMs,
    },
    { timeout: pressMs + moveMs + holdEndMs + EVENT_TIMEOUT_MS },
  )
  return {
    orientation: display.orientation,
    unit: 'pt',
    points: [from, to],
    pixels,
    duration: moveMs,
  }
}

/** A move with no hold: the lift keeps the speed, so a list flings. */
export function swipeIos(
  runner: RunnerClient,
  target: IosTarget,
  app: string,
  from: Point,
  to: Point,
  duration: number,
): Promise<Touch> {
  return moveIos(runner, target, app, from, to, {
    pressMs: MIN_PRESS_MS,
    moveMs: duration,
    holdEndMs: 0,
  })
}

export interface IosDrag extends Touch {
  /** What XCUITest pressed: the input, or `MIN_PRESS_MS` when it's less. */
  holdStart: number
  holdEnd: number
}

/**
 * A move with a hold at the start and at the end. On iOS a list can still
 * fling after a hold at the end: in round 11 a drag of 349 pt with a
 * 250 ms hold moved the list 579 pt.
 */
export async function dragIos(
  runner: RunnerClient,
  target: IosTarget,
  app: string,
  from: Point,
  to: Point,
  {
    duration,
    holdStart,
    holdEnd,
  }: { duration: number; holdStart: number; holdEnd: number },
): Promise<IosDrag> {
  const pressMs = Math.max(holdStart, MIN_PRESS_MS)
  const touch = await moveIos(runner, target, app, from, to, {
    pressMs,
    moveMs: duration,
    holdEndMs: holdEnd,
  })
  return { ...touch, holdStart: pressMs, holdEnd }
}

/** One touch at `point` in `app`. `through`: see `touchIos`. */
export type TouchAt<T extends Touch> = (
  runner: RunnerClient,
  app: string,
  point: Point,
  through?: string,
) => Promise<T>

/**
 * The aim, the touch, and the wait after it, in one connection to the runner.
 * While an alert or the passcode sheet of iOS covers the app, the touch goes
 * to it.
 */
export async function touchAndWaitIos<T extends Touch>(
  runner: RunnerClient,
  target: IosTarget,
  app: string,
  touchTarget: TouchTarget,
  waitInput: WaitInput,
  action: string,
  touch: TouchAt<T>,
): Promise<T & { element?: Element; waited?: Waited }> {
  const cover =
    app === SPRINGBOARD ? undefined : await readSystemCover(runner, target)
  const { point, element, tree } = cover
    ? await aimOnCover(runner, target, app, cover, touchTarget)
    : await aimIos(runner, target, app, touchTarget)
  const before = await screenBeforeActionIos(runner, target, app, waitInput)
  const touched = await touch(
    runner,
    app,
    point,
    cover ? SPRINGBOARD : undefined,
  )
  const waited = await waitAfterActionIos(
    runner,
    target,
    app,
    waitInput,
    action,
    before,
    tree,
  )
  // A tap can give a field the focus: then a keyboard check needs the
  // keyboard on the screen.
  return {
    ...touched,
    element,
    waited:
      action === 'tap'
        ? await withKeyboardWarningIos(runner, target, app, waited)
        : waited,
  }
}

/** A touch command on a simulator: `app` first, then `touchAndWaitIos`. */
export function touchCommandIos<T extends Touch>(
  context: CommandContext,
  target: IosTarget,
  app: string | undefined,
  touchTarget: TouchTarget,
  waitInput: WaitInput,
  action: string,
  touch: TouchAt<T>,
): Promise<T & { element?: Element; waited?: Waited }> {
  const inFront = requireIosApp(target, app)
  return withRunner(context, target, (runner) =>
    touchAndWaitIos(
      runner,
      target,
      inFront,
      touchTarget,
      waitInput,
      action,
      touch,
    ),
  )
}
