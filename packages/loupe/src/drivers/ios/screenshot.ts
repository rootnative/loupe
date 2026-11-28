import { type CommandContext } from '../../core/context'
import { type DisplayState } from '../../core/display'
import { LoupeError } from '../../core/errors'
import { encodePng, pngSize, turnQuarter } from '../../core/png'
import { type Capture, decodeCapture } from '../../core/screenshot'
import { type IosTarget } from '../select'
import { readIosDisplay, requireIosApp } from './display'
import { withRunner } from './runner'
import { type RunnerClient } from './runner-client'

/** A screenshot comes as base64 in one answer, so it gets more time. */
const SHOT_TIMEOUT_MS = 60_000

/** Screenshots to take while the screen turns, before `not_idle`. */
const TRIES = 3

const isLandscape = ({ orientation }: DisplayState): boolean =>
  orientation === 'landscape-left' || orientation === 'landscape-right'

const sameDisplay = (a: DisplayState, b: DisplayState): boolean =>
  a.orientation === b.orientation &&
  a.size.width === b.size.width &&
  a.size.height === b.size.height

function upright(
  target: IosTarget,
  display: DisplayState,
  shot: Record<string, unknown>,
): Capture {
  const png = Buffer.from(
    typeof shot.png === 'string' ? shot.png : '',
    'base64',
  )
  const size = pngSize(png)
  const { width, height } = display.pixels
  const expected = isLandscape(display)
    ? { width: height, height: width }
    : { width, height }
  if (
    !size ||
    size.width !== expected.width ||
    size.height !== expected.height
  ) {
    throw new LoupeError(
      'tool_failed',
      size
        ? `The screenshot of ${target.name} is ${size.width} × ${size.height} px, but loupe expected ${expected.width} × ${expected.height} px for the screen.`
        : `The iOS runner on ${target.name} didn't give a PNG.`,
    )
  }
  if (!isLandscape(display)) return { png, pixels: size, display }
  return {
    png: encodePng(
      turnQuarter(
        decodeCapture(png),
        display.orientation === 'landscape-left' ? 'left' : 'right',
      ),
    ),
    pixels: display.pixels,
    display,
  }
}

/**
 * Takes the screen of the simulator as an upright PNG, through its runner,
 * while `app` is in front: checked before and after.
 *
 * XCUITest gives the pixels in the order of the portrait screen in each
 * orientation. So for a screen in landscape loupe turns the image: to the
 * left for `landscape-left`, where the top of the screen is at the right
 * edge of the pixels, and to the right for `landscape-right`. The
 * orientation is the screen's (see `readIosDisplay`), not the device's.
 */
export async function captureIos(
  runner: RunnerClient,
  target: IosTarget,
  app: string,
): Promise<Capture> {
  for (let attempt = 1; ; attempt++) {
    const before = await readIosDisplay(runner, target, app)
    const shot = await runner.request(
      { cmd: 'screenshot' },
      { timeout: SHOT_TIMEOUT_MS },
    )
    const after = await readIosDisplay(runner, target, app)
    if (sameDisplay(before, after)) return upright(target, before, shot)
    if (attempt === TRIES) {
      throw new LoupeError(
        'not_idle',
        `The screen of ${target.name} turned while loupe took it, ${TRIES} times. Wait until it keeps still, then try again.`,
      )
    }
  }
}

/** `screenshot` on a simulator: `app` first, then the runner. */
export async function screenshotIos(
  context: CommandContext,
  target: IosTarget,
  app: string | undefined,
): Promise<Capture> {
  const inFront = requireIosApp(target, app)
  return withRunner(context, target, (runner) =>
    captureIos(runner, target, inFront),
  )
}
