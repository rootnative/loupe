import { LoupeError } from './errors'
import {
  cropImage,
  decodePng,
  encodePng,
  type Image,
  type PixelRect,
  PngError,
  scaleDown,
} from './png'
import { type DisplayState } from './display'
import { type Rect, rectFromPixels, round2, type Size } from './units'
import { webPageOf, type WebScreen } from './web'

/** The screen as a driver gives it: an upright PNG, and its display. */
export interface Capture {
  png: Buffer
  /** The size of the PNG, from its header. */
  pixels: Size
  /** Read just before the capture. */
  display: DisplayState
}

/** A crop as the CLI takes it: x,y,width,height in dp. */
export const CROP_PATTERN = /^\d+(\.\d+)?(,\d+(\.\d+)?){3}$/

export function parseCrop(text: string): Rect {
  const [x = 0, y = 0, width = 0, height = 0] = text.split(',').map(Number)
  return { x, y, width, height }
}

/**
 * Decodes a PNG that a capture tool gave. A PNG that loupe can't read gives
 * `unsupported` or `tool_failed`.
 */
export function decodeCapture(png: Buffer): Image {
  try {
    return decodePng(png)
  } catch (error) {
    if (!(error instanceof PngError)) throw error
    throw new LoupeError(
      error.kind === 'unsupported' ? 'unsupported' : 'tool_failed',
      `loupe can't read the screenshot. ${error.message}`,
    )
  }
}

export interface ShotChange {
  /** In dp of the current orientation. */
  crop?: Rect
  /** More than 0, at most 1. */
  scale?: number
}

export interface ChangedShot {
  png: Buffer
  /** The size of the new PNG, in px. */
  image: Size
  /** The part of the screen in the new PNG, in dp, inside the screen. */
  crop?: Rect
}

function clamp(value: number, max: number): number {
  return Math.min(Math.max(value, 0), max)
}

/**
 * The part of an upright screenshot that a rect in dp covers, snapped to
 * whole pixels, with the part outside the screen left out. Null when no
 * part is on the screen.
 */
export function pixelPart(
  rect: Rect,
  image: Size,
  displayScale: number,
): PixelRect | null {
  const px = (dp: number, max: number) =>
    clamp(Math.round(dp * displayScale), max)
  const x = px(rect.x, image.width)
  const y = px(rect.y, image.height)
  const width = px(rect.x + rect.width, image.width) - x
  const height = px(rect.y + rect.height, image.height) - y
  return width > 0 && height > 0 ? { x, y, width, height } : null
}

/**
 * Throws `not_idle` when a screenshot hasn't the size of the screen that
 * the tree before it had: the screen turned between the two.
 */
export function requireSameScreen(tree: Size, shot: Size): void {
  if (shot.width === tree.width && shot.height === tree.height) return
  throw new LoupeError(
    'not_idle',
    `The screen turned between the tree and the screenshot (${tree.width} × ${tree.height} px, then ${shot.width} × ${shot.height} px). Wait until it's still, then try again.`,
  )
}

/**
 * Crops and scales down an upright screenshot. The crop snaps to whole
 * pixels, and the part outside the screen is left out; a crop with no part
 * on the screen gives `invalid_input`.
 */
export function changeShot(
  png: Buffer,
  displayScale: number,
  { crop, scale }: ShotChange,
): ChangedShot {
  let image = decodeCapture(png)
  let used: Rect | undefined

  if (crop) {
    const rect = pixelPart(crop, image, displayScale)
    if (!rect) {
      const screen = `${round2(image.width / displayScale)} × ${round2(image.height / displayScale)} dp`
      throw new LoupeError(
        'invalid_input',
        `The crop ${crop.x},${crop.y},${crop.width},${crop.height} has no part on the screen, which is ${screen}.`,
      )
    }
    image = cropImage(image, rect)
    used = rectFromPixels(rect, displayScale)
  }
  if (scale !== undefined) image = scaleDown(image, scale)

  return {
    png: encodePng(image),
    image: { width: image.width, height: image.height },
    crop: used,
  }
}

/**
 * A screenshot of a web target cut to its page, so the file shows no
 * browser bar, no address and no other tab. The screenshot of an app,
 * or of a page that loupe can't find, stays whole.
 */
export function cropToPage(png: Buffer, screen: WebScreen): Buffer {
  const page = webPageOf(screen, [])?.page
  if (!page) return png
  return changeShot(png, screen.display.scale, { crop: page }).png
}
