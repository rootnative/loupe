import { z } from 'zod'
import { defineCommand } from '../core/command'
import { appField, deviceField } from '../core/device'
import { waitedField, waitFields, waitInputOf, withWaited } from '../core/wait'
import { openUrlAndroid } from '../drivers/android/open-url'
import { waitAfterAction } from '../drivers/android/wait'
import { requireIosApp } from '../drivers/ios/display'
import { openUrlIos } from '../drivers/ios/open-url'
import { withRunner } from '../drivers/ios/runner'
import { waitAfterActionIos } from '../drivers/ios/wait'
import { selectDevice } from '../drivers/select'

export const openUrlCommand = defineCommand({
  name: 'open-url',
  summary: 'Open a link (a deep link or a web page), and wait until it opens',
  details:
    'On Android, a web link to `localhost` with a port first gives that port to the device (`adb reverse`), and Chrome opens loupe\'s web links in one tab. On an iOS simulator, loupe waits until the app of `--app` is in front, and answers the "Open in …?" of iOS for that app.',
  input: z.object({
    url: z
      .string()
      .regex(
        /^[A-Za-z][A-Za-z0-9+.-]*:\S+$/,
        'A URL starts with a scheme, for example https: or exp:, and has no spaces.',
      )
      .describe(
        'The link to open: a deep link, such as myapp://settings, or a web page.',
      ),
    app: appField.describe(
      'The package of the app under test. Then only that app opens the link. A real device needs it. On an iOS simulator, its bundle id, and loupe needs it: loupe waits until that app is in front, and answers the "Open in …?" of iOS for that app only.',
    ),
    ...waitFields,
    device: deviceField,
  }),
  positionals: ['url'],
  output: z.object({
    url: z.string().describe('The link that loupe opened.'),
    activity: z
      .string()
      .optional()
      .describe('The activity that opened the link: package/activity.'),
    launchState: z.string().optional().describe('cold, warm or hot.'),
    totalTime: z
      .number()
      .optional()
      .describe('Milliseconds, as Android measured the start.'),
    reversed: z
      .number()
      .optional()
      .describe(
        'On Android, for a web link to localhost with a port: the port that loupe gave to the device with adb reverse.',
      ),
    warnings: z
      .array(z.string())
      .optional()
      .describe(
        "For example, Chrome's first-run screens in front of the page, or on Android a start that ran past Android's wait. Left out when there is none.",
      ),
    alert: z
      .string()
      .optional()
      .describe(
        'On iOS, the question that iOS asked before the link opened the app, and that loupe answered with Open.',
      ),
    waited: waitedField,
  }),
  run: async ({ url, app, device, ...input }, context) => {
    const wait = waitInputOf(input)
    const selected = await selectDevice(context, device)
    if (selected.platform === 'android') {
      const { target } = selected
      const opened = await openUrlAndroid(target, url, app)
      const waited = await waitAfterAction(target, app, wait, 'open-url')
      return { ...opened, waited }
    }
    const { target } = selected
    const inFront = requireIosApp(target, app)
    return withRunner(context, target, async (runner) => {
      const opened = await openUrlIos(context, runner, target, inFront, url)
      const waited = await waitAfterActionIos(
        runner,
        target,
        inFront,
        wait,
        'open-url',
      )
      return { ...opened, waited }
    })
  },
  format: ({ url, activity, launchState, totalTime, warnings, waited }) =>
    [
      withWaited(
        [
          `Opened ${url}`,
          ...(activity ? [`in ${activity}`] : []),
          ...(launchState && totalTime !== undefined
            ? [`(${launchState}, ${totalTime} ms)`]
            : []),
        ].join(' '),
        waited,
      ),
      ...(warnings ?? []).map((warning) => `Warning: ${warning}`),
    ].join('\n'),
})
