import { z } from 'zod'
import { defineCommand } from '../core/command'
import { appField, deviceField } from '../core/device'
import { selectorFields, targetOf } from '../core/element'
import {
  aimedTouchSchema,
  coordinateField,
  describeTouched,
  durationField,
} from '../core/touch'
import { waitedField, waitFields, waitInputOf, withWaited } from '../core/wait'
import { aimAndroid } from '../drivers/android/element'
import { holdAndroid } from '../drivers/android/touch'
import {
  screenBeforeActionAndroid,
  waitAfterAction,
} from '../drivers/android/wait'
import { holdIos, touchCommandIos } from '../drivers/ios/touch'
import { selectDevice } from '../drivers/select'

export const holdCommand = defineCommand({
  name: 'hold',
  summary:
    'Touch one point or element and hold it (a long press), by text, label, hint or id',
  input: z.object({
    x: coordinateField('x').optional(),
    y: coordinateField('y').optional(),
    ...selectorFields,
    duration: durationField(1000, 'to hold the touch'),
    ...waitFields,
    app: appField,
    device: deviceField,
  }),
  positionals: ['x', 'y'],
  output: aimedTouchSchema.extend({ waited: waitedField }),
  run: async ({ duration, app, device, ...input }, context) => {
    const touchTarget = targetOf(input)
    const waitInput = waitInputOf(input)
    const selected = await selectDevice(context, device)
    if (selected.platform === 'android') {
      const { target } = selected
      const { point, element, tree } = await aimAndroid(
        target,
        touchTarget,
        app,
      )
      const before = await screenBeforeActionAndroid(target, app, waitInput)
      const touch = await holdAndroid(target, point, duration, app)
      const waited = await waitAfterAction(
        target,
        app,
        waitInput,
        'hold',
        before,
        tree,
      )
      return { ...touch, element, waited }
    }
    const { target } = selected
    return touchCommandIos(
      context,
      target,
      app,
      touchTarget,
      waitInput,
      'hold',
      (runner, inFront, point, through) =>
        holdIos(runner, target, inFront, point, duration, through),
    )
  },
  format: (touch) =>
    withWaited(
      `Held ${describeTouched(touch)} ${touch.unit ?? 'dp'} for ${touch.duration} ms`,
      touch.waited,
    ),
})
