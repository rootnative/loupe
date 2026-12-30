import { setTimeout as sleep } from 'node:timers/promises'
import {
  type DisplayState,
  type Orientation,
  type RotateOptions,
} from '../../core/display'
import { LoupeError, throwIfCancelled } from '../../core/errors'
import { type IosTarget } from '../select'
import { EVENT_TIMEOUT_MS, type RunnerClient } from './runner-client'

/** The bundle id of the home screen. */
export const SPRINGBOARD = 'com.apple.springboard'

/** XCUITest's name of each device orientation. */
const DEVICE: Readonly<Record<Orientation, string>> = {
  portrait: 'portrait',
  'landscape-left': 'landscapeLeft',
  'portrait-upside-down': 'portraitUpsideDown',
  'landscape-right': 'landscapeRight',
}

/** The sides of a landscape screen, by the device orientation of XCUITest. */
const LANDSCAPE: Readonly<Record<string, Orientation>> = {
  landscapeLeft: 'landscape-left',
  landscapeRight: 'landscape-right',
}

/** The side that is up, from XCUITest's name; undefined when it isn't landscape. */
export const landscapeOf = (device: unknown): Orientation | undefined =>
  LANDSCAPE[String(device)]

interface Size {
  width: number
  height: number
}

/** What the runner says about the screen, while the app is in front. */
interface IosScreen {
  /** The frame of the app in front, in pt. */
  size: Size
  scale: number
  /** The device orientation, as XCUITest names it. */
  device: unknown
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

const nameOf = (app: string): string =>
  app === SPRINGBOARD ? 'The home screen' : app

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
      { stopped: answer.state === 'notRunning' },
    )
  }
}

/**
 * The runner connections, one for each command, that found the home screen
 * gone already. XCUITest's state of an app can still say
 * `runningForeground` long after the app left (CI runs 46273087149 and
 * 46284702756: more than 16 s), so the first display read of each command
 * also asks Springboard whether the home screen shows. Later reads of the
 * command trust the state.
 */
const homeRead = new WeakSet<RunnerClient>()

async function requireNoHomeScreen(
  runner: RunnerClient,
  target: IosTarget,
  app: string,
): Promise<void> {
  if (app === SPRINGBOARD || homeRead.has(runner)) return
  const { home } = await runner.request({ cmd: 'display', app: SPRINGBOARD })
  if (home === true) {
    throw new LoupeError(
      'app_not_in_front',
      `The home screen shows on ${target.name}, so ${app} isn't in front, though XCUITest still says that it runs there. Open it, then try again.`,
    )
  }
  homeRead.add(runner)
}

/**
 * True when `app` runs in front: the home screen first, from Springboard,
 * then XCUITest's state, which counts only with no home screen (see
 * `homeRead`).
 */
export async function isInFrontIos(
  runner: RunnerClient,
  app: string,
): Promise<boolean> {
  const { home } = await runner.request({ cmd: 'display', app: SPRINGBOARD })
  if (app === SPRINGBOARD) return home === true
  if (home === true) return false
  const { state } = await runner.request({ cmd: 'state', app })
  return state === 'runningForeground'
}

function sizeOf(frame: unknown): Size | undefined {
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
 * How long loupe waits for the window of an app that runs in front but
 * has no frame yet: an app that iOS has just put in front (Expo Go in CI
 * run 46278058377, Safari right after a tap on its icon in run
 * 46280811683).
 */
const WINDOW_WAIT_MS = 5000
const WINDOW_POLL_MS = 250

async function readIosScreen(
  runner: RunnerClient,
  target: IosTarget,
  app: string,
  windowWait = WINDOW_WAIT_MS,
): Promise<IosScreen> {
  const deadline = Date.now() + windowWait
  let answer = await runner.request({ cmd: 'display', app })
  requireInFront(target, app, answer)
  await requireNoHomeScreen(runner, target, app)
  let size = sizeOf(answer.frame)
  while (!size && Date.now() < deadline) {
    throwIfCancelled(target.signal)
    await sleep(WINDOW_POLL_MS)
    answer = await runner.request({ cmd: 'display', app })
    requireInFront(target, app, answer)
    size = sizeOf(answer.frame)
  }
  if (!size) {
    throw new LoupeError(
      'app_not_in_front',
      `${nameOf(app)} runs in front of ${target.name}, but has no window after ${windowWait / 1000} s: it's still starting. Try again in a moment.`,
    )
  }
  const scale = typeof answer.scale === 'number' ? answer.scale : 0
  if (scale <= 0) {
    throw new LoupeError(
      'tool_failed',
      `The iOS runner on ${target.name} didn't give the scale of the screen.`,
    )
  }
  return { size, scale, device: answer.orientation }
}

const isLandscape = ({ width, height }: Size): boolean => width > height

/**
 * The frame of the app in front tells portrait from landscape, and the
 * device tells which side is up. A frame in portrait is upright: an iPhone
 * with Face ID never shows a screen upside down.
 */
function displayOf(
  target: IosTarget,
  app: string,
  { size, scale, device }: IosScreen,
): DisplayState {
  const pixels = {
    width: Math.round(size.width * scale),
    height: Math.round(size.height * scale),
  }
  if (!isLandscape(size)) {
    return { orientation: 'portrait', size, pixels, scale, unit: 'pt' }
  }
  const side = landscapeOf(device)
  if (!side) {
    throw new LoupeError(
      'unsupported',
      `${app} shows in landscape on ${target.name}, but the device orientation is ${String(device)}, so loupe can't tell which side is up. Run "loupe rotate landscape-left --app ${app}" (or landscape-right), then try again.`,
    )
  }
  return { orientation: side, size, pixels, scale, unit: 'pt' }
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
  windowWait?: number,
): Promise<DisplayState> {
  return displayOf(
    target,
    app,
    await readIosScreen(runner, target, app, windowWait),
  )
}

/** Reads to make while the screen turns, before `not_idle`. */
const TRIES = 3

const sameDisplay = (a: DisplayState, b: DisplayState): boolean =>
  a.orientation === b.orientation &&
  a.size.width === b.size.width &&
  a.size.height === b.size.height

/**
 * Runs `take` while `app` is in front: the display is read before and
 * after it, so a read can't hold the screen of another app. When the
 * screen turned in between, `take` runs again; after 3 times, `not_idle`.
 */
export async function whileIosInFront<T>(
  runner: RunnerClient,
  target: IosTarget,
  app: string,
  take: () => Promise<T>,
): Promise<{ value: T; display: DisplayState }> {
  for (let attempt = 1; ; attempt++) {
    const display = await readIosDisplay(runner, target, app)
    const value = await take()
    const after = await readIosDisplay(runner, target, app)
    if (sameDisplay(display, after)) return { value, display }
    if (attempt === TRIES) {
      throw new LoupeError(
        'not_idle',
        `The screen of ${target.name} turned while loupe read it, ${TRIES} times. Wait until it keeps still, then try again.`,
      )
    }
  }
}

function shows({ size, device }: IosScreen, wanted: Orientation): boolean {
  return wanted === 'portrait' || wanted === 'portrait-upside-down'
    ? !isLandscape(size)
    : isLandscape(size) && device === DEVICE[wanted]
}

/**
 * The orientation of the device: what `rotate` sets, and what a sweep puts
 * back. `unknown` and the flat ones count as portrait.
 */
export async function readDeviceOrientation(
  runner: RunnerClient,
): Promise<Orientation> {
  const { orientation } = await runner.request({ cmd: 'orientation' })
  return settable(orientation)
}

/** Sets the device orientation with no read-back: to put one back. */
export async function setDeviceOrientation(
  runner: RunnerClient,
  orientation: Orientation,
): Promise<void> {
  await runner.request(
    { cmd: 'orientation', set: DEVICE[orientation] },
    { timeout: EVENT_TIMEOUT_MS },
  )
}

/** The device orientation to put back: `unknown` and the flat ones are portrait. */
function settable(device: unknown): Orientation {
  const found = Object.entries(DEVICE).find(([, name]) => name === device)
  return found ? (found[0] as Orientation) : 'portrait'
}

/**
 * Turns the simulator, then reads the frame of `app` back until the screen
 * has turned. XCUITest answers only after the app is idle, so the turn has
 * ended when the frame shows it.
 *
 * An app can keep its own orientation, and so does the home screen of an
 * iPhone. When the screen doesn't turn in the time, loupe turns the device
 * back, so a later app doesn't turn by surprise, and gives
 * `orientation_locked`.
 */
export async function rotateIos(
  runner: RunnerClient,
  target: IosTarget,
  app: string,
  orientation: Orientation,
  { timeout, interval = 250 }: RotateOptions,
): Promise<DisplayState> {
  const locked = (screen: IosScreen, what: string): LoupeError =>
    new LoupeError(
      'orientation_locked',
      `${nameOf(app)} keeps its own orientation on ${target.name}: the screen ${isLandscape(screen.size) ? 'is in landscape' : 'is in portrait'}, ${what}. Check the orientations that the app allows.`,
    )
  const set = (to: Orientation) =>
    runner.request(
      { cmd: 'orientation', set: DEVICE[to] },
      { timeout: EVENT_TIMEOUT_MS },
    )

  const before = await readIosScreen(runner, target, app)
  if (before.device === DEVICE[orientation]) {
    // Nothing to write, and nothing to wait for.
    if (shows(before, orientation)) return displayOf(target, app, before)
    throw locked(before, `and the device is already in ${orientation}`)
  }
  await set(orientation)

  const deadline = Date.now() + timeout
  for (;;) {
    const screen = await readIosScreen(runner, target, app)
    if (shows(screen, orientation)) return displayOf(target, app, screen)
    if (Date.now() >= deadline) {
      const back = settable(before.device)
      const restored = back !== orientation
      if (restored) await set(back)
      throw locked(
        screen,
        `${timeout} ms after the device turned to ${orientation}${restored ? `. loupe turned the device back to ${back}` : ''}`,
      )
    }
    await sleep(interval)
  }
}
