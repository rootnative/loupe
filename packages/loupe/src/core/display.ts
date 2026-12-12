import { z } from 'zod'
import { round2 } from './units'

/**
 * In the order of the rotation: each step turns the device a quarter turn
 * to the left (counter-clockwise), as Android counts `Surface.ROTATION_*`.
 */
export const ORIENTATIONS = [
  'portrait',
  'landscape-left',
  'portrait-upside-down',
  'landscape-right',
] as const

export type Orientation = (typeof ORIENTATIONS)[number]

export function orientationOf(rotation: number): Orientation {
  const orientation = ORIENTATIONS[rotation]
  if (!orientation) {
    throw new RangeError(`${rotation} isn't a rotation from 0 to 3.`)
  }
  return orientation
}

export function rotationOf(orientation: Orientation): number {
  return ORIENTATIONS.indexOf(orientation)
}

export const orientationDescription =
  'landscape-left: the device is turned to the left (counter-clockwise), so its top edge is on the left. landscape-right is the other way.'

export interface RotateOptions {
  /** Milliseconds to wait for the screen to turn. */
  timeout: number
  /** Milliseconds between two reads. Default: 250. */
  interval?: number
}

const sizeSchema = z.object({
  width: z.number().describe('From the left edge to the right edge.'),
  height: z.number().describe('From the top edge to the bottom edge.'),
})

/** The unit of a result's sizes, for its text: pt on iOS, else dp. */
export const unitField = z
  .enum(['dp', 'pt'])
  .optional()
  .describe(
    'The unit of each size and point: pt on an iOS simulator. Left out on Android, where it is dp.',
  )

export const displaySchema = z.object({
  orientation: z.enum(ORIENTATIONS).describe(orientationDescription),
  size: sizeSchema.describe(
    'The screen in the current orientation, in dp (pt on iOS).',
  ),
  pixels: sizeSchema.describe('The screen in the current orientation, in px.'),
  scale: z.number().describe('Pixels per dp (pt on iOS).'),
  unit: unitField,
})

export type DisplayState = z.infer<typeof displaySchema>

/** One line for a person, with dp (pt on iOS) rounded to 2 places. */
export function describeDisplay({
  orientation,
  size,
  pixels,
  scale,
  unit = 'dp',
}: DisplayState): string {
  return `${orientation}: ${round2(size.width)} × ${round2(size.height)} ${unit} (${pixels.width} × ${pixels.height} px, scale ${scale})`
}
