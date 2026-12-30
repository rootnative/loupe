/**
 * The text sizes of iOS, as `simctl ui content_size` names them, each with
 * its scale: the size of body text against the default size, `large`.
 */
export const IOS_TEXT_SIZES = [
  ['extra-small', 0.82],
  ['small', 0.88],
  ['medium', 0.94],
  ['large', 1],
  ['extra-large', 1.12],
  ['extra-extra-large', 1.24],
  ['extra-extra-extra-large', 1.35],
  ['accessibility-medium', 1.65],
  ['accessibility-large', 1.94],
  ['accessibility-extra-large', 2.35],
  ['accessibility-extra-extra-large', 2.76],
  ['accessibility-extra-extra-extra-large', 3.12],
] as const

export type IosTextSize = (typeof IOS_TEXT_SIZES)[number][0]

/** The smallest and the largest scale that a command takes. */
export const MIN_TEXT_SCALE = 0.5
export const MAX_TEXT_SCALE = 3.2

/** A text size of a device: its scale, and what the system calls it. */
export interface TextSize {
  /** 1 is the default size of the system. */
  scale: number
  /** The name of the size on iOS, or the font scale of Android. */
  setting: string
}

/** The text size of iOS whose scale is the nearest to `scale`. */
export function nearestIosTextSize(scale: number): IosTextSize {
  let nearest: (typeof IOS_TEXT_SIZES)[number] = IOS_TEXT_SIZES[3]
  for (const size of IOS_TEXT_SIZES) {
    if (Math.abs(size[1] - scale) < Math.abs(nearest[1] - scale)) nearest = size
  }
  return nearest[0]
}

/** The scale of a text size of iOS, or undefined for a name it hasn't. */
export function scaleOfIosTextSize(name: string): number | undefined {
  return IOS_TEXT_SIZES.find(([size]) => size === name)?.[1]
}
