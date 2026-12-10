import { type CommandContext } from '../../core/context'
import { type DisplayState } from '../../core/display'
import { LoupeError } from '../../core/errors'
import { encodePng, fitImage, pngSize, turnQuarter } from '../../core/png'
import { type Capture, decodeCapture } from '../../core/screenshot'
import { type IosTarget } from '../select'
import { requireIosApp, whileIosInFront } from './display'
import { withRunner } from './runner'
import { type RunnerClient } from './runner-client'

/** A screenshot comes as base64 in one answer, so it gets more time. */
const SHOT_TIMEOUT_MS = 60_000

/**
 * On a busy Mac, the simulator can give no screenshot in time
 * (`not_idle`), and the next request often gets one.
 */
const SHOT_TRIES = 2

/** The runner's screenshot, as it gives it: in portrait order. */
export async function requestScreenshot(runner: RunnerClient): Promise<Buffer> {
  for (let tries = 1; ; tries += 1) {
    try {
      const shot = await runner.request(
        { cmd: 'screenshot' },
        { timeout: SHOT_TIMEOUT_MS },
      )
      return Buffer.from(typeof shot.png === 'string' ? shot.png : '', 'base64')
    } catch (error) {
      const busy = error instanceof LoupeError && error.code === 'not_idle'
      if (!busy || tries >= SHOT_TRIES) throw error
    }
  }
}

/**
 * How far a screenshot can differ from the screen's size on each axis, in
 * px. The iPhone 16 simulator (393 pt at 3 px per pt, so 1179 px) gave
 * 1178 px wide images on an Intel Mac (LT74). A screenshot in the other
 * pixel order differs by far more.
 */
const NEAR_PX = 1

const isLandscape = ({ orientation }: DisplayState): boolean =>
  orientation === 'landscape-left' || orientation === 'landscape-right'

function upright(
  target: IosTarget,
  display: DisplayState,
  png: Buffer,
): Capture {
  const size = pngSize(png)
  const { width, height } = display.pixels
  const expected = isLandscape(display)
    ? { width: height, height: width }
    : { width, height }
  if (
    !size ||
    Math.abs(size.width - expected.width) > NEAR_PX ||
    Math.abs(size.height - expected.height) > NEAR_PX
  ) {
    throw new LoupeError(
      'tool_failed',
      size
        ? `The screenshot of ${target.name} is ${size.width} × ${size.height} px, but loupe expected ${expected.width} × ${expected.height} px for the screen.`
        : `The iOS runner on ${target.name} didn't give a PNG.`,
    )
  }
  const exact = size.width === expected.width && size.height === expected.height
  if (exact && !isLandscape(display)) return { png, pixels: size, display }
  // An image 1 px short gets its last column or row twice, so each reader
  // finds the screen's size.
  let image = decodeCapture(png)
  if (!exact) image = fitImage(image, expected)
  if (isLandscape(display)) {
    image = turnQuarter(
      image,
      display.orientation === 'landscape-left' ? 'left' : 'right',
    )
  }
  return { png: encodePng(image), pixels: display.pixels, display }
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
  const { value: png, display } = await whileIosInFront(
    runner,
    target,
    app,
    () => requestScreenshot(runner),
  )
  return upright(target, display, png)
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
