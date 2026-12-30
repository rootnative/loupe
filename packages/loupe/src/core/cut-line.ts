import { backgroundOf } from './ellipsis'
import { INK_TOLERANCE } from './ink'
import { type Image, type PixelRect } from './png'

export type CutEdge = 'top' | 'bottom'

/** A cut line has this many ink px or more in the row at the edge. */
const MIN_INK = 2

/**
 * More than this share of the row is a line of the design, such as a
 * border, and not the glyphs of a text.
 */
const MOST_INK = 0.6

/**
 * When this share of the ink of the edge row goes on in the row past the
 * edge, the text runs on there: nothing cuts it.
 */
const RUNS_ON = 0.5

/**
 * The edges of `box` where the screen cuts a line of text. A whole line has
 * rows with no ink above and below its glyphs. So ink in the row at an
 * edge, which stops there, is a line that the edge cuts: the box of a text
 * that is lower than its line, or a view around the text that clips it.
 * Ink that goes on past the edge is a text that runs out of a view which
 * doesn't clip it.
 */
export function cutEdgesIn(image: Image, box: PixelRect): CutEdge[] {
  const left = Math.max(0, box.x)
  const top = Math.max(0, box.y)
  const right = Math.min(image.width, box.x + box.width)
  const bottom = Math.min(image.height, box.y + box.height)
  if (right - left < MIN_INK || bottom - top < 2) return []

  const background = backgroundOf(image, {
    x: left,
    y: top,
    width: right - left,
    height: bottom - top,
  })
  const paper = [
    (background >> 16) & 0xff,
    (background >> 8) & 0xff,
    background & 0xff,
  ]
  const channel = (x: number, y: number, offset: number) =>
    image.data[(y * image.width + x) * 4 + offset] ?? 0
  const isInk = (x: number, y: number) =>
    paper.some(
      (value, offset) =>
        Math.abs(channel(x, y, offset) - value) > INK_TOLERANCE,
    )
  const isSame = (x: number, y: number, other: number) =>
    [0, 1, 2].every(
      (offset) =>
        Math.abs(channel(x, y, offset) - channel(x, other, offset)) <=
        INK_TOLERANCE,
    )

  // A row of one colour is a surface, such as the page beside a card. The
  // glyphs of a text can have its colour, and they don't go on in it.
  const isOneColour = (row: number): boolean => {
    for (let x = left + 1; x < right; x += 1) {
      const same = [0, 1, 2].every(
        (offset) =>
          Math.abs(channel(x, row, offset) - channel(left, row, offset)) <=
          INK_TOLERANCE,
      )
      if (!same) return false
    }
    return true
  }

  const isCutAt = (row: number, past: number): boolean => {
    const inImage = past >= 0 && past < image.height && !isOneColour(past)
    let ink = 0
    let runsOn = 0
    for (let x = left; x < right; x += 1) {
      if (!isInk(x, row)) continue
      ink += 1
      if (inImage && isSame(x, row, past)) runsOn += 1
    }
    return (
      ink >= MIN_INK &&
      ink <= MOST_INK * (right - left) &&
      runsOn < RUNS_ON * ink
    )
  }

  const edges: CutEdge[] = []
  if (isCutAt(top, top - 1)) edges.push('top')
  if (isCutAt(bottom - 1, bottom)) edges.push('bottom')
  return edges
}

/**
 * A band of ink this much lower than the highest one is no line of text:
 * the dot of an "i", or an accent, with no ink beside it in its rows.
 */
const LINE_SHARE = 0.5

/**
 * The count of lines of text in `box`: the bands of rows with ink, with a
 * row of no ink between two of them.
 */
export function inkLinesIn(image: Image, box: PixelRect): number {
  const left = Math.max(0, box.x)
  const top = Math.max(0, box.y)
  const right = Math.min(image.width, box.x + box.width)
  const bottom = Math.min(image.height, box.y + box.height)
  if (right <= left || bottom <= top) return 0

  const background = backgroundOf(image, {
    x: left,
    y: top,
    width: right - left,
    height: bottom - top,
  })
  const paper = [
    (background >> 16) & 0xff,
    (background >> 8) & 0xff,
    background & 0xff,
  ]
  const hasInk = (y: number): boolean => {
    for (let x = left; x < right; x += 1) {
      const at = (y * image.width + x) * 4
      if (
        paper.some(
          (value, offset) =>
            Math.abs((image.data[at + offset] ?? 0) - value) > INK_TOLERANCE,
        )
      ) {
        return true
      }
    }
    return false
  }

  const bands: number[] = []
  let height = 0
  for (let y = top; y <= bottom; y += 1) {
    if (y < bottom && hasInk(y)) {
      height += 1
    } else if (height > 0) {
      bands.push(height)
      height = 0
    }
  }
  const highest = Math.max(0, ...bands)
  return bands.filter((band) => band >= LINE_SHARE * highest).length
}
