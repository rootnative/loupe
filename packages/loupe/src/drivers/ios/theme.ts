import { type CommandContext } from '../../core/context'
import { LoupeError } from '../../core/errors'
import {
  type Theme,
  themeChangeOf,
  type ThemeChange,
  type ThemeTiming,
  waitForProbeScheme,
} from '../../core/theme'
import { DEFAULT_WAIT_INTERVAL } from '../../core/wait'
import { type IosTarget } from '../select'
import { readIosDisplay } from './display'
import { type RunnerClient } from './runner-client'
import { createSimctl } from './simctl'
import { readIosUi } from './ui'

/** The appearance of the simulator: `light` or `dark`. */
async function appearance(
  context: CommandContext,
  target: IosTarget,
  value?: Theme,
): Promise<Theme> {
  const simctl = createSimctl(context)
  const args = ['ui', target.udid, 'appearance']
  if (value) await simctl.text([...args, value])
  const now = (await simctl.text(args)).trim()
  if (now === 'light' || now === 'dark') return now
  throw new LoupeError(
    'tool_failed',
    `loupe can't read the appearance of ${target.name}: simctl gave "${now.slice(0, 80)}".`,
  )
}

/** The system theme of the simulator, from `simctl ui … appearance`. */
export function readThemeIos(
  context: CommandContext,
  target: IosTarget,
): Promise<Theme> {
  return appearance(context, target)
}

/**
 * Puts an appearance back with no wait and no check of the app in front:
 * for a command that changed it and ends.
 */
export async function restoreThemeIos(
  context: CommandContext,
  target: IosTarget,
  theme: Theme,
): Promise<void> {
  if ((await appearance(context, target)) === theme) return
  const now = await appearance(context, target, theme)
  if (now !== theme) {
    throw new LoupeError(
      'tool_failed',
      `iOS kept the appearance ${now} on ${target.name}, not ${theme}.`,
    )
  }
}

/**
 * Sets the appearance of the simulator with `simctl ui … appearance`, after
 * a check that `app` is in front, and reads it back. Then, when the screen
 * has the probe, waits until the probe shows the theme, as on Android (see
 * `waitForProbeScheme`): a probe that keeps the other scheme gives
 * `timeout`, with the setting put back. The setting stays after loupe
 * exits.
 */
export async function setThemeIos(
  context: CommandContext,
  runner: RunnerClient,
  target: IosTarget,
  app: string,
  theme: Theme,
  { timeout = 5000, interval = DEFAULT_WAIT_INTERVAL }: ThemeTiming = {},
): Promise<ThemeChange> {
  await readIosDisplay(runner, target, app)
  const was = await appearance(context, target)
  const start = Date.now()
  if (was !== theme) {
    const now = await appearance(context, target, theme)
    if (now !== theme) {
      throw new LoupeError(
        'tool_failed',
        `iOS kept the appearance ${now} on ${target.name}, not ${theme}.`,
      )
    }
  }

  const scheme = await waitForProbeScheme(
    async () =>
      (await readIosUi(runner, target, app)).probe?.report?.colorScheme,
    theme,
    { timeout, interval },
  )
  return themeChangeOf(
    theme,
    was,
    scheme,
    { ms: Date.now() - start, timeout },
    () => restoreThemeIos(context, target, was),
  )
}
