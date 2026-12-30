import { z } from 'zod'
import { defineCommand } from '../core/command'
import { appField, deviceField } from '../core/device'
import { writeOutputFile } from '../core/output-file'
import {
  coordinateField,
  describePoint,
  durationField,
  touchSchema,
} from '../core/touch'
import { waitedField, waitFields, waitInputOf, withWaited } from '../core/wait'
import { LoupeError } from '../core/errors'
import { dragAndroid } from '../drivers/android/gesture'
import { waitAfterAction } from '../drivers/android/wait'
import { requireIosApp } from '../drivers/ios/display'
import { withRunner } from '../drivers/ios/runner'
import { requireNoCover } from '../drivers/ios/system-cover'
import { dragIos } from '../drivers/ios/touch'
import { waitAfterActionIos } from '../drivers/ios/wait'
import { selectDevice } from '../drivers/select'

export const dragCommand = defineCommand({
  name: 'drag',
  summary:
    'Touch, hold, move, hold and lift, with a screenshot while the touch is down',
  details: 'On an iOS simulator, `--shot` gives `unsupported`.',
  input: z.object({
    fromX: coordinateField('x'),
    fromY: coordinateField('y'),
    toX: coordinateField('x'),
    toY: coordinateField('y'),
    duration: durationField(
      300,
      'for the move, at the least: each of the 10 steps adds one call, 5 to 100 ms',
    ),
    holdStart: durationField(0, 'to hold the touch before it moves'),
    holdEnd: durationField(0, 'to hold the touch at the end, before it lifts'),
    shot: z
      .string()
      .min(1)
      .optional()
      .describe(
        'A PNG file. loupe takes a screenshot while the touch is down, and writes it there. Not on iOS yet: XCUITest runs the whole drag as one call.',
      ),
    shotAt: z
      .number()
      .min(0)
      .max(1)
      .default(1)
      .describe(
        'Where along the move loupe takes the screenshot: 0 is after the start hold, 1 is after the end hold. In between, the touch pauses there while the screenshot runs.',
      ),
    ...waitFields,
    app: appField,
    device: deviceField,
  }),
  positionals: ['fromX', 'fromY', 'toX', 'toY'],
  output: touchSchema.extend({
    holdStart: z
      .number()
      .describe('Milliseconds that loupe held the touch before it moved.'),
    holdEnd: z
      .number()
      .describe(
        'Milliseconds that loupe held the touch at the end, before it lifted.',
      ),
    moveTime: z
      .number()
      .optional()
      .describe(
        'Milliseconds that the move took, with a screenshot in the move: on an emulator, measured on the host through the emulator console; on a real device, measured on the device. Left out on iOS: XCUITest moves at one speed and measures nothing.',
      ),
    shot: z.string().optional().describe('The PNG file, as an absolute path.'),
    waited: waitedField,
  }),
  run: async (
    {
      fromX,
      fromY,
      toX,
      toY,
      shot,
      shotAt,
      app,
      device,
      waitStill,
      waitText,
      waitLabel,
      waitId,
      waitTimeout,
      ...timing
    },
    context,
  ) => {
    const from = { x: fromX, y: fromY }
    const to = { x: toX, y: toY }
    const waitInput = waitInputOf({
      waitStill,
      waitText,
      waitLabel,
      waitId,
      waitTimeout,
    })
    const selected = await selectDevice(context, device)
    if (selected.platform === 'android') {
      const { target } = selected
      const { png, ...drag } = await dragAndroid(
        target,
        from,
        to,
        { ...timing, shotAt: shot ? shotAt : undefined },
        app,
      )
      const file = shot && png ? await writeOutputFile(shot, png) : undefined
      const waited = await waitAfterAction(target, app, waitInput, 'drag')
      return { ...drag, shot: file, waited }
    }

    const { target } = selected
    if (shot !== undefined) {
      throw new LoupeError(
        'unsupported',
        `On an iOS simulator, drag can't take a screenshot while the touch is down yet: XCUITest runs the whole drag as one call. Leave out "shot", and take a screenshot after the drag. The device is ${target.name}.`,
      )
    }
    const inFront = requireIosApp(target, app)
    return withRunner(context, target, async (runner) => {
      await requireNoCover(runner, target, inFront, 'a drag moves nothing')
      const drag = await dragIos(runner, target, inFront, from, to, timing)
      const waited = await waitAfterActionIos(
        runner,
        target,
        inFront,
        waitInput,
        'drag',
      )
      return { ...drag, waited }
    })
  },
  format: ({ points, moveTime, shot, unit = 'dp', waited }) =>
    withWaited(
      [
        moveTime === undefined
          ? `Dragged ${points.map(describePoint).join(' → ')} ${unit}`
          : `Dragged ${points.map(describePoint).join(' → ')} ${unit}; the move took ${moveTime} ms`,
        ...(shot ? [`Saved ${shot}`] : []),
      ].join('\n'),
      waited,
    ),
})
