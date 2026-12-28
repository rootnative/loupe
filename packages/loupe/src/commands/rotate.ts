import { z } from 'zod'
import { defineCommand } from '../core/command'
import { appField, deviceField } from '../core/device'
import {
  describeDisplay,
  displaySchema,
  orientationDescription,
} from '../core/display'
import { rotateAndroid } from '../drivers/android/display'
import { readInFront } from '../drivers/android/foreground'
import { requireIosApp, rotateIos } from '../drivers/ios/display'
import { waitForLayoutIos } from '../drivers/ios/layout'
import { withRunner } from '../drivers/ios/runner'
import { selectDevice } from '../drivers/select'

export const rotateCommand = defineCommand({
  name: 'rotate',
  summary: 'Turn the screen, and wait until it has turned',
  details:
    'On Android, loupe locks the rotation, so auto-rotate goes off and stays off after the command. When it was on before, turn it on again in the quick settings of the device, or with `adb shell settings put system accelerometer_rotation 1`. `sweep` turns it on again itself.',
  input: z.object({
    to: z
      .enum(['portrait', 'landscape-left', 'landscape-right'])
      .describe(orientationDescription),
    app: appField,
    device: deviceField,
    timeout: z
      .number()
      .int()
      .min(0)
      .default(5000)
      .describe('Milliseconds to wait for the screen to turn.'),
  }),
  positionals: ['to'],
  output: displaySchema.extend({
    warnings: z
      .array(z.string())
      .optional()
      .describe(
        'What can make a read right after the turn wrong, for example an app whose probe still gives the window of the old orientation. Left out when there is none.',
      ),
  }),
  run: async ({ to, app, device, timeout }, context) => {
    const selected = await selectDevice(context, device)
    if (selected.platform === 'android') {
      if (app) await readInFront(selected.target, app)
      return rotateAndroid(selected.target, to, { timeout })
    }
    const { target } = selected
    const inFront = requireIosApp(target, app)
    return withRunner(context, target, async (runner) => {
      const display = await rotateIos(runner, target, inFront, to, { timeout })
      const warnings = await waitForLayoutIos(runner, target, inFront, display)
      return warnings.length > 0 ? { ...display, warnings } : display
    })
  },
  format: (data) =>
    [describeDisplay(data), ...(data.warnings ?? [])].join('\n'),
})
