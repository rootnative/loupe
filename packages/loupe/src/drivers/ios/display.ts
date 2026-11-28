import { type DisplayState, type Orientation } from '../../core/display'
import { LoupeError } from '../../core/errors'
import { type IosTarget } from '../select'
import { type RunnerClient } from './runner-client'

/** The bundle id of the home screen. */
export const SPRINGBOARD = 'com.apple.springboard'

/** The sides of a landscape screen, by the device orientation of XCUITest. */
const LANDSCAPE: Readonly<Record<string, Orientation>> = {
  landscapeLeft: 'landscape-left',
  landscapeRight: 'landscape-right',
}

/**
 * The `app` of a command on an iOS simulator. loupe reads the orientation
 * of the screen from the frame of that app, so each command that reads or
 * touches the screen needs it.
 */
export function requireIosApp(
  target: IosTarget,
  app: string | undefined,
): string {
  if (!app) {
    throw new LoupeError(
      'invalid_input',
      `${target.name} is an iOS simulator, so loupe needs the "app" option: the bundle id of the app in front, for example host.exp.Exponent for Expo Go, or ${SPRINGBOARD} for the home screen. loupe reads the orientation of the screen from that app.`,
    )
  }
  return app
}

function requireInFront(
  target: IosTarget,
  app: string,
  answer: Record<string, unknown>,
): void {
  if (app === SPRINGBOARD) {
    if (answer.home !== true) {
      throw new LoupeError(
        'app_not_in_front',
        `The home screen isn't in front of ${target.name}: an app is. Go to the home screen, then try again.`,
      )
    }
  } else if (answer.state !== 'runningForeground') {
    throw new LoupeError(
      'app_not_in_front',
      `${app} isn't in front of ${target.name}: its state is ${String(answer.state)}. Open it, then try again.`,
    )
  }
}

function sizeOf(frame: unknown): { width: number; height: number } | undefined {
  if (typeof frame !== 'object' || frame === null) return undefined
  const { width, height } = frame as Record<string, unknown>
  return typeof width === 'number' &&
    typeof height === 'number' &&
    width > 0 &&
    height > 0
    ? { width, height }
    : undefined
}

/**
 * The frame of the app in front tells portrait from landscape, and the
 * device tells which side is up. A frame in portrait is upright: an iPhone
 * with Face ID never shows a screen upside down.
 */
function orientationOf(
  target: IosTarget,
  app: string,
  size: { width: number; height: number },
  device: unknown,
): Orientation {
  if (size.width <= size.height) return 'portrait'
  const side = LANDSCAPE[String(device)]
  if (side) return side
  throw new LoupeError(
    'unsupported',
    `${app} shows in landscape on ${target.name}, but the device orientation is ${String(device)}, so loupe can't tell which side is up. Run "loupe rotate landscape-left --app ${app}" (or landscape-right), then try again.`,
  )
}

/**
 * The display state of the simulator, from the app in front: the
 * orientation of the screen, its size in pt, and its scale. Fails with
 * `app_not_in_front` unless `app` is in front.
 *
 * The device orientation alone isn't enough: an app that keeps portrait
 * stays in portrait on a turned device, and so does the home screen of an
 * iPhone.
 */
export async function readIosDisplay(
  runner: RunnerClient,
  target: IosTarget,
  app: string,
): Promise<DisplayState> {
  const answer = await runner.request({ cmd: 'display', app })
  requireInFront(target, app, answer)
  const size = sizeOf(answer.frame)
  const scale = typeof answer.scale === 'number' ? answer.scale : 0
  if (!size || scale <= 0) {
    throw new LoupeError(
      'tool_failed',
      `The iOS runner on ${target.name} didn't give the frame of ${app} and the scale of the screen.`,
    )
  }
  return {
    orientation: orientationOf(target, app, size, answer.orientation),
    size,
    pixels: {
      width: Math.round(size.width * scale),
      height: Math.round(size.height * scale),
    },
    scale,
  }
}
