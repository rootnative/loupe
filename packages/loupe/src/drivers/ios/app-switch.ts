import { setTimeout as sleep } from 'node:timers/promises'
import { LoupeError } from '../../core/errors'
import { untilElapsed } from '../../core/wait'
import { type IosTarget } from '../select'
import { readIosDisplay, SPRINGBOARD } from './display'
import { type RunnerClient } from './runner-client'

/**
 * The ways back to the front on iOS. activate: XCUITest's `activate()`,
 * which brings the running app back as it was, as the app switcher does.
 * home: the home button, for the home screen.
 */
export const IOS_WAYS_BACK = ['activate', 'home'] as const

export type IosWayBack = (typeof IOS_WAYS_BACK)[number]

export interface IosBack {
  way: IosWayBack | 'in-front'
  tried: IosWayBack[]
  /** Milliseconds from the request until the app ran in front. */
  ms: number
}

export interface IosBackground {
  app: string
  away?: number
  back?: IosBack
}

/** How long an app takes to leave the front, or to come back. */
const SWITCH_TIMEOUT_MS = 10_000
/**
 * iOS can miss a home press right after a drag: in CI run 46259947157,
 * Settings stayed in front for 10 s after one press, and in run
 * 46270078136 after two presses 5 s apart. After this time loupe tries
 * the next way: home once more, then Springboard's activate, which isn't
 * a button press.
 */
const HOME_AGAIN_MS = 3000
const POLL_MS = 250
/** XCUITest waits until the app is idle before it answers. */
const REQUEST_TIMEOUT_MS = 60_000

async function inFront(runner: RunnerClient, app: string): Promise<boolean> {
  if (app === SPRINGBOARD) {
    const { home } = await runner.request({ cmd: 'display', app })
    return home === true
  }
  const { state } = await runner.request({ cmd: 'state', app })
  return state === 'runningForeground'
}

/** Reads until `inFront` gives `wanted`, for `limit` ms at most. */
async function until(
  runner: RunnerClient,
  app: string,
  wanted: boolean,
  limit = SWITCH_TIMEOUT_MS,
): Promise<boolean> {
  const deadline = Date.now() + limit
  for (;;) {
    if ((await inFront(runner, app)) === wanted) return true
    if (Date.now() >= deadline) return false
    await sleep(POLL_MS)
  }
}

/**
 * Brings `app` to the front: with `activate`, or the home button for the
 * home screen. An app in front already stays as it is.
 */
export async function foregroundIos(
  runner: RunnerClient,
  target: IosTarget,
  app: string,
): Promise<IosBack> {
  if (await inFront(runner, app)) return { way: 'in-front', tried: [], ms: 0 }
  const way: IosWayBack = app === SPRINGBOARD ? 'home' : 'activate'
  const start = Date.now()
  await runner.request(
    way === 'home' ? { cmd: 'home' } : { cmd: 'activate', app },
    {
      timeout: REQUEST_TIMEOUT_MS,
    },
  )
  if (!(await until(runner, app, true))) {
    throw new LoupeError(
      'app_not_in_front',
      `${app} didn't come to the front of ${target.name} in ${SWITCH_TIMEOUT_MS / 1000} s after loupe asked XCUITest for it.`,
    )
  }
  return { way, tried: [way], ms: Date.now() - start }
}

export interface BackgroundTiming {
  /** How long loupe waits after a way before it tries the next one. */
  homeAgain: number
  /** How long the last way gets. */
  limit: number
}

/**
 * Sends `app` to the background with the home button, after a check that
 * it's in front, and waits until it leaves. iOS can miss the press, so
 * loupe presses again, then activates Springboard. With `forMs`, brings
 * the app back after that time (see `foregroundIos`).
 */
export async function backgroundIos(
  runner: RunnerClient,
  target: IosTarget,
  app: string,
  forMs?: number,
  timing: BackgroundTiming = {
    homeAgain: HOME_AGAIN_MS,
    limit: SWITCH_TIMEOUT_MS,
  },
): Promise<IosBackground> {
  if (app === SPRINGBOARD) {
    throw new LoupeError(
      'invalid_input',
      'The home screen has no background to go to: give the bundle id of an app in "app".',
    )
  }
  await readIosDisplay(runner, target, app)
  const pressHome = () =>
    runner.request({ cmd: 'home' }, { timeout: REQUEST_TIMEOUT_MS })
  const ways = [
    pressHome,
    pressHome,
    () =>
      runner.request(
        { cmd: 'activate', app: SPRINGBOARD },
        { timeout: REQUEST_TIMEOUT_MS },
      ),
  ]
  let home = 0
  let left = false
  for (const [index, way] of ways.entries()) {
    await way()
    if (index === 0) home = Date.now()
    const last = index === ways.length - 1
    left = await until(
      runner,
      app,
      false,
      last ? timing.limit : timing.homeAgain,
    )
    if (left) break
  }
  if (!left) {
    throw new LoupeError(
      'timeout',
      `${app} stayed in front of ${target.name} after the home button, pressed two times, and after loupe activated the home screen.`,
    )
  }
  if (forMs === undefined) return { app }

  await untilElapsed(home, forMs)
  const away = Date.now() - home
  return { app, away, back: await foregroundIos(runner, target, app) }
}
