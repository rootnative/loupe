import { decodePng, encodePng } from '../core/png'

/**
 * A screenshot with a "…" painted over the text at `left`, `top` to `right`,
 * `bottom`, in px: a glyph, then three dots on its line.
 */
export function withCutText(
  png: Buffer,
  [left, top, right, bottom]: readonly [number, number, number, number],
): Buffer {
  const image = decodePng(png)
  const fill = (
    x: number,
    y: number,
    width: number,
    height: number,
    colour: number,
  ) => {
    for (let row = y; row < y + height; row += 1) {
      const start = (row * image.width + x) * 4
      for (let at = start; at < start + width * 4; at += 4) {
        image.data.set([colour, colour, colour, 255], at)
      }
    }
  }
  fill(left, top, right - left, bottom - top, 255)
  const baseline = bottom - 10
  fill(left + 10, baseline - 28, 16, 28, 0)
  for (const step of [0, 1, 2]) {
    fill(left + 32 + step * 12, baseline - 5, 5, 5, 0)
  }
  return encodePng(image)
}
