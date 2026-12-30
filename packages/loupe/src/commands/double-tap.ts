import { z } from 'zod'
import { defineCommand } from '../core/command'
import { appField, deviceField } from '../core/device'
import { selectorFields, targetOf } from '../core/element'
import {
  aimedTouchSchema,
  coordinateField,
  describeTouched,
} from '../core/touch'
import { waitedField, waitFields, waitInputOf, withWaited } from '../core/wait'
import { aimAndroid } from '../drivers/android/element'
import { doubleTapAndroid } from '../drivers/android/gesture'
import {
  screenBeforeActionAndroid,
  waitAfterAction,
} from '../drivers/android/wait'
import { doubleTapIos, touchCommandIos } from '../drivers/ios/touch'
import { selectDevice } from '../drivers/select'

export const doubleTapCommand = defineCommand({
  name: 'double-tap',
  summary:
    'Tap one point or element twice, as a double-tap, by text, label, hint or id',
  input: z.object({
    x: coordinateField('x').optional(),
    y: coordinateField('y').optional(),
    ...selectorFields,
    ...waitFields,
    app: appField,
    device: deviceField,
  }),
  positionals: ['x', 'y'],
  output: aimedTouchSchema.extend({
    gap: z
      .number()
      .optional()
      .describe(
        "Milliseconds between the two taps: on an emulator, measured on the host through the emulator console; on a real device, measured on the device. Left out on iOS: XCUITest makes the double-tap with the system's time.",
      ),
    waited: waitedField,
  }),
  run: async ({ app, device, ...input }, context) => {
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
      const touch = await doubleTapAndroid(target, point, app)
      const waited = await waitAfterAction(
        target,
        app,
        waitInput,
        'double-tap',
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
      'double-tap',
      (runner, inFront, point, through) =>
        doubleTapIos(runner, target, inFront, point, through),
    )
  },
  format: (touch) =>
    withWaited(
      touch.gap === undefined
        ? `Double-tapped ${describeTouched(touch)} ${touch.unit ?? 'dp'}`
        : `Double-tapped ${describeTouched(touch)} ${touch.unit ?? 'dp'}, ${touch.gap} ms between the taps`,
      touch.waited,
    ),
})
