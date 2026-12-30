import path from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import { type CommandContext } from '../../core/context'
import { findElement } from '../../core/element'
import { LoupeError, throwIfCancelled } from '../../core/errors'
import { routeOfLink } from '../../core/link'
import { normalRoute, type ProbeReport } from '../../core/probe'
import { isNotYet } from '../../core/wait'
import {
  CLOSE_BUTTON,
  describeError,
  EXPO_GO_IOS,
  expoGoErrorIos,
  expoGoFailed,
  type ExpoGoScreen,
  expoGoScreenOf,
  hasAppContent,
  otherRouteAdvice,
} from '../../expo/expo-go'
import { type IosTarget } from '../select'
import { answerLinkAlert, openLinkIos } from './open-url'
import { type RunnerClient } from './runner-client'
import { createSimctl, readAppContainer } from './simctl'
import { tapIos } from './touch'
import { type IosUi, readIosUi } from './ui'
import { waitStillIos } from './wait'

// A link can get lost while Expo Go starts: the Android rounds opened it
// again after 20 s, and so did round 11 on iOS. There, after a restart,
// Expo Go kept "Opening project..." until a second open 4 times out of 5,
// and then showed the app in about a second: so on iOS, the loading
// screen counts as stuck too.
const OPEN_AGAIN_MS = 20_000
/**
 * The longest wait for a screen with no probe to keep still in one pass,
 * so a link that Expo Go lost can still come again: in M3.12 one wait took
 * the whole time limit (262 s) on the fresh app's home screen, whose logo
 * moves, after the link to another route was lost. A link to the root
 * can't show another screen, so there one pass is enough.
 */
const STILL_WINDOW_MS = 20_000
const READ_INTERVAL = 500

/**
 * What the last read saw when the app shows its screen but no probe is in
 * the tree. On iOS a native modal hides the views under it from the tree,
 * and the probe with them.
 */
const NO_PROBE_IN_TREE =
  "the app's screen, but no probe in the tree. On iOS a native modal (a route presented as modal, transparentModal or formSheet) hides the views under it from the tree, the probe too: render <LoupeProbe /> in the modal's screen as well"

/**
 * The version of Expo Go on the simulator, from the Info.plist of its app
 * folder: `simctl appinfo` lists only some keys of it, and not the version
 * (CI run 46284702756). With no Expo Go: `no_handler`, with the way to
 * install it. Undefined when loupe can't read the version.
 */
export async function readExpoGoVersionIos(
  context: CommandContext,
  target: IosTarget,
): Promise<string | undefined> {
  let folder: string
  try {
    folder = await readAppContainer(context, target, EXPO_GO_IOS)
  } catch (error) {
    if (!(error instanceof LoupeError && error.code === 'tool_failed')) {
      throw error
    }
    throw new LoupeError(
      'no_handler',
      `Expo Go isn't on ${target.name}. Ask the user to install it: press "i" in "npx expo start", and the Expo CLI installs the Expo Go of the app's SDK.`,
      { cause: error },
    )
  }
  try {
    const result = await context.exec('plutil', [
      '-extract',
      'CFBundleShortVersionString',
      'raw',
      '-o',
      '-',
      // A macOS path, also when the tests run on Windows.
      path.posix.join(folder, 'Info.plist'),
    ])
    const version = result.stdout.toString('utf8').trim()
    return result.code === 0 && version ? version : undefined
  } catch (error) {
    if (error instanceof LoupeError && error.code === 'tool_missing') {
      return undefined
    }
    throw error
  }
}

/**
 * Stops Expo Go and the app in it, so the next open starts a new process.
 * Expo Go that doesn't run is fine.
 */
export async function terminateExpoGoIos(
  context: CommandContext,
  target: IosTarget,
): Promise<void> {
  try {
    await createSimctl(context).text(['terminate', target.udid, EXPO_GO_IOS])
  } catch (error) {
    if (!(error instanceof LoupeError && error.code === 'tool_failed')) {
      throw error
    }
  }
}

export interface ShownInExpoGoIos {
  /** How many times loupe opened the link. */
  opens: number
  /** What the last read saw before each time that loupe opened it again. */
  reopens: string[]
  /** The Expo Go sheets that loupe closed, in order. */
  closed: Exclude<ExpoGoScreen, 'loading'>[]
  /** From the first open until the app showed. */
  ms: number
  /** Left out when the app has no probe. */
  probe?: ProbeReport
  /**
   * The route that the app kept through two opens of the link, when loupe
   * stopped Expo Go for it. Left out when loupe didn't.
   */
  restartedFrom?: string
}

export interface ShowOptionsIos {
  link: string
  /** The route to wait for when the app has the probe. */
  route?: string
  /** The direction to wait for when the app has the probe. */
  direction?: ProbeReport['direction']
  timeout: number
  /** How long after an open loupe opens the link again. */
  openAgain?: number
  /** Milliseconds between two reads. */
  interval?: number
  /**
   * True when the app showed the probe before a stop: loupe then waits for
   * the probe, and takes no screen with no probe for the app.
   */
  probe?: boolean
  /**
   * The app's name, from the manifest: a screen whose only content is that
   * name is Expo Go's blank screen before the app draws.
   */
  appName?: string
}

/** True when XCUITest says that Expo Go runs in front. */
async function runsInFront(runner: RunnerClient): Promise<boolean> {
  const { state } = await runner.request({ cmd: 'state', app: EXPO_GO_IOS })
  return state === 'runningForeground'
}

/** The tree of Expo Go, or undefined while it isn't in front or can't be read. */
async function readExpoGoIos(
  runner: RunnerClient,
  target: IosTarget,
): Promise<IosUi | undefined> {
  try {
    return await readIosUi(runner, target, EXPO_GO_IOS)
  } catch (error) {
    // Not in front, moving, or a read that a busy simulator failed.
    if (isNotYet(error)) return undefined
    throw error
  }
}

/**
 * The report of the app's probe now. Undefined with no probe, and with
 * Expo Go not in front.
 */
export async function probeInExpoGoIos(
  runner: RunnerClient,
  target: IosTarget,
): Promise<ProbeReport | undefined> {
  return (await readExpoGoIos(runner, target))?.probe?.report
}

/**
 * Opens the link in Expo Go and waits until the app shows, as on Android
 * (see `showInExpoGo`). On the way it answers the "Open in “Expo Go”?" of
 * iOS, closes Expo Go's developer menu (a fresh Expo Go shows it once, in
 * round 11), and opens the link again when the app isn't there 20 s after
 * an open. With the probe, the app shows when the probe does, on the
 * route; with no probe, when the screen has content, keeps still, and a
 * read after that still finds no Expo Go screen. With no probe and a link
 * to the root, a screen with content that keeps moving for one pass is the
 * app too: another open of the link can only show it again. For Expo Go's
 * error page, loupe stops Expo Go and opens the link again once, and then
 * it gives the text of the page.
 */
export async function showInExpoGoIos(
  context: CommandContext,
  runner: RunnerClient,
  target: IosTarget,
  {
    link,
    route,
    direction,
    timeout,
    openAgain = OPEN_AGAIN_MS,
    interval = READ_INTERVAL,
    probe: expectProbe = false,
    appName,
  }: ShowOptionsIos,
): Promise<ShownInExpoGoIos> {
  const start = Date.now()
  const rootLink = routeOfLink(link) === '/'
  await openLinkIos(context, target, link)
  let opens = 1
  let openedAt = start
  let answered = false
  const reopens: string[] = []
  const closed: ShownInExpoGoIos['closed'] = []
  let last = 'nothing yet'
  // The last read found the app with no probe, and its screen moving.
  let moving = false
  let sawProbe = false
  // The route that the app's probe showed at the last read, when it isn't
  // the route of the link.
  let otherRoute: string | undefined
  let routeOpens = 0
  let restartedFrom: string | undefined
  let failedBefore = false

  while (Date.now() - start < timeout) {
    throwIfCancelled(target.signal)
    const ui = await readExpoGoIos(runner, target)
    let appShows = false
    let loading = false
    moving = false
    otherRoute = undefined

    if (!ui) {
      // Expo Go that runs in front with no window yet is starting: no link
      // alert can be over it, and Springboard's tree is slow on a busy Mac
      // (more than 30 s in M3.12).
      if (!answered && !(await runsInFront(runner))) {
        answered =
          (await answerLinkAlert(context, runner, target, EXPO_GO_IOS)) !==
          undefined
        if (answered) {
          last = 'the link alert of iOS'
          openedAt = Date.now()
          continue
        }
      }
      last = 'Expo Go not in front'
    } else {
      const screen = expoGoScreenOf(ui.nodes)
      const failure = ui.probe?.report ? undefined : expoGoErrorIos(ui.nodes)
      if (failure && !screen) {
        if (failedBefore || !failure.canRetry) {
          throw expoGoFailed(link, failure, failedBefore)
        }
        last = describeError(failure)
        await terminateExpoGoIos(context, target)
        await openLinkIos(context, target, link)
        failedBefore = true
        // iOS can ask again for the link after the stop.
        answered = false
        opens += 1
        reopens.push(last)
        openedAt = Date.now()
      } else if (screen === 'onboarding' || screen === 'dev-menu') {
        const { point } = findElement(
          ui.nodes,
          CLOSE_BUTTON[screen],
          ui.display.size,
        )
        await tapIos(runner, target, EXPO_GO_IOS, point)
        closed.push(screen)
        last = `Expo Go's ${screen === 'onboarding' ? 'onboarding sheet' : 'developer menu'}`
      } else if (screen === 'loading') {
        loading = true
        last = "Expo Go's loading screen"
      } else if (!ui.probe?.report && (expectProbe || sawProbe)) {
        // In M3.12, expo-rtl took a screen a moment before the app with its
        // probe as the app, and couldn't see the direction.
        appShows = true
        last = hasAppContent(ui.nodes, 'ios', appName)
          ? NO_PROBE_IN_TREE
          : 'the app with no probe yet'
      } else if (
        !ui.probe?.report &&
        !hasAppContent(ui.nodes, 'ios', appName)
      ) {
        // A blank screen too: after a restart Expo Go can keep it until the
        // link comes again (M3.12: 257 s with one open).
        loading = true
        last = 'a screen with no text, label or touch yet'
      } else if (!ui.probe?.report) {
        appShows = true
        const remaining = Math.max(0, timeout - (Date.now() - start))
        const seen = await stillAppIos(
          runner,
          target,
          Math.min(STILL_WINDOW_MS, remaining),
          interval,
          appName,
        )
        if (seen === 'app') {
          return { opens, reopens, closed, ms: Date.now() - start }
        }
        moving = seen === 'moving'
        // The home screen of a new Expo app animates a glow for 4 minutes,
        // and each open of its root link only showed it again (12 opens).
        if (moving && rootLink) {
          return { opens, reopens, closed, ms: Date.now() - start }
        }
        last = moving
          ? "the app with no probe, and its screen didn't keep still"
          : 'the app with no probe, then another screen'
      } else {
        const probe = ui.probe.report
        appShows = true
        sawProbe = true
        const onRoute =
          route === undefined ||
          probe.route === undefined ||
          normalRoute(probe.route) === normalRoute(route)
        const inDirection =
          direction === undefined || probe.direction === direction
        if (onRoute && inDirection) {
          return {
            opens,
            reopens,
            closed,
            ms: Date.now() - start,
            probe,
            ...(restartedFrom === undefined ? {} : { restartedFrom }),
          }
        }
        if (!onRoute) otherRoute = probe.route
        last = onRoute
          ? `the app in ${probe.direction}`
          : `the app on ${probe.route}`
      }
    }

    const stuck = !ui || appShows || loading
    if (stuck && Date.now() - openedAt >= openAgain) {
      // A link doesn't always move an app that is open on another route: the
      // link to the root of an Expo Router app didn't. One more open first,
      // then a stop, so the app starts on the route of the link.
      if (otherRoute !== undefined) {
        if (routeOpens >= 1 && restartedFrom === undefined) {
          await terminateExpoGoIos(context, target)
          restartedFrom = otherRoute
        }
        routeOpens += 1
      }
      await openLinkIos(context, target, link)
      opens += 1
      reopens.push(last)
      openedAt = Date.now()
    }
    await sleep(interval)
  }

  if (moving) {
    throw new LoupeError(
      'not_idle',
      `Expo Go shows a screen after loupe opened ${link}, but it didn't keep still in ${Math.round(timeout / 1000)} s, and the app has no probe, so loupe can't tell that the app has shown. An animation that never stops, or a long one, can cause this. Take a screenshot to see the screen, wait until the animation ends, or open a route with no such animation.`,
    )
  }
  throw new LoupeError(
    'timeout',
    `Expo Go didn't show the app in ${Math.round(timeout / 1000)} s after loupe opened ${link} (${opens === 1 ? 'once' : `${opens} times`}). The last read: ${last}.${otherRouteAdvice(otherRoute, route, restartedFrom)}`,
  )
}

/**
 * With no probe: `app` when the screen keeps still within `timeout`, and a
 * read after that still finds the app, not an Expo Go screen; `moving`
 * when it doesn't keep still; else `other`.
 */
async function stillAppIos(
  runner: RunnerClient,
  target: IosTarget,
  timeout: number,
  interval: number,
  appName: string | undefined,
): Promise<'app' | 'moving' | 'other'> {
  const still = await waitStillIos(runner, target, EXPO_GO_IOS, {
    timeout,
    interval,
  })
  if (!still.still) return 'moving'
  const again = await readExpoGoIos(runner, target)
  return again !== undefined &&
    expoGoScreenOf(again.nodes) === undefined &&
    expoGoErrorIos(again.nodes) === undefined &&
    !again.probe?.report &&
    hasAppContent(again.nodes, 'ios', appName)
    ? 'app'
    : 'other'
}
