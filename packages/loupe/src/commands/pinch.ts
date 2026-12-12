import { z } from 'zod'
import { defineCommand } from '../core/command'
import { appField, deviceField } from '../core/device'
import { selectorFields, targetOf } from '../core/element'
import { describePinch, pinchFields, pinchSchema } from '../core/pinch'
import { coordinateField, durationField } from '../core/touch'
import { waitedSchema, waitFields, waitInputOf, withWaited } from '../core/wait'
import { LoupeError } from '../core/errors'
import { aimAndroid } from '../drivers/android/element'
import { pinchAndroid } from '../drivers/android/pinch'
import { waitAfterAction } from '../drivers/android/wait'
import { selectDevice } from '../drivers/select'

export const pinchCommand = defineCommand({
  name: 'pinch',
  summary:
    'Pinch or spread two fingers around a point or an element, and turn them (Android emulator only)',
  details: 'A real device and an iOS simulator give `unsupported`.',
  input: z.object({
    x: coordinateField('x').optional(),
    y: coordinateField('y').optional(),
    ...selectorFields,
    ...pinchFields,
    duration: durationField(
      300,
      'for the move, at the least: each of the 10 steps adds one console call, about 5 to 20 ms',
    ),
    ...waitFields,
    app: appField,
    device: deviceField,
  }),
  positionals: ['x', 'y'],
  output: pinchSchema.extend({ waited: waitedSchema.optional() }),
  run: async (
    {
      app,
      device,
      x,
      y,
      text,
      label,
      hint,
      id,
      waitStill,
      waitText,
      waitLabel,
      waitId,
      waitTimeout,
      ...shape
    },
    context,
  ) => {
    const waitInput = waitInputOf({
      waitStill,
      waitText,
      waitLabel,
      waitId,
      waitTimeout,
    })
    const selected = await selectDevice(context, device)
    if (selected.platform === 'ios') {
      throw new LoupeError(
        'unsupported',
        `pinch doesn't work on an iOS simulator: XCUITest pinches an element around its own centre, so it can't take the point, the span, the angle and the turn of a loupe pinch. The device is ${selected.target.name}. Pinch on an Android emulator.`,
      )
    }
    const { target } = selected
    const { point, element } = await aimAndroid(
      target,
      targetOf({ x, y, text, label, hint, id }),
      app,
    )
    const pinch = await pinchAndroid(target, point, shape, app)
    const waited = await waitAfterAction(target, app, waitInput, 'pinch')
    return { ...pinch, element, waited }
  },
  format: (pinch) => withWaited(describePinch(pinch), pinch.waited),
})
