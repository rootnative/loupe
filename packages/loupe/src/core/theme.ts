import { setTimeout as sleep } from 'node:timers/promises'
import { LoupeError } from './errors'

export const THEMES = ['light', 'dark'] as const

export type Theme = (typeof THEMES)[number]

/**
 * The system setting: a theme, or on Android `auto` (it picks one by the
 * time of day) or `custom` (by a schedule).
 */
export const THEME_SETTINGS = [...THEMES, 'auto', 'custom'] as const

export type ThemeSetting = (typeof THEME_SETTINGS)[number]

export interface ThemeChange {
  theme: Theme
  was: ThemeSetting
  /**
   * What showed the theme: the probe's colour scheme on the screen, or the
   * setting alone (no probe on the screen).
   */
  source: 'probe' | 'setting'
  /** Milliseconds from the write until the source showed the theme. */
  ms: number
  warnings: string[]
}

export interface ThemeTiming {
  /** Milliseconds to wait for the probe to show the theme. Default: 5000. */
  timeout?: number
  /** Milliseconds between two reads. Default: 250. */
  interval?: number
}

// The app can be busy while it draws the new theme, and a dialog of another
// app can cover it for a moment.
const PASSING_CODES = new Set(['not_idle', 'app_not_in_front'])

/**
 * The colour scheme of the probe on the screen, read with `read` until it
 * is `theme` or the time is up. Undefined when the screen has no probe, or
 * the probe reports no scheme.
 */
export async function waitForProbeScheme(
  read: () => Promise<Theme | undefined>,
  theme: Theme,
  { timeout, interval }: Required<ThemeTiming>,
): Promise<Theme | undefined> {
  const start = Date.now()
  for (;;) {
    let scheme: Theme | undefined
    let failure: LoupeError | undefined
    try {
      scheme = await read()
      if (scheme === undefined || scheme === theme) return scheme
    } catch (error) {
      if (!(error instanceof LoupeError && PASSING_CODES.has(error.code))) {
        throw error
      }
      failure = error
    }
    if (Date.now() - start >= timeout) {
      if (!failure) return scheme
      throw new LoupeError(
        failure.code,
        `The theme is ${theme} now, but loupe can't see the app show it. ${failure.message}`,
      )
    }
    await sleep(interval)
  }
}

/** Puts the setting back, and says what became of it. */
async function settingBack(
  theme: Theme,
  was: ThemeSetting,
  restore: () => Promise<void>,
): Promise<string> {
  if (was === theme) return `The setting was ${theme} already.`
  try {
    await restore()
    return `loupe put the setting back to ${was}.`
  } catch (error) {
    if (!(error instanceof LoupeError)) throw error
    return `loupe couldn't put the setting back to ${was}: ${error.message}`
  }
}

/**
 * The change, from the scheme that the probe showed. A probe that keeps
 * the other scheme gives `timeout`: an app can keep one theme (for example
 * `userInterfaceStyle` in Expo) or its own theme state, and a check of it
 * in the other theme would check the wrong screen. Then `restore` puts the
 * setting back first.
 */
export async function themeChangeOf(
  theme: Theme,
  was: ThemeSetting,
  scheme: Theme | undefined,
  { ms, timeout }: { ms: number; timeout: number },
  restore: () => Promise<void>,
): Promise<ThemeChange> {
  if (scheme === undefined || scheme === theme) {
    return {
      theme,
      was,
      source: scheme ? 'probe' : 'setting',
      ms,
      warnings: [],
    }
  }
  throw new LoupeError(
    'timeout',
    `The app doesn't show the ${theme} theme: its probe still shows ${scheme} ${timeout} ms after the setting changed. The app can keep one theme (for example userInterfaceStyle in Expo) or its own theme state, or it is slow. ${await settingBack(theme, was, restore)}`,
  )
}

export interface ThemeRead {
  theme: ThemeSetting
  /** The theme that the app's probe shows. Left out with no probe. */
  appTheme?: Theme
  source: 'probe' | 'setting'
  warnings: string[]
}

/**
 * The setting, and the theme of the app from its probe, with `readScheme`
 * when one is given. A screen that loupe can't read now gives the setting
 * alone, with a warning: the read changes nothing.
 */
export async function themeReadOf(
  setting: ThemeSetting,
  readScheme?: () => Promise<Theme | undefined>,
): Promise<ThemeRead> {
  if (!readScheme) return { theme: setting, source: 'setting', warnings: [] }
  let scheme: Theme | undefined
  try {
    scheme = await readScheme()
  } catch (error) {
    if (!(error instanceof LoupeError && PASSING_CODES.has(error.code))) {
      throw error
    }
    return {
      theme: setting,
      source: 'setting',
      warnings: [`loupe can't read the app's probe now: ${error.message}`],
    }
  }
  if (scheme === undefined) {
    return { theme: setting, source: 'setting', warnings: [] }
  }
  const differs =
    (setting === 'light' || setting === 'dark') && setting !== scheme
  return {
    theme: setting,
    appTheme: scheme,
    source: 'probe',
    warnings: differs
      ? [
          `The setting is ${setting}, but the app's probe shows ${scheme}: the app keeps one theme, or its own theme state.`,
        ]
      : [],
  }
}
