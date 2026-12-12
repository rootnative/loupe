import { z } from 'zod'
import { defineCommand } from '../core/command'
import { appField, deviceField } from '../core/device'
import { waitedField, waitFields, waitInputOf, withWaited } from '../core/wait'
import { foregroundAndroid, WAYS_BACK } from '../drivers/android/app-switch'
import { waitAfterAction } from '../drivers/android/wait'
import { foregroundIos, IOS_WAYS_BACK } from '../drivers/ios/app-switch'
import { withRunner } from '../drivers/ios/runner'
import { waitAfterActionIos } from '../drivers/ios/wait'
import { selectDevice } from '../drivers/select'

const ALL_WAYS_BACK = [...WAYS_BACK, ...IOS_WAYS_BACK] as const

export const backSchema = z.object({
  way: z
    .enum(['in-front', ...ALL_WAYS_BACK])
    .describe(
      'How the app came back. in-front: it was in front already. recents: the Recents key two times, as a person does. task-lock: am task lock on its task, then lock stop; Android shows an "App unpinned" toast for a few seconds. activate (iOS): XCUITest brings the app back as it was, as the app switcher does. home (iOS): the home button, for the home screen.',
    ),
  tried: z
    .array(z.enum(ALL_WAYS_BACK))
    .describe('Each way that loupe tried, in order.'),
  task: z.number().optional().describe('The id of the task that came back.'),
  ms: z
    .number()
    .describe(
      'Milliseconds from the first key or command until the app had the focus.',
    ),
})

/** One line for a person: how the app came back. */
export function describeBack(
  app: string,
  back: z.infer<typeof backSchema>,
): string {
  if (back.way === 'in-front') return `${app} is in front already`
  const how = {
    recents: 'with the Recents key',
    'task-lock':
      'with a task lock; Android shows an "App unpinned" toast for a few seconds',
    activate: 'as the app switcher does',
    home: 'with the home button',
  }[back.way]
  const first =
    back.tried.length > 1 ? "The Recents key didn't bring it back. " : ''
  return `${first}Brought ${app} to the front in ${back.ms} ms, ${how}`
}

export const foregroundCommand = defineCommand({
  name: 'foreground',
  summary:
    'Bring an app back to the front: its most recent task, as a person does from Recents',
  details: 'On an iOS simulator, XCUITest brings the app back as it was.',
  input: z.object({
    app: appField
      .unwrap()
      .describe(
        'The package of the app to bring back, for example host.exp.exponent for Expo Go, or its bundle id on iOS (com.apple.springboard for the home screen).',
      ),
    ...waitFields,
    device: deviceField,
  }),
  positionals: ['app'],
  output: backSchema.extend({
    app: z
      .string()
      .describe(
        'The package or the bundle id of the app that loupe brought to the front.',
      ),
    waited: waitedField,
  }),
  run: async ({ app, device, ...input }, context) => {
    const waitInput = waitInputOf(input)
    const selected = await selectDevice(context, device)
    if (selected.platform === 'android') {
      const { target } = selected
      const back = await foregroundAndroid(target, app)
      const waited = await waitAfterAction(target, app, waitInput, 'foreground')
      return { app, ...back, waited }
    }
    const { target } = selected
    return withRunner(context, target, async (runner) => {
      const back = await foregroundIos(runner, target, app)
      const waited = await waitAfterActionIos(
        runner,
        target,
        app,
        waitInput,
        'foreground',
      )
      return { app, ...back, waited }
    })
  },
  format: ({ app, waited, ...back }) =>
    withWaited(describeBack(app, back), waited),
})
