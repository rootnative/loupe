import { z } from 'zod'
import { defineCommand } from '../core/command'
import { appField, deviceField } from '../core/device'
import { describeDisplay, displaySchema } from '../core/display'
import { describeElement, elementSchema, selectorFields } from '../core/element'
import { INK_TOLERANCE } from '../core/ink'
import { describeInsets } from '../core/insets'
import {
  describeInk,
  describeRun,
  elementMeasureSchema,
  inkSchema,
  lineSchema,
  measureElement,
  measureElementInk,
  measureShot,
  measureTargetOf,
} from '../core/measure'
import { CROP_PATTERN } from '../core/screenshot'
import { round2 } from '../core/units'
import { insetsOfUi } from '../drivers/android/insets'
import { captureAndroid } from '../drivers/android/screenshot'
import { readAndroidUi } from '../drivers/android/ui'
import { requireIosApp } from '../drivers/ios/display'
import { measureElementIos, measureShotIos } from '../drivers/ios/measure'
import { withRunner } from '../drivers/ios/runner'
import { selectDevice } from '../drivers/select'

const DEFAULT_TOLERANCE = 8
const DEFAULT_MIN_LENGTH = 1

const lineField = (axis: 'row' | 'column', coordinate: 'x' | 'y') =>
  z
    .number()
    .min(0)
    .optional()
    .describe(
      `Measure the colour runs along this ${axis} of a new screenshot: ${coordinate} in dp, from the top-left corner.`,
    )

const partField = (end: 'start' | 'end') =>
  z
    .number()
    .min(0)
    .optional()
    .describe(
      `For a row or a column: the ${end} of the part to measure, in dp from the left or the top. Left out: the ${end} of the line.`,
    )

export const measureCommand = defineCommand({
  name: 'measure',
  summary:
    'Measure the colour runs along a row or a column, where an element sits on the screen and in the safe area, or the ink in it or in a box',
  details: [
    'The ink is where an element really draws. The frame of a text holds its whole line, and the frame of an icon holds its padding, so compare the ink when two things must line up. The bottom of the ink of a text is its baseline only when no letter goes below the line, as g, p and y do: for such a text, give a `box` around one letter.',
    'On an iOS simulator with no probe, it takes the whole screen as the safe area (`safeAreaSource: "none"`).',
  ].join('\n\n'),
  readOnly: true,
  input: z.object({
    row: lineField('row', 'y'),
    column: lineField('column', 'x'),
    from: partField('start'),
    to: partField('end'),
    box: z
      .string()
      .regex(
        CROP_PATTERN,
        'A box is x,y,width,height in dp, for example 16,60,40,40.',
      )
      .optional()
      .describe(
        'Measure the ink in this part of a new screenshot: x,y,width,height in dp, from the top-left corner.',
      ),
    text: selectorFields.text.describe(
      'Measure the element with this text: the whole text, not a part.',
    ),
    label: selectorFields.label.describe(
      'Measure the element with this accessibility label (content-desc on Android).',
    ),
    id: selectorFields.id.describe(
      'Measure the element with this id: the resource-id on Android, or the part after ":id/".',
    ),
    ink: z
      .boolean()
      .optional()
      .describe(
        'With text, label or id: also measure the ink of the element, in a new screenshot.',
      ),
    tolerance: z
      .number()
      .int()
      .min(0)
      .max(255)
      .optional()
      .describe(
        `For a row or a column: a pixel stays in the run while no colour channel differs from the run's first pixel by more than this (0–255). ${DEFAULT_TOLERANCE} by default. For the ink: a pixel is ink when a channel differs from the background by more than this. ${INK_TOLERANCE} by default.`,
      ),
    minLength: z
      .number()
      .min(0)
      .optional()
      .describe(
        `For a row or a column, in dp: two or more runs in a row that are each shorter than this become one run with no colour, for example text. ${DEFAULT_MIN_LENGTH} by default; 0 keeps each run.`,
      ),
    app: appField,
    device: deviceField,
  }),
  output: displaySchema.extend({
    line: lineSchema
      .optional()
      .describe(
        'The colour runs, from the left or the top. They cover the whole line, or the part between from and to.',
      ),
    ink: inkSchema
      .optional()
      .describe(
        'The ink in the box, or in the frame of the element with ink. Left out otherwise.',
      ),
    element: elementSchema
      .extend(elementMeasureSchema.shape)
      .extend({
        safeAreaSource: z
          .enum(['probe', 'dumpsys', 'page', 'none'])
          .describe(
            'Where the safe area comes from, as in `insets`. none: an iOS screen with no probe; then the safe area is the whole screen. page: a web page, from its frame.',
          ),
      })
      .optional()
      .describe(
        'Where the element sits on the screen and in the safe area, in dp. Left out for a row, a column or a box.',
      ),
    warnings: z
      .array(z.string())
      .describe(
        'The warnings of the safe-area read, as in insets. Empty when there is none.',
      ),
  }),
  run: async (input, context) => {
    const measured = measureTargetOf(input)
    const {
      tolerance = measured.line ? DEFAULT_TOLERANCE : INK_TOLERANCE,
      minLength = DEFAULT_MIN_LENGTH,
    } = input
    const selected = await selectDevice(context, input.device)

    if (selected.platform === 'ios') {
      const { target } = selected
      const app = requireIosApp(target, input.app)
      return withRunner(context, target, async (runner) =>
        measured.selector
          ? await measureElementIos(
              runner,
              target,
              app,
              measured.selector,
              measured.ink && tolerance,
            )
          : await measureShotIos(runner, target, app, measured, {
              tolerance,
              minLength,
            }),
      )
    }

    const { target } = selected
    if (!measured.selector) {
      const capture = await captureAndroid(target, input.app)
      return {
        ...capture.display,
        ...measureShot(capture, measured, { tolerance, minLength }),
        warnings: [],
      }
    }
    const ui = await readAndroidUi(target, input.app)
    const insets = await insetsOfUi(target, ui)
    const element = measureElement(
      ui.nodes,
      ui.display.size,
      measured.selector,
      insets.safeArea,
    )
    return {
      ...ui.display,
      element: { ...element, safeAreaSource: insets.source },
      ...(measured.ink && {
        ink: measureElementInk(
          await captureAndroid(target, input.app),
          ui.display.pixels,
          element.frame,
          tolerance,
        ),
      }),
      warnings: insets.warnings,
    }
  },
  format: (measure) => {
    const unit = measure.unit ?? 'dp'
    const lines = [describeDisplay(measure)]
    if (measure.line) {
      const { axis, at, pixel, runs } = measure.line
      lines.push(
        `${axis === 'row' ? 'Row' : 'Column'} at ${round2(at)} ${unit} (${pixel} px), ${runs.length} runs:`,
        ...runs.map((run) => `  ${describeRun(run, unit)}`),
      )
    }
    if (measure.element) {
      const { frame, toScreen, toSafeArea, offCentre, safeAreaSource } =
        measure.element
      const point = ({ x, y }: { x: number; y: number }) =>
        `x ${round2(x)}, y ${round2(y)}`
      lines.push(
        `${describeElement(measure.element)}: (${round2(frame.x)}, ${round2(frame.y)}) ${round2(frame.width)} × ${round2(frame.height)} ${unit}`,
        `To the screen edges: ${describeInsets(toScreen, unit)}`,
        `To the safe area (${safeAreaSource}): ${describeInsets(toSafeArea, unit)}`,
        `Off centre: ${point(offCentre.screen)} ${unit} from the screen centre, ${point(offCentre.safeArea)} ${unit} from the safe-area centre`,
      )
    }
    if (measure.ink) lines.push(describeInk(measure.ink, unit))
    lines.push(...measure.warnings.map((warning) => `Warning: ${warning}`))
    return lines.join('\n')
  },
})
