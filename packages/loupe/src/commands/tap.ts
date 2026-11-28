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
import { requireIosApp } from '../drivers/ios/display'
import { withRunner } from '../drivers/ios/runner'
import { aimIos, tapIos } from '../drivers/ios/touch'
import { waitAfterActionIos } from '../drivers/ios/wait'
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
    const inFront = requireIosApp(target, app)
    return withRunner(context, target, async (runner) => {
      const { point, element } = await aimIos(
        runner,
        target,
        inFront,
        touchTarget,
      )
      const touch = await tapIos(runner, target, inFront, point)
      const waited = await waitAfterActionIos(
        runner,
        target,
        inFront,
        waitInput,
        'tap',
      )
      return { ...touch, element, waited }
    })
  },
  format: (touch) =>
    withWaited(
      `Tapped ${describeTouched(touch)} dp, ${touch.pixels.map(describePoint).join(' ')} px in ${touch.orientation}`,
      touch.waited,
    ),
})
