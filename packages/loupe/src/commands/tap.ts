import { z } from 'zod'
import { defineCommand } from '../core/command'
import { appField, deviceField } from '../core/device'
import { selectorFields, targetOf } from '../core/element'
import {
  aimedTouchSchema,
  coordinateField,
  describePoint,
  describeTouched,
} from '../core/touch'
import { waitedSchema, waitFields, withWaited } from '../core/wait'
import { aimAndroid } from '../drivers/android/element'
import { tapAndroid } from '../drivers/android/touch'
import { waitAfterAction } from '../drivers/android/wait'
import { tapIos, touchCommandIos } from '../drivers/ios/touch'
import { selectDevice } from '../drivers/select'

export const tapCommand = defineCommand({
  name: 'tap',
  summary:
    'Tap one point of the screen, or the element with a text, label or id',
  input: z.object({
    x: coordinateField('x').optional(),
    y: coordinateField('y').optional(),
    ...selectorFields,
    ...waitFields,
    app: appField,
    device: deviceField,
  }),
  positionals: ['x', 'y'],
  output: aimedTouchSchema.extend({ waited: waitedSchema.optional() }),
  run: async (
    { app, device, waitStill, waitText, waitTimeout, ...input },
    context,
  ) => {
    const touchTarget = targetOf(input)
    const waitInput = { waitStill, waitText, waitTimeout }
    const selected = await selectDevice(context, device)
    if (selected.platform === 'android') {
      const { target } = selected
      const { point, element } = await aimAndroid(target, touchTarget, app)
      const touch = await tapAndroid(target, point, app)
      const waited = await waitAfterAction(target, app, waitInput, 'tap')
      return { ...touch, element, waited }
    }

    const { target } = selected
    return touchCommandIos(
      context,
      target,
      app,
      touchTarget,
      waitInput,
      'tap',
      (runner, inFront, point) => tapIos(runner, target, inFront, point),
    )
  },
  format: (touch) =>
    withWaited(
      `Tapped ${describeTouched(touch)} ${touch.unit ?? 'dp'}, ${touch.pixels.map(describePoint).join(' ')} px in ${touch.orientation}`,
      touch.waited,
    ),
})
