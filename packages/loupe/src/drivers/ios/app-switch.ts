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
 * After this time with the app still in front, loupe presses home once
 * more. CI runs 46259947157, 46270078136 and 46271225298 looked like
 * missed presses; run 46273087149 showed the home screen at that moment
 * (see `leftFront`). The second press stays as a guard.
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

/** Reads until `test` gives true, for `limit` ms at most. */
async function untilTrue(
  test: () => Promise<boolean>,
  limit: number,
): Promise<boolean> {
  const deadline = Date.now() + limit
  for (;;) {
    if (await test()) return true
    if (Date.now() >= deadline) return false
    await sleep(POLL_MS)
  }
}

/** Reads until `inFront` gives `wanted`, for `limit` ms at most. */
const until = (
  runner: RunnerClient,
  app: string,
  wanted: boolean,
  limit = SWITCH_TIMEOUT_MS,
): Promise<boolean> =>
  untilTrue(async () => (await inFront(runner, app)) === wanted, limit)

/**
 * True when `app` left the front: the home screen shows, or XCUITest says
 * that the app doesn't run in front. XCUITest's state of an app can say
 * `runningForeground` long after the app left: in CI run 46273087149 it
 * did for more than 16 s, while the home screen showed. The home screen
 * comes from Springboard's tree, which XCUITest reads at each request.
 */
async function leftFront(runner: RunnerClient, app: string): Promise<boolean> {
  const { home } = await runner.request({ cmd: 'display', app: SPRINGBOARD })
  return home === true || !(await inFront(runner, app))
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
  /** How long loupe waits after the first press before the second one. */
  homeAgain: number
  /** How long the second press gets. */
  limit: number
}

/**
 * Sends `app` to the background with the home button, after a check that
 * it's in front, and waits until it leaves: until the home screen shows,
 * or XCUITest says so. With `forMs`, brings the app back after that time
 * (see `foregroundIos`).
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
  const left = () => leftFront(runner, app)
  await pressHome()
  const home = Date.now()
  if (!(await untilTrue(left, timing.homeAgain))) {
    await pressHome()
    if (!(await untilTrue(left, timing.limit))) {
      throw new LoupeError(
        'timeout',
        `${app} stayed in front of ${target.name} after the home button, pressed two times.`,
      )
    }
  }
  if (forMs === undefined) return { app }

  await untilElapsed(home, forMs)
  const away = Date.now() - home
  return { app, away, back: await foregroundIos(runner, target, app) }
}
