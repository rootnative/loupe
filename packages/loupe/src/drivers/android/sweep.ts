import { type CheckOptions, type RuleName } from '../../core/check'
import { restartInDirection } from '../../core/direction'
import { type Orientation } from '../../core/display'
import { LoupeError } from '../../core/errors'
import {
  RESTART_TIMEOUT,
  type SweepDirection,
  type SweepDriver,
  type SweepMetro,
  type SweepTheme,
} from '../../core/sweep'
import {
  DEFAULT_WAIT_INTERVAL,
  screenStillFor,
  notStill,
  takeScreenBefore,
} from '../../core/wait'
import { isWebLink, routeOfLink } from '../../core/link'
import { cropToPage } from '../../core/screenshot'
import { browserOf } from '../../core/web'
import { EXPO_GO } from '../../expo/expo-go'
import { DEFAULT_PORT } from '../../expo/metro'
import { directionOf, switchRtl } from '../../expo/rtl'
import { forceStopAndroid } from './app-switch'
import { keepChromePage, type KeptPage } from './chrome'
import { windowPackage } from './foreground'
import { checkAndroid } from './check'
import { type AndroidTarget } from './devices'
import {
  readAndroidDisplay,
  readAutoRotate,
  rotateAndroid,
  turnOnAutoRotate,
} from './display'
import { showInExpoGo } from './expo'
import { openUrlAndroid } from './open-url'
import { reloadAndroid } from './reload'
import { setForceRtlAndroid } from './rtl'
import { captureAndroid } from './screenshot'
import { type ThemeSetting } from '../../core/theme'
import { flingToTopAndroid, scrollOnceAndroid } from './scroll'
import { readTextSizeAndroid, setTextSizeAndroid } from './text-size'
import { readThemeAndroid, restoreThemeAndroid, setThemeAndroid } from './theme'
import { readAndroidPageUi, readAndroidUi } from './ui'
import {
  stillSourceAndroid,
  waitForElementAndroid,
  waitStillAndroid,
} from './wait'

export interface SweepTiming {
  /** Milliseconds to wait for each screen to keep still. */
  waitTimeout: number
  /** Milliseconds to wait for the screen to turn. Default: 5000. */
  rotateTimeout?: number
  /** Milliseconds for Expo Go to show the app after a restart. Default: `RESTART_TIMEOUT`. */
  coldTimeout?: number
}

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
 * The sweep on an Android device. It turns the screen and sets the theme
 * only when they differ, with the app's screen open, so an app that sets
 * its own orientation gives `orientation_locked` for that screen. With
 * `metro`, it sets the direction of the app in Expo Go as `expo-rtl` does;
 * for another app it sets React Native's forceRTL flag as `rtl` does, and
 * `port` is Metro's, for `adb reverse` when the app starts again.
 */
export function androidSweepDriver(
  target: AndroidTarget,
  app: string | undefined,
  rules: readonly RuleName[],
  {
    waitTimeout,
    failTruncated,
    rotateTimeout = 5000,
    coldTimeout = RESTART_TIMEOUT,
  }: SweepTiming & Pick<CheckOptions, 'failTruncated'>,
  metro?: SweepMetro,
  port = DEFAULT_PORT,
): SweepDriver {
  let lastUrl: string | undefined
  let lastProbe = false
  let shownTheme: SweepTheme | undefined
  // The accessibility service that keeps a web page in Chrome's tree: on
  // from the first web link to the end of the sweep.
  let keptPage: KeptPage | undefined
  // Auto-rotate before the first turn: each turn locks the rotation.
  let autoRotate: boolean | undefined

  const turnTo = async (orientation: Orientation) => {
    if ((await readAndroidDisplay(target)).orientation === orientation) return
    autoRotate ??= await readAutoRotate(target)
    await rotateAndroid(target, orientation, { timeout: rotateTimeout })
  }

  /** Opens the link in a stopped Expo Go, and waits for the app. */
  const openCold = (
    url: string,
    direction: SweepDirection | undefined,
    probe: boolean,
  ) =>
    showInExpoGo(target, {
      link: url,
      route: routeOfLink(url),
      direction,
      timeout: coldTimeout,
      probe,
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
    if (!app) {
      throw new LoupeError(
        'invalid_input',
        'A sweep with direction needs app: the package of the app whose React Native forceRTL flag loupe sets.',
      )
    }
    const done = await restartInDirection(
      app,
      direction === 'rtl' ? 'on' : 'off',
      (beforeStart) =>
        reloadAndroid(target, {
          app,
          link: lastUrl,
          port,
          timeout: coldTimeout,
          beforeStart,
        }),
      () => setForceRtlAndroid(target, app, direction === 'rtl'),
    )
    return done.shown.warnings
  }

  return {
    look: async () => ({
      orientation: (await readAndroidDisplay(target)).orientation,
      theme: await readThemeAndroid(target),
    }),
    open: async (url, { cold, direction, probe = false }) => {
      lastUrl = url
      lastProbe = probe
      if (isWebLink(url) && !keptPage) keptPage = await keepChromePage(target)
      // A cold Expo Go shows its loading screen, can lose the link, and the
      // app can show its first route before the one of the link.
      if (cold && app === EXPO_GO) {
        await openCold(url, direction, probe)
        return
      }
      await openUrlAndroid(target, url, app)
    },
    setDirection: async (direction) => {
      if (app !== EXPO_GO) {
        return { restarted: false, warnings: await flagDirection(direction) }
      }
      const { context, port } = needMetro()
      const change = await switchRtl(
        context,
        port,
        direction === 'rtl' ? 'on' : 'off',
      )
      if (!change.changed) return { restarted: false }
      await forceStopAndroid(target, EXPO_GO)
      return { restarted: true }
    },
    reload: async () => {
      if (!app) {
        throw new LoupeError(
          'invalid_input',
          'A restart of the app in a sweep (reloadEvery, or a link to the root while the app shows another route) needs app: the package that loupe stops.',
        )
      }
      await forceStopAndroid(target, app)
    },
    rotate: turnTo,
    setTheme: async (theme) => {
      // The first link of each theme checks the probe, also when the setting
      // is that theme already: a variant whose theme the app doesn't show
      // stops there.
      if (shownTheme === theme && (await readThemeAndroid(target)) === theme) {
        return []
      }
      const { warnings } = await setThemeAndroid(target, theme, app)
      shownTheme = theme
      return warnings
    },
    textSize: async () => (await readTextSizeAndroid(target)).scale,
    setTextSize: async (scale) => {
      const before = await readTextSizeAndroid(target)
      if (Math.abs(before.scale - scale) <= 0.005) {
        return { scale: before.scale, restarted: false }
      }
      const now = await setTextSizeAndroid(target, scale)
      // Android starts the screen of an app again for a new font scale, and
      // Expo Go then shows an empty screen until it starts again.
      if (app) await forceStopAndroid(target, app)
      return { scale: now.scale, restarted: app !== undefined }
    },
    waitForElement: (selector) =>
      waitForElementAndroid(target, app, selector, {
        timeout: waitTimeout,
        interval: DEFAULT_WAIT_INTERVAL,
      }),
    waitStill: async () => {
      const still = await waitStillAndroid(target, app, {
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
      takeScreenBefore(stillSourceAndroid(target, app), {
        timeout: waitTimeout,
        interval: DEFAULT_WAIT_INTERVAL,
        signal: target.signal,
      }),
    probeRoute: async () =>
      (await readAndroidUi(target, app)).probe?.report?.route,
    check: async () => {
      const { check, png, ui } = await checkAndroid(
        target,
        app,
        rules,
        { failTruncated },
        true,
      )
      if (!png)
        throw new LoupeError('internal', 'The check took no screenshot.')
      return {
        check,
        png: cropToPage(png, ui),
        route: ui.probe?.report?.route,
      }
    },
    capture: async () => {
      const shot = await captureAndroid(target, app)
      if (browserOf(app ?? windowPackage(shot.focus)) === undefined) {
        return shot.png
      }
      try {
        return cropToPage(shot.png, await readAndroidPageUi(target, app))
      } catch (error) {
        if (!(error instanceof LoupeError)) throw error
        return shot.png
      }
    },
    scroll: async () => {
      const scrolled = await scrollOnceAndroid(target, app)
      return (
        scrolled && { back: () => flingToTopAndroid(target, scrolled, app) }
      )
    },
    restore: async (look, changed) => [
      ...(keptPage ? await orWarning(keptPage.restore) : []),
      ...(changed.orientation
        ? await orWarning(() => turnTo(look.orientation))
        : []),
      ...(autoRotate ? await orWarning(() => turnOnAutoRotate(target)) : []),
      ...(changed.theme
        ? await orWarning(() =>
            restoreThemeAndroid(target, look.theme as ThemeSetting),
          )
        : []),
      // Outside Expo Go, the flag goes, and the app starts again on its
      // last link.
      ...(changed.direction && app !== EXPO_GO
        ? await warningsOf(() => flagDirection('ltr'))
        : []),
      // app.json goes back as it was, and the app opens its last link again
      // in that direction.
      ...(changed.direction && app === EXPO_GO && metro
        ? await orWarning(async () => {
            const change = await switchRtl(metro.context, metro.port, 'off')
            if (!change.changed) return
            await forceStopAndroid(target, EXPO_GO)
            if (lastUrl) {
              await openCold(lastUrl, directionOf(change), lastProbe)
            }
          })
        : []),
    ],
  }
}
