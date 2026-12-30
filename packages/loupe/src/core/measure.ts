import { z } from 'zod'
import {
  describeFrame,
  type Element,
  findElement,
  type Selector,
} from './element'
import { LoupeError } from './errors'
import { inkBounds } from './ink'
import { insetsSchema } from './insets'
import { type Image } from './png'
import {
  type Capture,
  decodeCapture,
  parseCrop,
  pixelPart,
  requireSameScreen,
} from './screenshot'
import { pointSchema } from './touch'
import { rectSchema, type UiNode } from './ui'
import {
  type Insets,
  type Rect,
  rectCentre,
  rectFromPixels,
  round2,
  type Size,
  type Unit,
} from './units'

export type Axis = 'row' | 'column'

/** A row or a column, or the part of it from `from` to `to`, in dp. */
export interface LineTarget {
  axis: Axis
  at: number
  from?: number
  to?: number
}

/** What a screenshot alone can measure: a line, or the ink in a box. */
export type ShotTarget =
  | { line: LineTarget; box?: undefined; selector?: undefined }
  | { line?: undefined; box: Rect; selector?: undefined }

export type MeasureTarget =
  | ShotTarget
  | { line?: undefined; box?: undefined; selector: Selector; ink?: true }

interface MeasureInput {
  row?: number
  column?: number
  from?: number
  to?: number
  box?: string
  ink?: boolean
  text?: string
  label?: string
  id?: string
}

/** The line, the box or the element that the input names. It must name one. */
export function measureTargetOf(input: MeasureInput): MeasureTarget {
  const { row, column, from, to, box, ink } = input
  const part = {
    ...(from === undefined ? {} : { from }),
    ...(to === undefined ? {} : { to }),
  }
  const targets: MeasureTarget[] = [
    ...(row === undefined
      ? []
      : [{ line: { axis: 'row', at: row, ...part } } as const]),
    ...(column === undefined
      ? []
      : [{ line: { axis: 'column', at: column, ...part } } as const]),
    ...(box === undefined ? [] : [{ box: parseCrop(box) }]),
    ...(['text', 'label', 'id'] as const).flatMap((by) => {
      const value = input[by]
      return value === undefined
        ? []
        : [{ selector: { by, value }, ...(ink ? { ink } : {}) }]
    }),
  ]
  const [target] = targets
  if (!target || targets.length > 1) {
    throw new LoupeError(
      'invalid_input',
      'Name one thing to measure: a row, a column, a box, or one of text, label and id.',
    )
  }
  if (!target.line && (from !== undefined || to !== undefined)) {
    throw new LoupeError(
      'invalid_input',
      'from and to are the ends of a part of a row or a column.',
    )
  }
  if (target.line && ink) {
    throw new LoupeError(
      'invalid_input',
      'ink goes with an element: give text, label or id, or give a box.',
    )
  }
  if (from !== undefined && to !== undefined && from >= to) {
    throw new LoupeError(
      'invalid_input',
      `from must be less than to, but it's ${from}, and to is ${to}.`,
    )
  }
  return target
}

/** A run of one colour along a line, in px; `end` is past the last pixel. */
export interface PixelRun {
  start: number
  end: number
  /** `#rrggbb`, or `#rrggbbaa` when not opaque. None: a mix of short runs. */
  colour?: string
}

function hex(values: readonly number[]): string {
  const [red = 0, green = 0, blue = 0, alpha = 255] = values
  const parts = alpha === 255 ? [red, green, blue] : [red, green, blue, alpha]
  return `#${parts.map((value) => value.toString(16).padStart(2, '0')).join('')}`
}

/**
 * The runs of one colour along a row or a column of the image. A pixel
 * joins the run when no channel differs from the run's first pixel by more
 * than `tolerance`. Each run gets the mean colour of its pixels. The runs
 * cover the whole line, or the pixels from `from` up to, not including,
 * `to`.
 */
export function colourRuns(
  image: Image,
  axis: Axis,
  index: number,
  tolerance: number,
  { from, to }: { from: number; to: number } = {
    from: 0,
    to: axis === 'row' ? image.width : image.height,
  },
): PixelRun[] {
  const offsetOf = (position: number) =>
    (axis === 'row'
      ? index * image.width + position
      : position * image.width + index) * 4

  const runs: PixelRun[] = []
  let start = from
  let first = offsetOf(from)
  const sums = [0, 0, 0, 0]
  const close = (end: number) => {
    const count = end - start
    runs.push({
      start,
      end,
      colour: hex(sums.map((sum) => Math.round(sum / count))),
    })
    sums.fill(0)
  }

  for (let position = from; position < to; position += 1) {
    const at = offsetOf(position)
    let same = true
    for (let channel = 0; channel < 4 && same; channel += 1) {
      same =
        Math.abs(image.data[at + channel]! - image.data[first + channel]!) <=
        tolerance
    }
    if (!same) {
      close(position)
      start = position
      first = at
    }
    for (let channel = 0; channel < 4; channel += 1) {
      sums[channel] = sums[channel]! + image.data[at + channel]!
    }
  }
  close(to)
  return runs
}

/**
 * Joins each sequence of two or more runs shorter than `minLength` px into
 * one run with no colour: text and edges make many short runs. A short run
 * alone between two longer runs keeps its colour, as a thin line does.
 */
export function joinShortRuns(
  runs: readonly PixelRun[],
  minLength: number,
): PixelRun[] {
  const out: PixelRun[] = []
  let group: PixelRun[] = []
  const flush = () => {
    const [first] = group
    const last = group.at(-1)
    if (first && last) {
      out.push(
        group.length === 1 ? first : { start: first.start, end: last.end },
      )
    }
    group = []
  }
  for (const run of runs) {
    if (run.end - run.start < minLength) {
      group.push(run)
    } else {
      flush()
      out.push(run)
    }
  }
  flush()
  return out
}

export const runSchema = z.object({
  from: z.number().describe('The start along the line, in dp.'),
  to: z.number().describe('The end along the line, in dp.'),
  length: z.number().describe('In dp.'),
  pixels: z
    .object({
      from: z.number().describe('The first pixel of the run.'),
      to: z.number().describe('The pixel after the last one.'),
    })
    .describe('The same run in px: from the first pixel to past the last.'),
  colour: z
    .string()
    .optional()
    .describe(
      'The mean colour: #rrggbb, or #rrggbbaa when not opaque. Left out for a mix of short runs, for example text.',
    ),
})

export type Run = z.infer<typeof runSchema>

export function runInDp(run: PixelRun, scale: number): Run {
  return {
    from: run.start / scale,
    to: run.end / scale,
    length: (run.end - run.start) / scale,
    pixels: { from: run.start, to: run.end },
    colour: run.colour,
  }
}

export const lineSchema = z.object({
  axis: z
    .enum(['row', 'column'])
    .describe('row for a line across, column for a line down.'),
  at: z
    .number()
    .describe('The row (y) or the column (x) in dp, at the whole pixel used.'),
  pixel: z.number().describe('The row or the column in px.'),
  runs: z.array(runSchema).describe('Each run of one colour along the line.'),
})

export type Line = z.infer<typeof lineSchema>

export const inkSchema = z.object({
  box: rectSchema.describe(
    'Where loupe looked, in dp, snapped to whole pixels: the box, or the frame of the element.',
  ),
  frame: rectSchema
    .optional()
    .describe(
      'The smallest frame that holds the ink, in dp. The ink is each pixel that differs from the background. Left out when there is none.',
    ),
  background: z
    .string()
    .describe(
      'The commonest colour on the border of the box: #rrggbb, or #rrggbbaa when not opaque.',
    ),
})

export type Ink = z.infer<typeof inkSchema>

export const elementMeasureSchema = z.object({
  toScreen: insetsSchema.describe(
    'From each edge of the screen to the element, in dp.',
  ),
  toSafeArea: insetsSchema.describe(
    'From each edge of the safe area to the element, in dp. Negative: the element reaches into the inset by that much.',
  ),
  offCentre: z
    .object({
      screen: pointSchema.describe('From the centre of the screen.'),
      safeArea: pointSchema.describe('From the centre of the safe area.'),
    })
    .describe(
      "From the centre of the screen, and from the centre of the safe area, to the element's centre, in dp. Positive x is to the right, positive y is down.",
    ),
})

export type ElementMeasure = z.infer<typeof elementMeasureSchema>

/** Where a frame sits on the screen and in the safe area, all in dp. */
export function measureFrame(
  frame: Rect,
  screen: Size,
  safeArea: Insets,
): ElementMeasure {
  const right = screen.width - frame.x - frame.width
  const bottom = screen.height - frame.y - frame.height
  const safe = {
    x: safeArea.left,
    y: safeArea.top,
    width: screen.width - safeArea.left - safeArea.right,
    height: screen.height - safeArea.top - safeArea.bottom,
  }
  const centre = rectCentre(frame)
  const offset = (rect: Rect) => ({
    x: centre.x - rectCentre(rect).x,
    y: centre.y - rectCentre(rect).y,
  })
  return {
    toScreen: { top: frame.y, right, bottom, left: frame.x },
    toSafeArea: {
      top: frame.y - safeArea.top,
      right: right - safeArea.right,
      bottom: bottom - safeArea.bottom,
      left: frame.x - safeArea.left,
    },
    offCentre: {
      screen: offset({ x: 0, y: 0, ...screen }),
      safeArea: offset(safe),
    },
  }
}

/**
 * The colour runs along one row or column of a screenshot, or along a part
 * of it, in dp. Runs shorter than `minLength` dp in a row become one run
 * with no colour.
 */
export function measureLine(
  { png, display }: Capture,
  { axis, at, from, to }: LineTarget,
  tolerance: number,
  minLength: number,
): Line {
  const image = decodeCapture(png)
  const pixel = Math.round(at * display.scale)
  const length = axis === 'row' ? image.height : image.width
  if (pixel >= length) {
    throw new LoupeError(
      'invalid_input',
      `The ${axis} ${at} ${display.unit ?? 'dp'} isn't on the screen: it ends at ${round2(length / display.scale)} ${display.unit ?? 'dp'} in ${display.orientation}.`,
    )
  }
  const end = axis === 'row' ? image.width : image.height
  const px = (dp: number) => Math.min(Math.round(dp * display.scale), end)
  const part = {
    from: from === undefined ? 0 : px(from),
    to: to === undefined ? end : px(to),
  }
  if (part.to <= part.from) {
    throw new LoupeError(
      'invalid_input',
      `The part of the ${axis} from ${from ?? 0} to ${to ?? round2(end / display.scale)} ${display.unit ?? 'dp'} has no pixel on the screen: the ${axis} ends at ${round2(end / display.scale)} ${display.unit ?? 'dp'} in ${display.orientation}.`,
    )
  }
  const runs = joinShortRuns(
    colourRuns(image, axis, pixel, tolerance, part),
    minLength * display.scale,
  )
  return {
    axis,
    at: pixel / display.scale,
    pixel,
    runs: runs.map((run) => runInDp(run, display.scale)),
  }
}

/** The ink in a box of a screenshot, in dp (`inkBounds`). */
export function measureInk(
  { png, display }: Capture,
  box: Rect,
  tolerance: number,
): Ink {
  const image = decodeCapture(png)
  const part = pixelPart(box, image, display.scale)
  const bounds = part && inkBounds(image, part, { tolerance })
  if (!bounds) {
    const unit = display.unit ?? 'dp'
    throw new LoupeError(
      'invalid_input',
      `The box ${box.x},${box.y},${box.width},${box.height} has no part on the screen, which is ${round2(image.width / display.scale)} × ${round2(image.height / display.scale)} ${unit}.`,
    )
  }
  return {
    box: rectFromPixels(part, display.scale),
    ...(bounds.ink && { frame: rectFromPixels(bounds.ink, display.scale) }),
    background: hex(bounds.background),
  }
}

/** What a screenshot alone gives: the runs of a line, or the ink in a box. */
export function measureShot(
  capture: Capture,
  target: ShotTarget,
  { tolerance, minLength }: { tolerance: number; minLength: number },
): { line: Line } | { ink: Ink } {
  return target.line
    ? { line: measureLine(capture, target.line, tolerance, minLength) }
    : { ink: measureInk(capture, target.box, tolerance) }
}

/**
 * The ink in the frame of an element, from a screenshot taken after its
 * tree. `treePixels` is the screen of that tree, in px.
 */
export function measureElementInk(
  capture: Capture,
  treePixels: Size,
  frame: Rect,
  tolerance: number,
): Ink {
  requireSameScreen(treePixels, capture.pixels)
  return measureInk(capture, frame, tolerance)
}

/** The one element that `selector` names, and where it sits. */
export function measureElement(
  nodes: readonly UiNode[],
  screen: Size,
  selector: Selector,
  safeArea: Insets,
): Element & ElementMeasure {
  const { element } = findElement(
    nodes,
    selector,
    screen,
    'Measure one by another selector.',
  )
  return { ...element, ...measureFrame(element.frame, screen, safeArea) }
}

/** One line for a person: where the ink is, and where loupe looked. */
export function describeInk(
  { box, frame, background }: Ink,
  unit: Unit = 'dp',
): string {
  const where = `the box ${describeFrame(box)} ${unit}`
  return frame
    ? `Ink: ${describeFrame(frame)} ${unit}, on ${background}, in ${where}`
    : `No ink: each pixel is close to ${background}, in ${where}`
}

/** One line for a person: a run, with dp rounded to 2 places. */
export function describeRun(
  { from, to, length, colour }: Run,
  unit: Unit = 'dp',
): string {
  return `${round2(from)}–${round2(to)} ${unit} (${round2(length)} ${unit}): ${colour ?? 'mixed'}`
}
