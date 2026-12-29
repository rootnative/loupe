import { describe, expect, it } from 'vitest'
import { recordedIos } from '../testing/fixtures'
import { type CheckedScreen, checkTruncated } from './check'
import { ellipsesIn } from './ellipsis'
import { decodePng, type Image, type PixelRect } from './png'
import { type UiNode } from './ui'

const WHITE = [255, 255, 255]
const BLACK = [0, 0, 0]

/** An image with each box in the ink colour. */
function draw(boxes: readonly PixelRect[], ink = BLACK, paper = WHITE): Image {
  const width = 80
  const height = 24
  const data = new Uint8Array(width * height * 4)
  for (let at = 0; at < data.length; at += 4) data.set([...paper, 255], at)
  for (const box of boxes) {
    for (let y = box.y; y < box.y + box.height; y += 1) {
      for (let x = box.x; x < box.x + box.width; x += 1) {
        data.set([...ink, 255], (y * width + x) * 4)
      }
    }
  }
  return { width, height, data }
}

const BASELINE = 18
/** A glyph of 7 × 12 px on the baseline. */
const glyph = (x: number): PixelRect => ({
  x,
  y: BASELINE - 12,
  width: 7,
  height: 12,
})
const dot = (x: number, y = BASELINE - 2): PixelRect => ({
  x,
  y,
  width: 2,
  height: 2,
})
const DOTS = [dot(30), dot(35), dot(40)]

const found = (image: Image) =>
  ellipsesIn(image, { x: 0, y: 0, width: 80, height: 24 }, 1)

describe('ellipsesIn', () => {
  it.each([
    ['after a glyph', [glyph(20), ...DOTS]],
    ['before a glyph, as in RTL', [...DOTS, glyph(45)]],
    ['after a full stop', [glyph(15), dot(25), ...DOTS]],
  ])('finds the dots %s', (_, boxes) => {
    expect(found(draw(boxes))).toEqual([{ x: 30, y: 16, width: 12, height: 2 }])
  })

  it('finds them inside the border of a card', () => {
    const border = [
      { x: 0, y: 0, width: 80, height: 1 },
      { x: 0, y: 23, width: 80, height: 1 },
      { x: 0, y: 0, width: 1, height: 24 },
      { x: 79, y: 0, width: 1, height: 24 },
    ]

    expect(found(draw([...border, glyph(20), ...DOTS]))).toHaveLength(1)
  })

  it('finds dots that are close together, as in a bold text', () => {
    const large = (x: number) => ({ x, y: BASELINE - 6, width: 6, height: 6 })
    const tall = { x: 18, y: BASELINE - 16, width: 10, height: 16 }

    expect(found(draw([tall, large(30), large(38), large(46)]))).toHaveLength(1)
  })

  it('finds them in light text on a dark background, and in grey text', () => {
    const boxes = [glyph(20), ...DOTS]

    expect(found(draw(boxes, WHITE, [20, 18, 24]))).toHaveLength(1)
    expect(found(draw(boxes, [190, 190, 190]))).toHaveLength(1)
  })

  it.each([
    ['two dots', [glyph(20), dot(30), dot(35)]],
    ['no glyph beside them, as in a menu icon', DOTS],
    [
      'the middle of the line, as in a list of words',
      [glyph(20), dot(30, 11), dot(35, 11), dot(40, 11)],
    ],
    [
      'more dots, as in a table of contents',
      [glyph(5), ...[15, 20, 25, 30, 35, 40].map((x) => dot(x)), glyph(50)],
    ],
    [
      'digits between the dots, as in a version',
      [10, 20, 30, 40].flatMap((x) => [{ ...glyph(x), width: 5 }, dot(x + 6)]),
    ],
    ['uneven steps', [glyph(20), dot(30), dot(34), dot(42)]],
    ['no text at all', []],
  ])('finds nothing for %s', (_, boxes) => {
    expect(found(draw(boxes))).toEqual([])
  })
})

/** Two cards of a recorded page, at 3 px per pt: the texts are cut, the titles aren't. */
const CARDS = decodePng(recordedIos('intel/cut-text/cards.png'))
const FILLED = 'Filled, outlined, tonal, elevated, and text buttons'

describe('checkTruncated', () => {
  const text = (words: string, x: number, y: number, height: number) => ({
    type: 'staticText',
    text: words,
    frame: { x, y, width: 125, height },
  })
  const screenOf = (nodes: UiNode[], image?: Image): CheckedScreen => ({
    platform: 'ios',
    display: {
      orientation: 'portrait',
      size: { width: CARDS.width / 3, height: CARDS.height / 3 },
      pixels: { width: CARDS.width, height: CARDS.height },
      scale: 3,
    },
    nodes,
    insets: { safeArea: { top: 0, right: 0, bottom: 0, left: 0 } },
    image,
  })
  const cards = [
    {
      type: 'button',
      label: 'Button',
      clickable: true as const,
      frame: { x: 0, y: 0, width: 153, height: 63 },
      children: [text('Button', 11, 0, 21), text(FILLED, 11, 25.33, 32.33)],
    },
    text('ButtonGroup', 186.67, 0, 21),
    text('Standard and connected button groups', 186.67, 25.33, 32.33),
  ]

  it('gives a finding for each cut text, when the caller names the rule', () => {
    const result = checkTruncated(screenOf(cards, CARDS), {
      failTruncated: true,
    })

    expect(result).toMatchObject({ passed: false, checked: 4 })
    expect(result.warnings).toBeUndefined()
    expect(result.findings.map(({ element }) => element.text)).toEqual([
      FILLED,
      'Standard and connected button groups',
    ])
    expect(result.findings[0]).toMatchObject({
      message: `"${FILLED}" is cut: the screen shows it with a "…" at (123, 52.33).`,
      details: { x: 123, y: 52.33 },
    })
  })

  it('gives one warning and passes by default', () => {
    const result = checkTruncated(screenOf(cards, CARDS))

    expect(result).toMatchObject({ passed: true, findings: [] })
    expect(result.warnings).toEqual([
      expect.stringMatching(
        /^The screen cuts 2 texts with a "…": "Filled, .+ at \(123, 52\.33\); "Standard .+ To make it one, name truncated in rules\.$/,
      ),
    ])
  })

  it('names the text of a card, not the button that lies beside it in the tree', () => {
    const [button, ...others] = cards
    const { children, ...alone } = button as UiNode
    const result = checkTruncated(
      screenOf([alone, ...(children ?? []), ...others], CARDS),
      { failTruncated: true },
    )

    expect(result.findings.map(({ element }) => element.text)).toEqual([
      FILLED,
      'Standard and connected button groups',
    ])
  })

  it('gives no finding for a card whose text has the dots itself', () => {
    const [button] = cards
    const { children: _, ...alone } = button as UiNode

    expect(
      checkTruncated(
        screenOf([alone, text('Loading…', 11, 25.33, 32.33)], CARDS),
        { failTruncated: true },
      ).findings,
    ).toEqual([])
  })

  it.each([
    ['has the dots itself', text('Loading…', 11, 25.33, 32.33)],
    [
      'is a picture',
      { ...text('', 11, 25.33, 32.33), type: 'image', label: 'Map' },
    ],
  ])('leaves out an element that %s', (_, node) => {
    expect(checkTruncated(screenOf([node], CARDS))).toEqual({
      rule: 'truncated',
      passed: true,
      checked: 0,
      findings: [],
    })
  })

  it("doesn't run with no screenshot", () => {
    expect(checkTruncated(screenOf(cards))).toMatchObject({
      passed: false,
      ran: false,
    })
  })
})
