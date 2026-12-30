import { type CheckOptions, type RuleName } from '../../core/check'
import { type CommandContext } from '../../core/context'
import { restartInDirection } from '../../core/direction'
import { LoupeError } from '../../core/errors'
import {
  RESTART_TIMEOUT,
  type SweepDirection,
  type SweepDriver,
  type SweepMetro,
  type SweepTheme,
} from '../../core/sweep'
import { type Theme } from '../../core/theme'
import {
  DEFAULT_WAIT_INTERVAL,
  screenStillFor,
  isNotYet,
  notStill,
  takeScreenBefore,
} from '../../core/wait'
import { routeOfLink } from '../../core/link'
import { normalRoute } from '../../core/probe'
import { cropToPage } from '../../core/screenshot'
import { browserOf } from '../../core/web'
import { EXPO_GO_IOS } from '../../expo/expo-go'
import { readExpoApp } from '../../expo/metro'
import { directionOf, switchRtl } from '../../expo/rtl'
import { type IosTarget } from '../select'
import { checkIos } from './check'
import {
  readDeviceOrientation,
  readIosDisplay,
  rotateIos,
  setDeviceOrientation,
} from './display'
import { showInExpoGoIos, terminateExpoGoIos } from './expo'
import { answerLinkAlert, openLinkIos, openUrlIos } from './open-url'
import { reloadIos } from './reload'
import { setForceRtlIos } from './rtl'
import { type RunnerClient } from './runner-client'
import { captureIos } from './screenshot'
import { flingToTopIos, scrollOnceIos } from './scroll'
import { createSimctl } from './simctl'
import { readTextSizeIos, setTextSizeIos } from './text-size'
import { readThemeIos, restoreThemeIos, setThemeIos } from './theme'
import { readIosUi } from './ui'
import { stillSourceIos, waitForElementIos, waitStillIos } from './wait'

export interface IosSweepTiming {
  /** Milliseconds to wait for each screen to keep still. */
  waitTimeout: number
  /** Milliseconds to wait for the screen to turn. Default: 5000. */
  rotateTimeout?: number
  /** Milliseconds for Expo Go to show the app after a restart. Default: `RESTART_TIMEOUT`. */
  coldTimeout?: number
  /**
   * Milliseconds after loupe sends the link, or answers its alert, until
   * it sends the link again, while the probe shows another route. Each
   * next time waits once more as long. Default: `RESEND_AFTER_MS`.
   */
  resendAfter?: number
}

/**
 * iOS can lose a link: the app stays on its route, with no alert, or after
 * loupe tapped Open in the alert (CI runs `46959745612` and `47524748920`;
 * a sweep of 47 links in Expo Go lost 3 of them, on a busy Mac). Each lost
 * link that was sent again by hand moved the app. iOS can ask again for a
 * link sent again, and the wait for the route answers that alert too.
 */
const RESEND_AFTER_MS = 3000

/** The most times that loupe sends one link again. */
const MAX_RESENDS = 2

/** The message of a failed restore, as a warning. */
async function orWarning(restore: () => Promise<unknown>): Promise<string[]> {
  try {
    await restore()
    return []
  } catch (error) {
    if (!(error instanceof LoupeError)) throw error
    return [error.message]
  }
}

/** The warnings of a restore, or the message of a failed one. */
async function warningsOf(restore: () => Promise<string[]>): Promise<string[]> {
  try {
    return await restore()
  } catch (error) {
    if (!(error instanceof LoupeError)) throw error
    return [error.message]
  }
}

/**
 * The sweep on an iOS simulator, through its runner. It turns the screen
 * and sets the appearance only when they differ, with the app's screen
 * open, so an app that keeps its own orientation gives
 * `orientation_locked` for that screen. The look it puts back at the end is
 * the device orientation and the appearance. For an app outside Expo Go,
 * it sets React Native's forceRTL flag as `rtl` does, and removes it at the
 * end. With `metro`, it sets the
 * direction of the app in Expo Go as `expo-rtl` does, and puts it back, and
 * a cold open knows the app's name: a screen with only that name is Expo
 * Go's blank screen, not the app.
 */
export function iosSweepDriver(
  context: CommandContext,
  runner: RunnerClient,
  target: IosTarget,
  app: string,
  rules: readonly RuleName[],
  {
    waitTimeout,
    failTruncated,
    rotateTimeout = 5000,
    coldTimeout = RESTART_TIMEOUT,
    resendAfter = RESEND_AFTER_MS,
  }: IosSweepTiming & Pick<CheckOptions, 'failTruncated'>,
  metro?: SweepMetro,
): SweepDriver {
  let lastUrl: string | undefined
  let lastProbe = false
  /** When loupe last sent `lastUrl`, or answered its alert. */
  let sentAt: number | undefined
  let resends = 0
  let shownTheme: SweepTheme | undefined
  let appName: Promise<string | undefined> | undefined

  /** The app's name from Metro; undefined when loupe can't read it. */
  const nameOfApp = () =>
    (appName ??= metro
      ? readExpoApp(metro.context, metro.port, 'ios').then(
          ({ name }) => name,
          (error: unknown) => {
            if (error instanceof LoupeError) return undefined
            throw error
          },
        )
      : Promise.resolve(undefined))

  /** Opens the link in a stopped Expo Go, and waits for the app. */
  const openCold = async (
    url: string,
    direction: SweepDirection | undefined,
    probe: boolean,
  ) =>
    showInExpoGoIos(context, runner, target, {
      link: url,
      route: routeOfLink(url),
      direction,
      timeout: coldTimeout,
      probe,
      appName: await nameOfApp(),
    })

  const needMetro = (): SweepMetro => {
    if (!metro) {
      throw new LoupeError(
        'invalid_input',
        'A sweep with direction in Expo Go needs the Metro of the app.',
      )
    }
    return metro
  }

  /**
   * Sets the direction of an app outside Expo Go as `rtl` does, and leaves
   * the app in it, on the last link. Gives the warnings.
   */
  const flagDirection = async (
    direction: SweepDirection,
  ): Promise<string[]> => {
    const done = await restartInDirection(
      app,
      direction === 'rtl' ? 'on' : 'off',
      (beforeStart) =>
        reloadIos(context, runner, target, {
          app,
          link: lastUrl,
          timeout: coldTimeout,
          beforeStart,
        }),
      () => setForceRtlIos(context, target, app, direction === 'rtl'),
    )
    return done.shown.warnings
  }

  return {
    look: async () => ({
      orientation: await readDeviceOrientation(runner),
      theme: await readThemeIos(context, target),
    }),
    open: async (url, { cold, direction, probe = false }) => {
      lastUrl = url
      lastProbe = probe
      resends = 0
      // A cold Expo Go shows its loading screen and its developer menu, and
      // can lose the link.
      if (cold && app === EXPO_GO_IOS) {
        await openCold(url, direction, probe)
      } else {
        await openUrlIos(context, runner, target, app, url)
      }
      sentAt = Date.now()
    },
    setDirection: async (direction) => {
      if (app !== EXPO_GO_IOS) {
        return { restarted: false, warnings: await flagDirection(direction) }
      }
      const { context: metroContext, port } = needMetro()
      const change = await switchRtl(
        metroContext,
        port,
        direction === 'rtl' ? 'on' : 'off',
      )
      if (!change.changed) return { restarted: false }
      await terminateExpoGoIos(context, target)
      return { restarted: true }
    },
    reload: async () => {
      await createSimctl(context).text(['terminate', target.udid, app])
    },
    rotate: async (orientation) => {
      const { orientation: now } = await readIosDisplay(runner, target, app)
      if (now === orientation) return
      await rotateIos(runner, target, app, orientation, {
        timeout: rotateTimeout,
      })
    },
    setTheme: async (theme) => {
      // The first link of each theme checks the probe, also when the setting
      // is that theme already: a variant whose theme the app doesn't show
      // stops there.
      if (
        shownTheme === theme &&
        (await readThemeIos(context, target)) === theme
      ) {
        return []
      }
      const { warnings } = await setThemeIos(
        context,
        runner,
        target,
        app,
        theme,
      )
      shownTheme = theme
      return warnings
    },
    textSize: async () => (await readTextSizeIos(context, target)).scale,
    setTextSize: async (scale) => ({
      scale: (await setTextSizeIos(context, target, scale)).scale,
      restarted: false,
    }),
    waitForElement: (selector) =>
      waitForElementIos(runner, target, app, selector, {
        timeout: waitTimeout,
        interval: DEFAULT_WAIT_INTERVAL,
      }),
    waitStill: async () => {
      const still = await waitStillIos(runner, target, app, {
        timeout: waitTimeout,
        interval: DEFAULT_WAIT_INTERVAL,
        stillFor: screenStillFor(waitTimeout),
      })
      if (!still.still) {
        throw new LoupeError(
          'timeout',
          `The link opened, but ${notStill(still)}`,
        )
      }
    },
    screenBefore: () =>
      takeScreenBefore(stillSourceIos(runner, target, app), {
        timeout: waitTimeout,
        interval: DEFAULT_WAIT_INTERVAL,
        signal: target.signal,
      }),
    probeRoute: async (expected) => {
      // openUrlIos looks for the link alert for a few seconds only. On a
      // slow simulator the alert shows later and holds back this link and
      // each link after it, so the wait for the route answers it too.
      const answerAlert = async () => {
        if (expected === undefined) return
        if (await answerLinkAlert(context, runner, target, app)) {
          sentAt = Date.now()
          return
        }
        if (
          lastUrl !== undefined &&
          sentAt !== undefined &&
          resends < MAX_RESENDS &&
          Date.now() - sentAt >= resendAfter * (resends + 1)
        ) {
          resends += 1
          await openLinkIos(context, target, lastUrl)
          sentAt = Date.now()
        }
      }
      let shown: string | undefined
      try {
        shown = (await readIosUi(runner, target, app)).probe?.report?.route
      } catch (error) {
        if (isNotYet(error)) await answerAlert()
        throw error
      }
      if (
        expected !== undefined &&
        (shown === undefined || normalRoute(shown) !== normalRoute(expected))
      ) {
        await answerAlert()
      }
      return shown
    },
    check: async () => {
      const { check, png, ui } = await checkIos(
        runner,
        target,
        app,
        rules,
        { failTruncated },
        true,
      )
      if (!png) {
        throw new LoupeError('internal', 'The check took no screenshot.')
      }
      return {
        check,
        png: cropToPage(png, ui),
        route: ui.probe?.report?.route,
      }
    },
    capture: async () => {
      const { png } = await captureIos(runner, target, app)
      if (browserOf(app) === undefined) return png
      try {
        return cropToPage(png, await readIosUi(runner, target, app))
      } catch (error) {
        if (!(error instanceof LoupeError)) throw error
        return png
      }
    },
    scroll: async () => {
      const scrolled = await scrollOnceIos(runner, target, app)
      return (
        scrolled && {
          back: () => flingToTopIos(runner, target, app, scrolled),
        }
      )
    },
    restore: async (look, changed) => [
      ...(changed.orientation
        ? await orWarning(async () => {
            if ((await readDeviceOrientation(runner)) !== look.orientation) {
              await setDeviceOrientation(runner, look.orientation)
            }
          })
        : []),
      ...(changed.theme
        ? await orWarning(() =>
            restoreThemeIos(context, target, look.theme as Theme),
          )
        : []),
      // Outside Expo Go, the flag goes, and the app starts again on its
      // last link.
      ...(changed.direction && app !== EXPO_GO_IOS
        ? await warningsOf(() => flagDirection('ltr'))
        : []),
      // app.json goes back as it was, and the app opens its last link again
      // in that direction.
      ...(changed.direction && app === EXPO_GO_IOS && metro
        ? await orWarning(async () => {
            const change = await switchRtl(metro.context, metro.port, 'off')
            if (!change.changed) return
            await terminateExpoGoIos(context, target)
            if (lastUrl) {
              await openCold(lastUrl, directionOf(change), lastProbe)
            }
          })
        : []),
    ],
  }
}
