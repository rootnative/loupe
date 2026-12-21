import { z } from 'zod'
import { defineCommand } from '../core/command'
import { appField, deviceField } from '../core/device'
import {
  describeRtl,
  restartInDirection,
  RTL_MODES,
  type RtlResult,
  rtlResultSchema,
} from '../core/direction'
import { LoupeError } from '../core/errors'
import { reloadAndroid } from '../drivers/android/reload'
import {
  readRtlPrefs,
  RTL_PREFS,
  setForceRtlAndroid,
} from '../drivers/android/rtl'
import { reloadIos } from '../drivers/ios/reload'
import { setForceRtlIos } from '../drivers/ios/rtl'
import { waitLeft, withRunner } from '../drivers/ios/runner'
import { selectDevice } from '../drivers/select'
import { EXPO_GO, EXPO_GO_IOS } from '../expo/expo-go'
import { DEFAULT_PORT, portField } from '../expo/metro'
import { DEFAULT_SHOW_TIMEOUT, showTimeoutField } from './expo-open'
import { expoRtl } from './expo-rtl'

export const rtlCommand = defineCommand({
  name: 'rtl',
  summary:
    'Turn RTL on or off for the app, then start it again in that direction',
  details:
    "It starts the app on the route of `reload`. loupe keeps the flag in the app's data on Android, and in the app's defaults on an iOS simulator. When the probe shows the other direction after the start, loupe writes the flag and starts the app once more. An app whose own config sets the direction gives `unsupported`.",
  input: z.object({
    rtl: z
      .enum(RTL_MODES)
      .describe(
        "on: React Native's forceRTL flag of the app, which loupe sets while the app is stopped. off: no flag, so the app has React Native's default again. For Expo Go, loupe does what expo-rtl does, in app.json.",
      ),
    app: appField
      .unwrap()
      .describe(
        'The package of the app, or its bundle id on iOS. On Android it must be a debug build. For Expo Go (host.exp.exponent, or host.exp.Exponent on iOS), loupe does what expo-rtl does.',
      ),
    route: z
      .string()
      .optional()
      .describe(
        'The route to open after the start, as for reload. By default the route that the probe shows before the stop.',
      ),
    link: z
      .string()
      .regex(
        /^[A-Za-z][A-Za-z0-9+.-]*:\S+$/,
        'A URL starts with a scheme, for example myapp:, and has no spaces.',
      )
      .optional()
      .describe(
        'The link to open after the stop, in place of route, as for reload.',
      ),
    port: portField,
    timeout: showTimeoutField,
    device: deviceField,
  }),
  positionals: ['rtl', 'route'],
  output: rtlResultSchema,
  run: async (
    {
      rtl,
      app,
      route,
      link,
      port = DEFAULT_PORT,
      timeout = DEFAULT_SHOW_TIMEOUT,
      device,
    },
    context,
  ): Promise<RtlResult> => {
    if (route !== undefined && link !== undefined) {
      throw new LoupeError(
        'invalid_input',
        'Give route or link, not both: a link opens its own route.',
      )
    }
    const on = rtl === 'on'
    if (app === EXPO_GO || app === EXPO_GO_IOS) {
      if (link !== undefined) {
        throw new LoupeError(
          'invalid_input',
          'In Expo Go, give route, not link: loupe makes the exp:// link of the app that Metro serves.',
        )
      }
      const shown = await expoRtl(context, {
        rtl,
        route,
        port,
        timeout,
        device,
      })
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
        rtl,
        changed: shown.changed,
        setting: shown.file,
        starts: 1,
      }
    }

    const selected = await selectDevice(context, device)
    if (selected.platform === 'android') {
      const { target } = selected
      // A release build fails here, before loupe stops the app.
      await readRtlPrefs(target, app)
      const done = await restartInDirection(
        app,
        rtl,
        (beforeStart) =>
          reloadAndroid(target, {
            app,
            route,
            link,
            port,
            timeout,
            beforeStart,
          }),
        () => setForceRtlAndroid(target, app, on),
      )
      return {
        ...done.shown,
        rtl,
        changed: done.changed,
        setting: `React Native's forceRTL flag in ${RTL_PREFS} of ${app}`,
        starts: done.starts,
      }
    }
    const { target } = selected
    return withRunner(
      context,
      target,
      async (runner, startMs) => {
        const done = await restartInDirection(
          app,
          rtl,
          (beforeStart) =>
            reloadIos(context, runner, target, {
              app,
              route,
              link,
              timeout: waitLeft(timeout, startMs),
              beforeStart,
            }),
          () => setForceRtlIos(context, target, app, on),
        )
        return {
          ...done.shown,
          rtl,
          changed: done.changed,
          setting: `React Native's forceRTL flag in the defaults of ${app}`,
          starts: done.starts,
        }
      },
      { limit: timeout },
    )
  },
  format: describeRtl,
})
