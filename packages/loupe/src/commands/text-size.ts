import { z } from 'zod'
import { defineCommand } from '../core/command'
import { deviceField } from '../core/device'
import { MAX_TEXT_SCALE, MIN_TEXT_SCALE } from '../core/text-size'
import {
  readTextSizeAndroid,
  setTextSizeAndroid,
} from '../drivers/android/text-size'
import { readTextSizeIos, setTextSizeIos } from '../drivers/ios/text-size'
import { selectDevice } from '../drivers/select'

const sizeSchema = z.object({
  scale: z
    .number()
    .describe(
      'The size of the text against the default size of the system: 1 is the default, 2 is two times as large.',
    ),
  setting: z
    .string()
    .describe(
      'What the system calls the size: on iOS its name, for example accessibility-large; on Android its font scale.',
    ),
})

export const textSizeCommand = defineCommand({
  name: 'text-size',
  summary:
    'Set the text size of the system as a scale, where 1 is the default. With no scale, read it',
  details: [
    'A large text size shows the texts that a fixed height cuts and the figures that break into two lines: run `check` after it, and read the warnings of `truncated`.',
    "On an iOS simulator, loupe takes the size of iOS whose scale is the nearest: 2 gives `accessibility-large` (1.94). The result gives the scale that the device has. On Android, loupe writes the font scale as it is; Android's own settings go from 0.85 to 2.",
    'The setting stays after the command. The result gives the size before, in `before`: set it again at the end. On an iOS simulator, an app shows the new size at once.',
    'On Android, the system starts the screen of the app again for a new font scale, and an app can then show an empty screen: Expo Go does. Start the app again after each change, with `reload` or `expo-reload`. A `sweep` with `textSize` and `app` does that itself.',
  ].join('\n\n'),
  input: z.object({
    scale: z
      .number()
      .min(MIN_TEXT_SCALE)
      .max(MAX_TEXT_SCALE)
      .optional()
      .describe(
        'The text size to set: 1 is the default of the system, 2 is two times as large. Left out: loupe only reads the size.',
      ),
    device: deviceField,
  }),
  positionals: ['scale'],
  output: sizeSchema.extend({
    before: sizeSchema
      .optional()
      .describe(
        'With a scale: the text size before the command, to put back at the end.',
      ),
  }),
  run: async ({ scale, device }, context) => {
    const selected = await selectDevice(context, device)
    if (selected.platform === 'android') {
      const { target } = selected
      const before = await readTextSizeAndroid(target)
      if (scale === undefined) return before
      return { ...(await setTextSizeAndroid(target, scale)), before }
    }
    const { target } = selected
    const before = await readTextSizeIos(context, target)
    if (scale === undefined) return before
    return { ...(await setTextSizeIos(context, target, scale)), before }
  },
  format: ({ scale, setting, before }) =>
    before
      ? `Set the text size to ${setting} (scale ${scale}); it was ${before.setting} (scale ${before.scale})`
      : `The text size is ${setting} (scale ${scale})`,
})
