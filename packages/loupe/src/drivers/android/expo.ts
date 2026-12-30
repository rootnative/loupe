import { setTimeout as sleep } from 'node:timers/promises'
import { findElement } from '../../core/element'
import { LoupeError, throwIfCancelled } from '../../core/errors'
import { routeOfLink } from '../../core/link'
import { normalRoute, type ProbeReport } from '../../core/probe'
import { isTransient } from '../../core/wait'
import {
  CLOSE_BUTTON,
  ERROR_ACTIVITY,
  EXPO_GO,
  type ExpoGoError,
  expoGoErrorOf,
  type ExpoGoScreen,
  expoGoScreenOf,
  hasAppContent,
  otherRouteAdvice,
} from '../../expo/expo-go'
import { forceStopAndroid } from './app-switch'
import { type AndroidTarget } from './devices'
import { readWindowDisplay } from './display'
import { isAppWindow, readInFront } from './foreground'
import { type OpenedUrl, openUrlAndroid } from './open-url'
import { notRespondingPackage } from './parse'
import { tapAndroid } from './touch'
import { type AndroidUi, readAndroidUi } from './ui'
import { waitStillAndroid } from './wait'
import { startingUser } from './user'

// After a force-stop, the launcher stayed in front once after the link,
// and a second open 20 s later showed the app (round 10, API 35).
const OPEN_AGAIN_MS = 20_000
/**
 * The longest wait for a screen with no probe to keep still in one pass, so
 * a link that Expo Go lost can still come again: on an iOS simulator, one
 * wait took the whole time limit (262 s) on a home screen whose logo moves,
 * after the link to another route was lost. The same holds here. A link to
 * the root can't show another screen, so there one pass is enough.
 */
const STILL_WINDOW_MS = 20_000
const READ_INTERVAL = 500

/** The version name of Expo Go on the device. With no Expo Go: `no_handler`. */
export async function readExpoGoVersion(
  target: AndroidTarget,
): Promise<string | undefined> {
  const installed = await target.adb.result(['shell', 'pm', 'path', EXPO_GO])
  if (
    installed.code !== 0 ||
    !installed.stdout.toString('utf8').includes('package:')
  ) {
    throw (
      (await startingUser(target)) ??
      new LoupeError(
        'no_handler',
        `Expo Go isn't on ${target.serial}. Ask the user to install it: press "a" in "npx expo start", and the Expo CLI installs the Expo Go of the app's SDK.`,
      )
    )
  }
  const dump = await target.adb.text(['shell', 'dumpsys', 'package', EXPO_GO])
  return /versionName=(\S+)/.exec(dump)?.[1]
}

/**
 * Stops Expo Go and the app in it, so the next open starts a new process,
 * and waits until its process is gone (`forceStopAndroid`).
 */
export function forceStopExpoGo(
  target: AndroidTarget,
  limit?: number,
): Promise<void> {
  return forceStopAndroid(target, EXPO_GO, limit)
}

/** Gives the port of Metro on this machine to the device: `adb reverse`. */
export async function reverseAndroid(
  target: AndroidTarget,
  port: number,
): Promise<void> {
  await target.adb.run(['reverse', `tcp:${port}`, `tcp:${port}`])
}

export interface ShownInExpoGo {
  opened: OpenedUrl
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

interface ShowOptions {
  link: string
  /** The route to wait for when the app has the probe. */
  route?: string
  /** The direction to wait for when the app has the probe. */
  direction?: ProbeReport['direction']
  timeout: number
  /** How long after an open loupe opens the link again. */
  openAgain?: number
  /**
   * True when the app showed the probe before a stop: loupe then waits for
   * the probe, and takes no screen with no probe for the app.
   */
  probe?: boolean
  /** The longest still wait of a screen with no probe, in ms. Default: 20 000. */
  stillWindow?: number
}

/** The tree of Expo Go, or undefined while uiautomator can't read it. */
async function readExpoGo(
  target: AndroidTarget,
): Promise<AndroidUi | 'not_idle' | undefined> {
  try {
    return await readAndroidUi(target, EXPO_GO)
  } catch (error) {
    if (error instanceof LoupeError && error.code === 'not_idle') {
      return 'not_idle'
    }
    if (error instanceof LoupeError && error.code === 'app_not_in_front') {
      return undefined
    }
    throw error
  }
}

/** The tree of a read, or none when uiautomator couldn't read it. */
const treeOf = (read: AndroidUi | 'not_idle' | undefined) =>
  typeof read === 'object' ? read : undefined

/**
 * The route that the app's probe shows now. Undefined with no probe, with
 * Expo Go not in front, and while the screen doesn't keep still.
 */
export async function probeRouteInExpoGo(
  target: AndroidTarget,
): Promise<string | undefined> {
  return treeOf(await readExpoGo(target))?.probe?.report?.route
}

/** The error for an error page that a new start of Expo Go doesn't pass. */
function expoGoFailed(
  link: string,
  { text }: ExpoGoError,
  startedAgain: boolean,
): LoupeError {
  const says = text
    ? `: ${JSON.stringify(text)}.`
    : ', and loupe finds no text on it. Take a screenshot to see it.'
  const again = startedAgain
    ? ` loupe stopped Expo Go and opened ${link} again, and the page came back.`
    : ''
  return new LoupeError(
    'tool_failed',
    `Expo Go shows its error page, not the app${says}${again} Read the log of Metro for the cause.`,
  )
}

/**
 * Opens the link in Expo Go and waits until the app shows. On the way it
 * closes Expo Go's onboarding sheet and developer menu, and opens the link
 * again when the app isn't there 20 s after an open: not while Expo Go
 * shows its loading screen or a blank one, which a new open would start
 * again. With the probe, the app shows when the probe does, on the route.
 * With no probe, it shows when the screen has text, a label or a touch,
 * keeps still, and a read after that still finds no Expo Go screen. With
 * no probe and a link to the root, a screen with content that keeps moving
 * for one pass is the app too: another open of the link can only show it
 * again. An "isn't responding" dialog in front gives `app_not_in_front`,
 * which points to `loupe dismiss`. Expo Go's error page stays until a person
 * leaves it: the first time, loupe stops Expo Go and opens the link again,
 * and then it gives the text of the page.
 */
export async function showInExpoGo(
  target: AndroidTarget,
  {
    link,
    route,
    direction,
    timeout,
    openAgain = OPEN_AGAIN_MS,
    probe: expectProbe = false,
    stillWindow = STILL_WINDOW_MS,
  }: ShowOptions,
): Promise<ShownInExpoGo> {
  const start = Date.now()
  const rootLink = routeOfLink(link) === '/'
  const opened = await openUrlAndroid(target, link, EXPO_GO)
  let opens = 1
  let openedAt = start
  const reopens: string[] = []
  const closed: ShownInExpoGo['closed'] = []
  let last = 'nothing yet'
  // True while the last read found Expo Go's screen moving all the time.
  let notIdle = false
  // The last read found the app with no probe, and its screen moving.
  let moving = false
  let sawProbe = false
  // The route that the app's probe showed at the last read, when it isn't
  // the route of the link.
  let otherRoute: string | undefined
  let routeOpens = 0
  let restartedFrom: string | undefined
  let failedBefore = false

  // The last read found Expo Go's loading screen, or a blank one.
  let loading = false

  while (Date.now() - start < timeout) {
    throwIfCancelled(target.signal)
    let inExperience = false
    let appShows = false
    otherRoute = undefined
    moving = false
    loading = false

    try {
      const { focus } = await readWindowDisplay(target)
      inExperience =
        isAppWindow(focus, EXPO_GO) && !focus?.includes('LauncherActivity')
      if (!inExperience) {
        notIdle = false
        // Throws `app_not_in_front` with the advice to run `loupe dismiss`.
        if (notRespondingPackage(focus) !== undefined) {
          await readInFront(target, EXPO_GO)
        }
        last = isAppWindow(focus, EXPO_GO)
          ? "Expo Go's home screen"
          : target.kind === 'device'
            ? 'another window in front'
            : `${focus ?? 'no window'} in front`
      } else if (focus?.endsWith(ERROR_ACTIVITY)) {
        const page = expoGoErrorOf(
          treeOf(await readExpoGo(target))?.nodes ?? [],
        )
        if (failedBefore || !page.canRetry) {
          throw expoGoFailed(link, page, failedBefore)
        }
        last = `Expo Go's error page${page.text ? `: ${JSON.stringify(page.text)}` : ''}`
        await forceStopExpoGo(target)
        await openUrlAndroid(target, link, EXPO_GO)
        failedBefore = true
        opens += 1
        reopens.push(last)
        openedAt = Date.now()
      } else {
        const read = await readExpoGo(target)
        notIdle = read === 'not_idle'
        const ui = treeOf(read)
        const screen = ui && expoGoScreenOf(ui.nodes)
        if (!ui) {
          last = "Expo Go's screen, which didn't keep still for uiautomator"
        } else if (screen === 'onboarding' || screen === 'dev-menu') {
          const { point } = findElement(
            ui.nodes,
            CLOSE_BUTTON[screen],
            ui.display.size,
          )
          await tapAndroid(target, point, EXPO_GO)
          closed.push(screen)
          last = `Expo Go's ${screen === 'onboarding' ? 'onboarding sheet' : 'developer menu'}`
        } else if (screen === 'loading') {
          loading = true
          last = "Expo Go's loading screen"
        } else if (!ui.probe?.report && !hasAppContent(ui.nodes, 'android')) {
          // Expo Go's blank screen while the app's JavaScript loads: an open
          // now would start the load again. A slow emulator took more than
          // the 20 s between opens, 5 times in a row.
          loading = true
          last = 'a screen with no text, label or touch yet'
        } else if (!ui.probe?.report && (expectProbe || sawProbe)) {
          // A splash screen of the app can come before the app's probe.
          appShows = true
          last = 'the app with no probe yet'
        } else if (!ui.probe?.report) {
          appShows = true
          const remaining = Math.max(0, timeout - (Date.now() - start))
          const seen = await stillAppInExpoGo(
            target,
            Math.min(stillWindow, remaining),
          )
          if (seen === 'app') {
            return { opened, opens, reopens, closed, ms: Date.now() - start }
          }
          moving = seen === 'moving'
          // The home screen of a new Expo app animates a glow for 4
          // minutes, and each open of its root link only showed it again.
          if (moving && rootLink) {
            return { opened, opens, reopens, closed, ms: Date.now() - start }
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
              opened,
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
    } catch (error) {
      // A busy emulator can fail one read, or one adb call can pass its
      // limit, while the app still starts: the wait goes on.
      if (!isTransient(error)) throw error
      last = `a read that failed: ${error.message}`
    }

    // A link can get lost while Expo Go starts: open it once more.
    const stuck = !inExperience || appShows
    if (stuck && Date.now() - openedAt >= openAgain) {
      // A link doesn't always move an app that is open on another route: the
      // link to the root of an Expo Router app didn't. One more open first,
      // then a stop, so the app starts on the route of the link.
      if (otherRoute !== undefined) {
        if (routeOpens >= 1 && restartedFrom === undefined) {
          await forceStopExpoGo(target)
          restartedFrom = otherRoute
        }
        routeOpens += 1
      }
      await openUrlAndroid(target, link, EXPO_GO)
      opens += 1
      reopens.push(last)
      openedAt = Date.now()
    }
    await sleep(READ_INTERVAL)
  }

  if (notIdle) {
    throw new LoupeError(
      'not_idle',
      `Expo Go shows a screen after loupe opened ${link}, but it didn't keep still in ${Math.round(timeout / 1000)} s, so uiautomator can't read it. An animation that never stops, or a long one, can cause this. Take a screenshot to see the screen, wait until the animation ends, or open a route with no such animation.`,
    )
  }
  if (moving) {
    throw new LoupeError(
      'not_idle',
      `Expo Go shows a screen after loupe opened ${link}, but it didn't keep still in ${Math.round(timeout / 1000)} s, and the app has no probe, so loupe can't tell that the app has shown. An animation that never stops, or a long one, can cause this. Take a screenshot to see the screen, wait until the animation ends, or open a route with no such animation.`,
    )
  }
  const stillLoading = loading
    ? ' The app can still be loading its JavaScript: on a slow machine, a cold load can take minutes. Give a longer timeout.'
    : ''
  throw new LoupeError(
    'timeout',
    `Expo Go didn't show the app in ${Math.round(timeout / 1000)} s after loupe opened ${link} (${opens === 1 ? 'once' : `${opens} times`}). The last read: ${last}.${stillLoading}${otherRouteAdvice(otherRoute, route, restartedFrom)}`,
  )
}

/**
 * With no probe: `app` when the screen keeps still within `timeout`, and a
 * read after that still finds the app, not an Expo Go screen (the
 * onboarding sheet can come a moment after the app, CI 45599663119);
 * `moving` when it doesn't keep still; else `other`.
 */
async function stillAppInExpoGo(
  target: AndroidTarget,
  timeout: number,
): Promise<'app' | 'moving' | 'other'> {
  const still = await waitStillAndroid(target, EXPO_GO, {
    timeout,
    interval: READ_INTERVAL,
  })
  if (!still.still) return 'moving'
  const again = treeOf(await readExpoGo(target))
  return again !== undefined &&
    expoGoScreenOf(again.nodes) === undefined &&
    !again.probe?.report &&
    hasAppContent(again.nodes, 'android')
    ? 'app'
    : 'other'
}
