import { z } from 'zod'
import { defineCommand } from '../core/command'
import { appField, deviceField } from '../core/device'
import { KEY_NAMES } from '../core/keys'
import { waitedField, waitFields, waitInputOf, withWaited } from '../core/wait'
import { pressAndroid } from '../drivers/android/keys'
import { waitAfterAction } from '../drivers/android/wait'
import { requireIosApp } from '../drivers/ios/display'
import { pressIos, requireIosKey } from '../drivers/ios/keys'
import { withRunner } from '../drivers/ios/runner'
import { waitAfterActionIos } from '../drivers/ios/wait'
import { selectDevice } from '../drivers/select'

export const keyCommand = defineCommand({
  name: 'key',
  summary: 'Press one key, for example back, home or enter',
  details: 'On an iOS simulator, only home, enter, tab, space and delete.',
  input: z.object({
    key: z
      .enum(KEY_NAMES)
      .describe(
        'On iOS, only home, enter, tab, space and delete: an iPhone has no other keys.',
      ),
    ...waitFields,
    app: appField,
    device: deviceField,
  }),
  positionals: ['key'],
  output: z.object({
    key: z.enum(KEY_NAMES).describe('The key that loupe pressed.'),
    waited: waitedField,
  }),
  run: async ({ key, app, device, ...input }, context) => {
    const wait = waitInputOf(input)
    const selected = await selectDevice(context, device)
    if (selected.platform === 'android') {
      const { target } = selected
      const pressed = await pressAndroid(target, key, app)
      const waited = await waitAfterAction(target, app, wait, 'key')
      return { ...pressed, waited }
    }
    const { target } = selected
    requireIosKey(target, key)
    const inFront = requireIosApp(target, app)
    return withRunner(context, target, async (runner) => {
      const pressed = await pressIos(runner, target, inFront, key)
      const waited = await waitAfterActionIos(
        runner,
        target,
        inFront,
        wait,
        'key',
      )
      return { ...pressed, waited }
    })
  },
  format: ({ key, waited }) => withWaited(`Pressed ${key}`, waited),
})
