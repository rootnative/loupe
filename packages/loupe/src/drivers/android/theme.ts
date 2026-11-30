import { LoupeError } from '../../core/errors'
import {
  type Theme,
  themeChangeOf,
  type ThemeChange,
  type ThemeSetting,
  type ThemeTiming,
  waitForProbeScheme,
} from '../../core/theme'
import { DEFAULT_WAIT_INTERVAL } from '../../core/wait'
import { type AndroidTarget } from './devices'
import { readInFront } from './foreground'
import { parseNightMode } from './parse'
import { readAndroidUi } from './ui'

const NIGHT: Record<Theme, string> = { light: 'no', dark: 'yes' }

function settingOf(target: AndroidTarget, text: string): ThemeSetting {
  const mode = parseNightMode(text)
  switch (mode) {
    case 'no':
      return 'light'
    case 'yes':
      return 'dark'
    case 'auto':
    case 'custom':
      return mode
    default:
      throw new LoupeError(
        'tool_failed',
        `loupe can't read the night mode of ${target.serial} from "cmd uimode night".`,
      )
  }
}

function night(target: AndroidTarget, value?: string): Promise<string> {
  const args = ['shell', 'cmd', 'uimode', 'night']
  return target.adb.text(value ? [...args, value] : args)
}

/** The system theme setting, from `cmd uimode night`. */
export async function readThemeAndroid(
  target: AndroidTarget,
): Promise<ThemeSetting> {
  return settingOf(target, await night(target))
}

/**
 * Sets the system theme with `cmd uimode night`, and reads the setting back
 * from its output. Then, when the screen has the probe, waits until the
 * probe shows the theme: the app has drawn it then. An app that keeps one
 * theme (for example `userInterfaceStyle` in Expo) never shows the other:
 * that gives `timeout`, with the setting put back (`themeChangeOf`). The
 * setting stays after loupe exits. A real device needs `app`.
 */
export async function setThemeAndroid(
  target: AndroidTarget,
  theme: Theme,
  app: string | undefined,
  { timeout = 5000, interval = DEFAULT_WAIT_INTERVAL }: ThemeTiming = {},
): Promise<ThemeChange> {
  await readInFront(target, app)
  const was = await readThemeAndroid(target)
  const start = Date.now()
  if (was !== theme) {
    const now = settingOf(target, await night(target, NIGHT[theme]))
    if (now !== theme) {
      throw new LoupeError(
        'tool_failed',
        `Android kept the theme ${now} on ${target.serial}, not ${theme}.`,
      )
    }
  }

  const scheme = await waitForProbeScheme(
    async () => (await readAndroidUi(target, app)).probe?.report?.colorScheme,
    theme,
    { timeout, interval },
  )
  return themeChangeOf(
    theme,
    was,
    scheme,
    { ms: Date.now() - start, timeout },
    () => restoreThemeAndroid(target, was),
  )
}

/**
 * Puts a theme setting back with no wait and no check of the app in front:
 * for a command that changed the theme and ends. Android can't take
 * `custom` back from one command, so that setting gives `unsupported`.
 */
export async function restoreThemeAndroid(
  target: AndroidTarget,
  setting: ThemeSetting,
): Promise<void> {
  if ((await readThemeAndroid(target)) === setting) return
  if (setting === 'custom') {
    throw new LoupeError(
      'unsupported',
      `The theme of ${target.serial} was on a schedule (custom), and loupe can't put a schedule back. Set it again in the display settings.`,
    )
  }
  const value = setting === 'auto' ? 'auto' : NIGHT[setting]
  const now = settingOf(target, await night(target, value))
  if (now !== setting) {
    throw new LoupeError(
      'tool_failed',
      `Android kept the theme ${now} on ${target.serial}, not ${setting}.`,
    )
  }
}
