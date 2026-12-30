import { z } from 'zod'
import { defineCommand } from '../core/command'
import { appField, deviceField } from '../core/device'
import { describeDisplay } from '../core/display'
import { describeInsets, insetsReadingSchema } from '../core/insets'
import { round2 } from '../core/units'
import { readAndroidInsets } from '../drivers/android/insets'
import { insetsIos } from '../drivers/ios/insets'
import { selectDevice } from '../drivers/select'

export const insetsCommand = defineCommand({
  name: 'insets',
  summary:
    'Read the safe-area insets and the cutout of the current orientation, and the frame of the on-screen keyboard when it shows',
  details:
    'On an iOS simulator, it reads the safe area from the probe only. With Chrome or Safari in front, the safe area is the web page\'s (`source: "page"`).',
  readOnly: true,
  input: z.object({
    app: appField.describe(
      "The package of the app under test, for example host.exp.exponent for Expo Go, or its bundle id on iOS. loupe then reads the app's probe only while that app is in front. On a real device, loupe reads the probe only with this option. An iOS simulator needs it.",
    ),
    device: deviceField,
  }),
  output: insetsReadingSchema,
  run: async ({ app, device }, context) => {
    const selected = await selectDevice(context, device)
    return selected.platform === 'android'
      ? readAndroidInsets(selected.target, app)
      : insetsIos(context, selected.target, app)
  },
  format: (reading) =>
    [
      describeDisplay(reading),
      `Safe area, from ${reading.source === 'probe' ? "the app's probe" : 'dumpsys'}: ${describeInsets(reading.safeArea, reading.unit)}`,
      ...(reading.systemBars
        ? [`System bars: ${describeInsets(reading.systemBars, reading.unit)}`]
        : []),
      ...(reading.cutout
        ? [`Cutout: ${describeInsets(reading.cutout, reading.unit)}`]
        : []),
      ...(reading.keyboard
        ? [
            `Keyboard: from y ${round2(reading.keyboard.y)} ${reading.unit}, ${round2(reading.keyboard.height)} ${reading.unit} high`,
          ]
        : []),
      ...reading.warnings.map((warning) => `Warning: ${warning}`),
    ].join('\n'),
})
