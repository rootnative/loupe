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
   * setting alone (no probe, or a probe that kept the other scheme).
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

/**
 * The change, from the scheme that the probe showed. A probe that keeps
 * the other scheme gives a warning, not an error: an app can keep one
 * theme (for example `userInterfaceStyle` in Expo).
 */
export function themeChangeOf(
  theme: Theme,
  was: ThemeSetting,
  scheme: Theme | undefined,
  ms: number,
  timeout: number,
): ThemeChange {
  if (scheme === undefined || scheme === theme) {
    return {
      theme,
      was,
      source: scheme ? 'probe' : 'setting',
      ms,
      warnings: [],
    }
  }
  return {
    theme,
    was,
    source: 'setting',
    ms,
    warnings: [
      `The setting is ${theme}, but the probe still shows ${scheme} after ${timeout} ms. The app can keep one theme (for example userInterfaceStyle in Expo), or it is slow.`,
    ],
  }
}
