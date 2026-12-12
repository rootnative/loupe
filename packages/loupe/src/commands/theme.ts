import { z } from 'zod'
import { defineCommand } from '../core/command'
import { appField, deviceField } from '../core/device'
import { waitedField, waitFields, waitInputOf, withWaited } from '../core/wait'
import {
  THEME_SETTINGS,
  themeReadOf,
  THEMES,
  type ThemeSetting,
} from '../core/theme'
import { readThemeAndroid, setThemeAndroid } from '../drivers/android/theme'
import { readAndroidUi } from '../drivers/android/ui'
import { waitAfterAction } from '../drivers/android/wait'
import { requireIosApp } from '../drivers/ios/display'
import { withRunner } from '../drivers/ios/runner'
import { readThemeIos, setThemeIos } from '../drivers/ios/theme'
import { readIosUi } from '../drivers/ios/ui'
import { waitAfterActionIos } from '../drivers/ios/wait'
import { selectDevice } from '../drivers/select'

const settingSchema = z
  .enum(THEME_SETTINGS)
  .describe(
    'light or dark; on Android also auto: Android picks one by the time of day; custom: by a schedule.',
  )

function describeSetting(setting: ThemeSetting): string {
  switch (setting) {
    case 'auto':
      return 'auto: Android picks light or dark by the time of day'
    case 'custom':
      return 'custom: Android picks light or dark by a schedule'
    default:
      return setting
  }
}

export const themeCommand = defineCommand({
  name: 'theme',
  summary:
    "Set the system theme to light or dark, and wait until the app shows it. With no theme, read it, and the app's theme from its probe",
  details:
    "When the app's probe keeps the other scheme, it gives `timeout` and puts the setting back. The app's theme is `appTheme` in the result. On an iOS simulator, a read of the setting needs nothing, but a read of the app's theme and a change need `--app`.",
  input: z.object({
    theme: z
      .enum(THEMES)
      .optional()
      .describe(
        "light or dark. Left out: loupe only reads the setting, and the app's theme from its probe.",
      ),
    timeout: z
      .number()
      .int()
      .min(0)
      .default(5000)
      .describe(
        "Milliseconds to wait until the app's probe shows the theme. A screen with no probe has no wait.",
      ),
    ...waitFields,
    app: appField,
    device: deviceField,
  }),
  positionals: ['theme'],
  output: z.object({
    theme: settingSchema.describe('The system theme setting now.'),
    was: settingSchema
      .optional()
      .describe('The setting before. Left out when loupe only read it.'),
    appTheme: z
      .enum(THEMES)
      .optional()
      .describe(
        "From a read: the theme that the app's probe shows. Left out with no probe on the screen, and on an iOS simulator with no app.",
      ),
    source: z
      .enum(['probe', 'setting'])
      .optional()
      .describe(
        "What showed the theme: probe, the app's probe on the screen; setting, the system setting alone (no probe on the screen). A probe that keeps the other scheme gives timeout, and loupe puts the setting back.",
      ),
    ms: z
      .number()
      .optional()
      .describe('Milliseconds from the write until the source showed it.'),
    warnings: z
      .array(z.string())
      .describe(
        "For example a setting that the app's probe doesn't show: the app keeps one theme, or its own theme state. Empty when there is none.",
      ),
    waited: waitedField,
  }),
  run: async ({ theme, timeout, app, device, ...input }, context) => {
    const wait = waitInputOf(input)
    const selected = await selectDevice(context, device)
    if (selected.platform === 'android') {
      const { target } = selected
      if (!theme) {
        const setting = await readThemeAndroid(target)
        // A real device needs app for a read of its screen.
        const readable = app !== undefined || target.kind !== 'device'
        return themeReadOf(
          setting,
          readable
            ? async () =>
                (await readAndroidUi(target, app)).probe?.report?.colorScheme
            : undefined,
        )
      }
      const change = await setThemeAndroid(target, theme, app, { timeout })
      const waited = await waitAfterAction(target, app, wait, 'theme')
      return { ...change, waited }
    }

    const { target } = selected
    if (!theme) {
      const setting = await readThemeIos(context, target)
      // With no app, no runner: the read stays fast.
      if (!app) return themeReadOf(setting)
      return withRunner(context, target, (runner) =>
        themeReadOf(
          setting,
          async () =>
            (await readIosUi(runner, target, app)).probe?.report?.colorScheme,
        ),
      )
    }
    const inFront = requireIosApp(target, app)
    return withRunner(context, target, async (runner) => {
      const change = await setThemeIos(
        context,
        runner,
        target,
        inFront,
        theme,
        {
          timeout,
        },
      )
      const waited = await waitAfterActionIos(
        runner,
        target,
        inFront,
        wait,
        'theme',
      )
      return { ...change, waited }
    })
  },
  format: ({ theme, was, appTheme, source, ms, warnings, waited }) => {
    let summary =
      appTheme === undefined
        ? `The theme is ${describeSetting(theme)}.`
        : appTheme === theme
          ? `The theme is ${theme}, and the app's probe shows it.`
          : `The theme is ${describeSetting(theme)}. The app's probe shows ${appTheme}.`
    if (was !== undefined) {
      const set =
        was === theme
          ? `The theme is ${theme} already`
          : `Set the theme to ${theme} (it was ${was})`
      summary =
        source === 'probe'
          ? `${set}. The app's probe shows it after ${ms} ms.`
          : `${set}. Only the setting shows it: the screen has no probe.`
    }
    return [
      withWaited(summary, waited),
      ...warnings.map((warning) => `Warning: ${warning}`),
    ].join('\n')
  },
})
