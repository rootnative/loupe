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
import { withRunner } from '../drivers/ios/runner'
import { selectDevice } from '../drivers/select'

export const rotateCommand = defineCommand({
  name: 'rotate',
  summary: 'Turn the screen, and wait until it has turned',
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
  output: displaySchema,
  run: async ({ to, app, device, timeout }, context) => {
    const selected = await selectDevice(context, device)
    if (selected.platform === 'android') {
      if (app) await readInFront(selected.target, app)
      return rotateAndroid(selected.target, to, { timeout })
    }
    const { target } = selected
    const inFront = requireIosApp(target, app)
    return withRunner(context, target, (runner) =>
      rotateIos(runner, target, inFront, to, { timeout }),
    )
  },
  format: describeDisplay,
})
