import { z } from 'zod'
import { defineCommand } from '../core/command'
import { appField, deviceField } from '../core/device'
import { describeDisplay, displaySchema } from '../core/display'
import { describeElement, elementSchema, selectorFields } from '../core/element'
import { describeInsets } from '../core/insets'
import {
  describeRun,
  elementMeasureSchema,
  lineSchema,
  measureElement,
  measureLine,
  measureTargetOf,
} from '../core/measure'
import { round2 } from '../core/units'
import { insetsOfUi } from '../drivers/android/insets'
import { captureAndroid } from '../drivers/android/screenshot'
import { readAndroidUi } from '../drivers/android/ui'
import { requireIosApp } from '../drivers/ios/display'
import { measureElementIos, measureLineIos } from '../drivers/ios/measure'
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

export const measureCommand = defineCommand({
  name: 'measure',
  summary:
    'Measure the colour runs along a row or a column, or where an element sits on the screen and in the safe area',
  details:
    'On an iOS simulator with no probe, it takes the whole screen as the safe area (`safeAreaSource: "none"`).',
  readOnly: true,
  input: z.object({
    row: lineField('row', 'y'),
    column: lineField('column', 'x'),
    text: selectorFields.text.describe(
      'Measure the element with this text: the whole text, not a part.',
    ),
    label: selectorFields.label.describe(
      'Measure the element with this accessibility label (content-desc on Android).',
    ),
    id: selectorFields.id.describe(
      'Measure the element with this id: the resource-id on Android, or the part after ":id/".',
    ),
    tolerance: z
      .number()
      .int()
      .min(0)
      .max(255)
      .optional()
      .describe(
        `For a row or a column: a pixel stays in the run while no colour channel differs from the run's first pixel by more than this (0–255). ${DEFAULT_TOLERANCE} by default.`,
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
        'The colour runs, from the left or the top. They cover the whole line.',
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
        'Where the element sits on the screen and in the safe area, in dp. Left out for a row or a column.',
      ),
    warnings: z
      .array(z.string())
      .describe(
        'The warnings of the safe-area read, as in insets. Empty when there is none.',
      ),
  }),
  run: async (input, context) => {
    const { tolerance = DEFAULT_TOLERANCE, minLength = DEFAULT_MIN_LENGTH } =
      input
    const measured = measureTargetOf(input)
    const selected = await selectDevice(context, input.device)

    if (selected.platform === 'ios') {
      const { target } = selected
      const app = requireIosApp(target, input.app)
      return withRunner(context, target, async (runner) =>
        measured.line
          ? await measureLineIos(
              runner,
              target,
              app,
              measured.line,
              tolerance,
              minLength,
            )
          : await measureElementIos(runner, target, app, measured.selector),
      )
    }

    const { target } = selected
    if (measured.line) {
      const capture = await captureAndroid(target, input.app)
      return {
        ...capture.display,
        line: measureLine(capture, measured.line, tolerance, minLength),
        warnings: [],
      }
    }
    const ui = await readAndroidUi(target, input.app)
    const insets = await insetsOfUi(target, ui)
    return {
      ...ui.display,
      element: {
        ...measureElement(
          ui.nodes,
          ui.display.size,
          measured.selector,
          insets.safeArea,
        ),
        safeAreaSource: insets.source,
      },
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
    lines.push(...measure.warnings.map((warning) => `Warning: ${warning}`))
    return lines.join('\n')
  },
})
