import { type RuleName } from '../../core/check'
import { type CommandContext } from '../../core/context'
import { LoupeError } from '../../core/errors'
import { type SweepDriver } from '../../core/sweep'
import { type Theme } from '../../core/theme'
import { DEFAULT_WAIT_INTERVAL, notStill } from '../../core/wait'
import { type IosTarget } from '../select'
import { checkIos } from './check'
import {
  readDeviceOrientation,
  readIosDisplay,
  rotateIos,
  setDeviceOrientation,
} from './display'
import { openUrlIos } from './open-url'
import { type RunnerClient } from './runner-client'
import { captureIos } from './screenshot'
import { flingToTopIos, scrollOnceIos } from './scroll'
import { createSimctl } from './simctl'
import { readThemeIos, restoreThemeIos, setThemeIos } from './theme'
import { waitStillIos } from './wait'

export interface IosSweepTiming {
  /** Milliseconds to wait for each screen to keep still. */
  waitTimeout: number
  /** Milliseconds to wait for the screen to turn. Default: 5000. */
  rotateTimeout?: number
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

/**
 * The sweep on an iOS simulator, through its runner. It turns the screen
 * and sets the appearance only when they differ, with the app's screen
 * open, so an app that keeps its own orientation gives
 * `orientation_locked` for that screen. The look it puts back at the end is
 * the device orientation and the appearance. The layout direction comes
 * with the Expo helpers on iOS.
 */
export function iosSweepDriver(
  context: CommandContext,
  runner: RunnerClient,
  target: IosTarget,
  app: string,
  rules: readonly RuleName[],
  { waitTimeout, rotateTimeout = 5000 }: IosSweepTiming,
): SweepDriver {
  return {
    look: async () => ({
      orientation: await readDeviceOrientation(runner),
      theme: await readThemeIos(context, target),
    }),
    open: async (url, { direction }) => {
      if (direction) {
        throw new LoupeError(
          'unsupported',
          `A sweep with direction doesn't work on an iOS simulator yet. The device is ${target.name}.`,
        )
      }
      await openUrlIos(context, runner, target, app, url)
    },
    setDirection: async () => {
      throw new LoupeError(
        'unsupported',
        `A sweep with direction doesn't work on an iOS simulator yet. The device is ${target.name}.`,
      )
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
      if ((await readThemeIos(context, target)) === theme) return []
      return (await setThemeIos(context, runner, target, app, theme)).warnings
    },
    waitStill: async () => {
      const still = await waitStillIos(runner, target, app, {
        timeout: waitTimeout,
        interval: DEFAULT_WAIT_INTERVAL,
      })
      if (!still.still) {
        throw new LoupeError(
          'timeout',
          `The link opened, but ${notStill(still)}`,
        )
      }
    },
    check: async () => {
      const { check, png } = await checkIos(
        runner,
        target,
        app,
        rules,
        {},
        true,
      )
      if (!png) {
        throw new LoupeError('internal', 'The check took no screenshot.')
      }
      return { check, png }
    },
    capture: async () => (await captureIos(runner, target, app)).png,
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
    ],
  }
}
