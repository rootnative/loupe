import { type CommandContext } from '../../core/context'
import {
  type Aim,
  type Element,
  findElement,
  type TouchTarget,
} from '../../core/element'
import { pixelsOnScreen, type Touch } from '../../core/touch'
import { type Point } from '../../core/units'
import { type WaitInput, type Waited } from '../../core/wait'
import { type IosTarget } from '../select'
import { readIosDisplay, requireIosApp } from './display'
import { withRunner } from './runner'
import { type RunnerClient, type RunnerRequest } from './runner-client'
import { readIosUi } from './ui'
import { waitAfterActionIos } from './wait'

/**
 * XCUITest answers a touch only after the app is idle, and an app with an
 * animation can keep it waiting.
 */
const TOUCH_TIMEOUT_MS = 60_000

/**
 * The point to touch: the one in the input, or the centre of the element
 * that the tree shows for the selector. Reading the tree checks that the
 * app is in front.
 */
export async function aimIos(
  runner: RunnerClient,
  target: IosTarget,
  app: string,
  touchTarget: TouchTarget,
): Promise<Aim> {
  if (touchTarget.point) return { point: touchTarget.point }
  const ui = await readIosUi(runner, target, app)
  return findElement(ui.nodes, touchTarget.selector, ui.display.size)
}

/**
 * One touch at a point in pt, through the runner, after a check that `app`
 * is in front. There's no check after it: a touch can open another app on
 * purpose. XCUITest makes the touch on the simulator, so it never moves the
 * pointer of the Mac or reaches another window; it answers after the app is
 * idle, so the touch has arrived when this returns.
 */
async function touchIos(
  runner: RunnerClient,
  target: IosTarget,
  app: string,
  at: Point,
  request: RunnerRequest,
  duration?: number,
): Promise<Touch> {
  const display = await readIosDisplay(runner, target, app)
  const pixels = [pixelsOnScreen(display, at, 'pt')]
  await runner.request(
    { ...request, app, x: at.x, y: at.y },
    { timeout: (duration ?? 0) + TOUCH_TIMEOUT_MS },
  )
  return { orientation: display.orientation, points: [at], pixels, duration }
}

export function tapIos(
  runner: RunnerClient,
  target: IosTarget,
  app: string,
  at: Point,
): Promise<Touch> {
  return touchIos(runner, target, app, at, { cmd: 'tap' })
}

/** XCUITest's double-tap, with the system's time between the taps. */
export function doubleTapIos(
  runner: RunnerClient,
  target: IosTarget,
  app: string,
  at: Point,
): Promise<Touch> {
  return touchIos(runner, target, app, at, { cmd: 'doubleTap' })
}

export function holdIos(
  runner: RunnerClient,
  target: IosTarget,
  app: string,
  at: Point,
  duration: number,
): Promise<Touch> {
  return touchIos(
    runner,
    target,
    app,
    at,
    { cmd: 'hold', ms: duration },
    duration,
  )
}

/**
 * A touch command on a simulator: `app` first, then in one connection to
 * the runner the aim, the touch, and the wait after it.
 */
export function touchCommandIos<T extends Touch>(
  context: CommandContext,
  target: IosTarget,
  app: string | undefined,
  touchTarget: TouchTarget,
  waitInput: WaitInput,
  action: string,
  touch: (runner: RunnerClient, app: string, point: Point) => Promise<T>,
): Promise<T & { element?: Element; waited?: Waited }> {
  const inFront = requireIosApp(target, app)
  return withRunner(context, target, async (runner) => {
    const { point, element } = await aimIos(
      runner,
      target,
      inFront,
      touchTarget,
    )
    const touched = await touch(runner, inFront, point)
    const waited = await waitAfterActionIos(
      runner,
      target,
      inFront,
      waitInput,
      action,
    )
    return { ...touched, element, waited }
  })
}
