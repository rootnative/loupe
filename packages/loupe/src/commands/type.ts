import { z } from 'zod'
import { defineCommand } from '../core/command'
import { appField, deviceField } from '../core/device'
import { waitedField, waitFields, waitInputOf, withWaited } from '../core/wait'
import { typeAndroid } from '../drivers/android/keys'
import { waitAfterAction } from '../drivers/android/wait'
import { requireIosApp } from '../drivers/ios/display'
import { typeIos } from '../drivers/ios/keys'
import { withRunner } from '../drivers/ios/runner'
import { waitAfterActionIos } from '../drivers/ios/wait'
import { selectDevice } from '../drivers/select'

export const typeCommand = defineCommand({
  name: 'type',
  summary: 'Type text into the field that has the focus',
  details:
    'On an iOS simulator, loupe reads the field after it types. It gives `timeout` when no text reached the field, and a warning when only a part of it did. The passcode sheet of iOS over the app takes the text.',
  input: z.object({
    text: z
      .string()
      .min(1)
      .describe(
        'The text to type. On Android, printable ASCII only; on iOS, any text. Press Enter with the key command.',
      ),
    ...waitFields,
    app: appField,
    device: deviceField,
  }),
  positionals: ['text'],
  // The output has no text: it can be a password.
  output: z.object({
    characters: z.number().int().describe('The characters that loupe typed.'),
    warnings: z
      .array(z.string())
      .optional()
      .describe(
        'What can make the text of the field wrong, such as keys that the keyboard dropped. Left out when there is none.',
      ),
    waited: waitedField,
  }),
  run: async ({ text, app, device, ...input }, context) => {
    const wait = waitInputOf(input)
    const selected = await selectDevice(context, device)
    if (selected.platform === 'android') {
      const { target } = selected
      const typed = await typeAndroid(target, text, app)
      const waited = await waitAfterAction(target, app, wait, 'type')
      return { ...typed, waited }
    }
    const { target } = selected
    const inFront = requireIosApp(target, app)
    return withRunner(context, target, async (runner) => {
      const typed = await typeIos(runner, target, inFront, text)
      const waited = await waitAfterActionIos(
        runner,
        target,
        inFront,
        wait,
        'type',
      )
      return { ...typed, waited }
    })
  },
  format: ({ characters, warnings, waited }) =>
    withWaited(
      [
        `Typed ${characters} ${characters === 1 ? 'character' : 'characters'}`,
        ...(warnings ?? []).map((warning) => `Warning: ${warning}`),
      ].join('\n'),
      waited,
    ),
})
