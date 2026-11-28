import { type Aim, findElement, type TouchTarget } from '../../core/element'
import { pixelsOnScreen, type Touch } from '../../core/touch'
import { type Point } from '../../core/units'
import { type IosTarget } from '../select'
import { readIosDisplay } from './display'
import { type RunnerClient } from './runner-client'
import { readIosUi } from './ui'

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
 * Taps one point in pt, through the runner, after a check that `app` is in
 * front. There's no check after the tap: a tap can open another app on
 * purpose. XCUITest synthesises the touch on the simulator, so it never
 * moves the pointer of the Mac or reaches another window; it answers after
 * the app is idle, so the tap has arrived when this returns.
 */
export async function tapIos(
  runner: RunnerClient,
  target: IosTarget,
  app: string,
  at: Point,
): Promise<Touch> {
  const display = await readIosDisplay(runner, target, app)
  const pixels = [pixelsOnScreen(display, at, 'pt')]
  await runner.request(
    { cmd: 'tap', app, x: at.x, y: at.y },
    { timeout: TOUCH_TIMEOUT_MS },
  )
  return { orientation: display.orientation, points: [at], pixels }
}
