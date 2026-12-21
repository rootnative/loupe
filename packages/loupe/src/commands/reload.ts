import { z } from 'zod'
import { defineCommand } from '../core/command'
import { appField, deviceField } from '../core/device'
import { LoupeError } from '../core/errors'
import { describeReloaded, reloadedSchema } from '../core/reload'
import { reloadAndroid } from '../drivers/android/reload'
import { reloadIos } from '../drivers/ios/reload'
import { waitLeft, withRunner } from '../drivers/ios/runner'
import { selectDevice } from '../drivers/select'
import { EXPO_GO, EXPO_GO_IOS } from '../expo/expo-go'
import { DEFAULT_PORT, portField } from '../expo/metro'
import { DEFAULT_SHOW_TIMEOUT, showApp, showTimeoutField } from './expo-open'

export const reloadCommand = defineCommand({
  name: 'reload',
  summary:
    'Stop the app and start it again, so its JavaScript starts again, and wait until it shows',
  details:
    'With no route or no scheme, loupe starts the app from its launcher. Then it waits until the app shows and its screen stays the same for 1 s.',
  input: z.object({
    app: appField
      .unwrap()
      .describe(
        'The package of the app, or its bundle id on iOS. For Expo Go (host.exp.exponent, or host.exp.Exponent on iOS), loupe does what expo-reload does.',
      ),
    route: z
      .string()
      .optional()
      .describe(
        "The route to open after the start, for example /settings. By default the route that the probe shows before the stop. loupe opens it with a link of the app's own scheme, which it reads from the device.",
      ),
    link: z
      .string()
      .regex(
        /^[A-Za-z][A-Za-z0-9+.-]*:\S+$/,
        'A URL starts with a scheme, for example myapp:, and has no spaces.',
      )
      .optional()
      .describe(
        "The link to open after the stop, in place of route: for an app whose links don't name its routes by their path, or that has more than one scheme.",
      ),
    port: portField.describe(
      `The port of Metro on this machine. On Android, loupe gives it to the device with adb reverse first: a debug build loads its JavaScript there. ${DEFAULT_PORT} by default.`,
    ),
    timeout: showTimeoutField,
    device: deviceField,
  }),
  positionals: ['route'],
  output: reloadedSchema,
  run: async (
    {
      app,
      route,
      link,
      port = DEFAULT_PORT,
      timeout = DEFAULT_SHOW_TIMEOUT,
      device,
    },
    context,
  ) => {
    if (route !== undefined && link !== undefined) {
      throw new LoupeError(
        'invalid_input',
        'Give route or link, not both: a link opens its own route.',
      )
    }
    if (app === EXPO_GO || app === EXPO_GO_IOS) {
      if (link !== undefined) {
        throw new LoupeError(
          'invalid_input',
          'In Expo Go, give route, not link: loupe makes the exp:// link of the app that Metro serves.',
        )
      }
      const shown = await showApp(
        context,
        { route, port, timeout, device },
        { reload: true },
      )
      return {
        app,
        link: shown.link,
        launchState: shown.launchState,
        ms: shown.ms,
        route: shown.route,
        direction: shown.direction,
        probe: shown.probe,
        expoGo: shown.expoGo,
        warnings: shown.warnings,
      }
    }
    const selected = await selectDevice(context, device)
    if (selected.platform === 'android') {
      return reloadAndroid(selected.target, { app, route, link, port, timeout })
    }
    const { target } = selected
    return withRunner(
      context,
      target,
      (runner, startMs) =>
        reloadIos(context, runner, target, {
          app,
          route,
          link,
          timeout: waitLeft(timeout, startMs),
        }),
      { limit: timeout },
    )
  },
  format: describeReloaded,
})
