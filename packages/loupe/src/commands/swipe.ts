import { z } from 'zod'
import { defineCommand } from '../core/command'
import { appField, deviceField } from '../core/device'
import {
  coordinateField,
  describePoint,
  durationField,
  touchSchema,
} from '../core/touch'
import { waitedField, waitFields, waitInputOf, withWaited } from '../core/wait'
import { swipeAndroid } from '../drivers/android/touch'
import { waitAfterAction } from '../drivers/android/wait'
import { requireIosApp } from '../drivers/ios/display'
import { withRunner } from '../drivers/ios/runner'
import { requireNoCover } from '../drivers/ios/system-cover'
import { swipeIos } from '../drivers/ios/touch'
import { waitAfterActionIos } from '../drivers/ios/wait'
import { selectDevice } from '../drivers/select'

export const swipeCommand = defineCommand({
  name: 'swipe',
  summary: 'Move one touch in a straight line from one point to another',
  input: z.object({
    fromX: coordinateField('x'),
    fromY: coordinateField('y'),
    toX: coordinateField('x'),
    toY: coordinateField('y'),
    duration: durationField(300, 'from the first point to the last'),
    ...waitFields,
    app: appField,
    device: deviceField,
  }),
  positionals: ['fromX', 'fromY', 'toX', 'toY'],
  output: touchSchema.extend({ waited: waitedField }),
  run: async (
    { fromX, fromY, toX, toY, duration, app, device, ...input },
    context,
  ) => {
    const wait = waitInputOf(input)
    const from = { x: fromX, y: fromY }
    const to = { x: toX, y: toY }
    const selected = await selectDevice(context, device)
    if (selected.platform === 'android') {
      const { target } = selected
      const touch = await swipeAndroid(target, from, to, duration, app)
      const waited = await waitAfterAction(target, app, wait, 'swipe')
      return { ...touch, waited }
    }
    const { target } = selected
    const inFront = requireIosApp(target, app)
    return withRunner(context, target, async (runner) => {
      await requireNoCover(runner, target, inFront, 'a swipe moves nothing')
      const touch = await swipeIos(runner, target, inFront, from, to, duration)
      const waited = await waitAfterActionIos(
        runner,
        target,
        inFront,
        wait,
        'swipe',
      )
      return { ...touch, waited }
    })
  },
  format: ({ points, duration, unit = 'dp', waited }) =>
    withWaited(
      `Swiped ${points.map(describePoint).join(' → ')} ${unit} in ${duration} ms`,
      waited,
    ),
})
