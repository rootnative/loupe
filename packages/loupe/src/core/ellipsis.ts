import { type Image, type PixelRect } from './png'

/**
 * A pixel is ink when it differs from the background by more than this share
 * of the strongest difference: a grey text has less contrast than a black one.
 */
const INK_SHARE = 0.4

/** Less than this, in one channel, is no text. */
const MIN_CONTRAST = 32

/** The dots of a "…" in a text of 9 to 60 dp, in dp. */
const MIN_DOT = 0.7
const MAX_DOT = 8

/**
 * The step from one dot to the next, in dot widths: the dots of a bold text
 * are close, and the ones of a thin text are far apart.
 */
const MIN_STEP = 1.2
const MAX_STEP = 5

/** The bounds of one connected shape of ink, in px, and its ink pixels. */
interface Shape extends PixelRect {
  ink: number
}

/** The commonest colour of the rect, as 0xRRGGBB: the background of a text. */
export function backgroundOf(image: Image, rect: PixelRect): number {
  const counts = new Map<number, number>()
  let background = 0
  let most = 0
  for (let y = rect.y; y < rect.y + rect.height; y += 1) {
    for (let x = rect.x; x < rect.x + rect.width; x += 1) {
      const at = (y * image.width + x) * 4
      const colour =
        ((image.data[at] ?? 0) << 16) |
        ((image.data[at + 1] ?? 0) << 8) |
        (image.data[at + 2] ?? 0)
      const count = (counts.get(colour) ?? 0) + 1
      counts.set(colour, count)
      if (count > most) {
        most = count
        background = colour
      }
    }
  }
  return background
}

/** The connected shapes of ink in a rect that is inside the image. */
function shapesIn(image: Image, rect: PixelRect): Shape[] {
  const { width, height } = rect
  const background = backgroundOf(image, rect)
  const red = background >> 16
  const green = (background >> 8) & 0xff
  const blue = background & 0xff
  const contrast = new Uint8Array(width * height)
  let strongest = 0
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const at = ((y + rect.y) * image.width + x + rect.x) * 4
      const most = Math.max(
        Math.abs((image.data[at] ?? 0) - red),
        Math.abs((image.data[at + 1] ?? 0) - green),
        Math.abs((image.data[at + 2] ?? 0) - blue),
      )
      contrast[y * width + x] = most
      strongest = Math.max(strongest, most)
    }
  }
  if (strongest < MIN_CONTRAST) return []

  const limit = strongest * INK_SHARE
  const isInk = (at: number) => (contrast[at] ?? 0) > limit
  const seen = new Uint8Array(width * height)
  const shapes: Shape[] = []
  for (let first = 0; first < seen.length; first += 1) {
    if (seen[first] || !isInk(first)) continue
    seen[first] = 1
    const open = [first]
    let [left, right, top, bottom, ink] = [width, 0, height, 0, 0]
    for (let at = open.pop(); at !== undefined; at = open.pop()) {
      const x = at % width
      const y = (at - x) / width
      ink += 1
      left = Math.min(left, x)
      right = Math.max(right, x)
      top = Math.min(top, y)
      bottom = Math.max(bottom, y)
      for (
        let ny = Math.max(0, y - 1);
        ny <= Math.min(height - 1, y + 1);
        ny += 1
      ) {
        for (
          let nx = Math.max(0, x - 1);
          nx <= Math.min(width - 1, x + 1);
          nx += 1
        ) {
          const next = ny * width + nx
          if (seen[next] || !isInk(next)) continue
          seen[next] = 1
          open.push(next)
        }
      }
    }
    shapes.push({
      x: left + rect.x,
      y: top + rect.y,
      width: right - left + 1,
      height: bottom - top + 1,
      ink,
    })
  }
  return shapes
}

/** Equal but for the soft edge of a glyph: one px, or `slack` when it's more. */
function near(a: number, b: number, slack: number): boolean {
  return Math.abs(a - b) <= Math.max(1, slack)
}

const endOf = ({ x, width }: PixelRect) => x + width
const bottomOf = ({ y, height }: PixelRect) => y + height
const middleOf = ({ x, width }: PixelRect) => x + width / 2

function isSameDot(a: Shape, b: Shape): boolean {
  return (
    near(a.y, b.y, 0.15 * a.height) &&
    near(bottomOf(a), bottomOf(b), 0.15 * a.height) &&
    near(a.width, b.width, 0.2 * a.width)
  )
}

/**
 * The places in `rect` where the screenshot shows a "…", in px: three equal
 * dots in a row, at equal steps, on the line of a glyph beside them. A menu
 * icon and the dots of a pager have no glyph beside them on that line, and
 * dotted leaders have more dots. One dot more can be the full stop of the text
 * before the "…".
 */
export function ellipsesIn(
  image: Image,
  rect: PixelRect,
  scale: number,
): PixelRect[] {
  const x = Math.max(0, rect.x)
  const y = Math.max(0, rect.y)
  const width = Math.min(image.width, endOf(rect)) - x
  const height = Math.min(image.height, bottomOf(rect)) - y
  if (width < 3 || height < 3) return []

  const shapes = shapesIn(image, { x, y, width, height })
  const dots = shapes.filter(
    (shape) =>
      shape.width >= MIN_DOT * scale &&
      shape.width <= MAX_DOT * scale &&
      near(shape.width, shape.height, 0.25 * shape.width) &&
      shape.ink >= 0.6 * shape.width * shape.height,
  )

  return dots.flatMap((first) =>
    dots.flatMap((second): PixelRect[] => {
      const step = middleOf(second) - middleOf(first)
      if (
        step < MIN_STEP * first.width ||
        step > MAX_STEP * first.width ||
        !isSameDot(first, second)
      ) {
        return []
      }
      const dotAt = (steps: number) =>
        dots.find(
          (dot) =>
            isSameDot(first, dot) &&
            near(middleOf(dot), middleOf(first) + steps * step, 0.12 * step),
        )
      const third = dotAt(2)
      if (!third || dotAt(3) || (dotAt(-1) && dotAt(-2))) return []

      const own = [first, second, third]
      // Not the border of a card, whose bounds go around the dots.
      const isBetween = shapes.some(
        (shape) =>
          !own.includes(shape) &&
          shape.x >= first.x &&
          endOf(shape) <= endOf(third) &&
          shape.y < bottomOf(first) &&
          bottomOf(shape) > first.y - 2 * first.height,
      )
      const isOnLine = shapes.some((glyph) => {
        const before = first.x - endOf(glyph)
        const after = glyph.x - endOf(third)
        return (
          glyph.height >= 2.5 * first.height &&
          glyph.y < first.y &&
          near(bottomOf(glyph), bottomOf(first), 0.35 * glyph.height) &&
          ((before >= -1 && before <= 2.5 * step) ||
            (after >= -1 && after <= 2.5 * step))
        )
      })
      return isOnLine && !isBetween
        ? [
            {
              x: first.x,
              y: first.y,
              width: endOf(third) - first.x,
              height: first.height,
            },
          ]
        : []
    }),
  )
}
