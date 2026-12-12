import { z } from 'zod'
import { type DisplayState, ORIENTATIONS, unitField } from './display'
import { describeElement, type Element, elementSchema } from './element'
import { LoupeError } from './errors'
import { type Point, round2, type Unit } from './units'

export const pointSchema = z.object({
  x: z.number().describe('Across: a larger x is further to the right.'),
  y: z.number().describe('Down: a larger y is further down.'),
})

/** An input field for one coordinate of a point. */
export function coordinateField(axis: 'x' | 'y') {
  return z
    .number()
    .min(0)
    .describe(
      `${axis === 'x' ? 'Across' : 'Down'} from the top-left corner of the screen, in dp (pt on iOS), not px.`,
    )
}

export function durationField(byDefault: number, what: string) {
  return z
    .number()
    .int()
    .min(0)
    .default(byDefault)
    .describe(`Milliseconds ${what}.`)
}

export const touchSchema = z.object({
  orientation: z
    .enum(ORIENTATIONS)
    .describe('The orientation that the points are in.'),
  unit: unitField,
  points: z.array(pointSchema).describe('The points of the touch, in dp.'),
  pixels: z
    .array(pointSchema)
    .describe('The same points in px, as loupe sent them.'),
  duration: z.number().optional().describe('In milliseconds.'),
})

export type Touch = z.infer<typeof touchSchema>

/** The output of a touch at a point or on an element. */
export const aimedTouchSchema = touchSchema.extend({
  element: elementSchema
    .optional()
    .describe('The element that loupe touched, when the input named one.'),
})

/**
 * The point in whole px of the current orientation. A point off the screen
 * fails with `invalid_input`.
 */
export function pixelsOnScreen(
  display: DisplayState,
  point: Point,
  unit: Unit,
): Point {
  const { width, height } = display.pixels
  const x = point.x * display.scale
  const y = point.y * display.scale
  if (x < 0 || y < 0 || x >= width || y >= height) {
    throw new LoupeError(
      'invalid_input',
      `(${point.x}, ${point.y}) is off the screen, which is ${round2(display.size.width)} × ${round2(display.size.height)} ${unit} in ${display.orientation}. Points are in ${unit}, not px.`,
    )
  }
  // Whole px work with each version of Android's `input`. A point less than
  // half a px from the edge rounds onto the edge, so the last px is the
  // limit.
  return {
    x: Math.min(Math.round(x), width - 1),
    y: Math.min(Math.round(y), height - 1),
  }
}

export function describePoint({ x, y }: Point): string {
  return `(${round2(x)}, ${round2(y)})`
}

/** `"Network & internet" at (211.81, 244)`, or the points alone. */
export function describeTouched({
  points,
  element,
}: {
  points: readonly Point[]
  element?: Element
}): string {
  const where = points.map(describePoint).join(' ')
  return element ? `${describeElement(element)} at ${where}` : where
}
