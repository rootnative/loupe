import { z } from 'zod'
import { displaySchema } from './display'
import { rectSchema } from './ui'
import { type Insets, round2, type Unit } from './units'

export const insetsSchema = z.object({
  top: z.number().describe('At the top edge.'),
  right: z.number().describe('At the right edge.'),
  bottom: z.number().describe('At the bottom edge.'),
  left: z.number().describe('At the left edge.'),
})

export const insetsReadingSchema = displaySchema.extend({
  source: z
    .enum(['probe', 'dumpsys', 'page'])
    .describe(
      'Where the safe area comes from: "probe" is the app\'s own numbers, from the <LoupeProbe /> on the screen; "dumpsys" is the system\'s, on Android only; "page" is a web page in a browser: the page\'s frame, and the probe\'s inset of each side where the page reaches the screen\'s edge. On Android the system bars and the cutout always come from the system. On iOS loupe reads only the probe.',
    ),
  safeArea: insetsSchema.describe(
    "Per edge, in dp: what a safe-area view gets. From the app's probe, or else the system bars and the cutout together.",
  ),
  systemBars: insetsSchema
    .optional()
    .describe(
      'The status bar and the navigation bar, per edge, in dp. Left out on iOS.',
    ),
  cutout: insetsSchema
    .optional()
    .describe('The cutout, per edge, in dp. Left out on iOS.'),
  cutoutRects: z
    .array(rectSchema)
    .optional()
    .describe(
      'The cutout shapes as rectangles, in dp. Empty with no cutout. Left out on iOS.',
    ),
  keyboard: rectSchema
    .optional()
    .describe(
      'The frame of the on-screen keyboard, in dp. On iOS it holds the bar of suggestions over the keys. Its y is where the keyboard starts: compare it with the bottom of a view that must stay above the keyboard. Left out while no keyboard shows, and for an Android keyboard in its full-screen mode.',
    ),
  warnings: z
    .array(z.string())
    .describe(
      "For example a safe area that the probe and the system give differently, or a read that took the system's numbers because loupe couldn't read the probe. Empty when there is none.",
    ),
})

export type InsetsReading = z.infer<typeof insetsReadingSchema>

export const NO_INSETS: Insets = { top: 0, right: 0, bottom: 0, left: 0 }

export const EDGES = ['top', 'right', 'bottom', 'left'] as const

export type Edge = (typeof EDGES)[number]

/** The edges where `a` and `b` are more than `tolerance` apart. */
export function differingEdges(
  a: Insets,
  b: Insets,
  tolerance: number,
): Edge[] {
  return EDGES.filter((edge) => Math.abs(a[edge] - b[edge]) > tolerance)
}

/** The larger value of each edge. */
export function maxInsets(list: readonly Insets[]): Insets {
  return list.reduce(
    (all, insets) => ({
      top: Math.max(all.top, insets.top),
      right: Math.max(all.right, insets.right),
      bottom: Math.max(all.bottom, insets.bottom),
      left: Math.max(all.left, insets.left),
    }),
    NO_INSETS,
  )
}

export function describeInsets(
  { top, right, bottom, left }: Insets,
  unit: Unit = 'dp',
): string {
  return `top ${round2(top)}, right ${round2(right)}, bottom ${round2(bottom)}, left ${round2(left)} ${unit}`
}
