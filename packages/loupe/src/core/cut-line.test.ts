import { describe, expect, it } from 'vitest'
import { type CheckedScreen, checkTruncated } from './check'
import { cutEdgesIn, inkLinesIn } from './cut-line'
import { type Image, type PixelRect } from './png'
import { type UiNode } from './ui'

const WHITE = [255, 255, 255]
const BLACK = [0, 0, 0]
const WIDTH = 120
const HEIGHT = 80

/** An image with each box in its colour, the last one on top. */
function draw(boxes: readonly (PixelRect & { colour?: number[] })[]): Image {
  const data = new Uint8Array(WIDTH * HEIGHT * 4)
  for (let at = 0; at < data.length; at += 4) data.set([...WHITE, 255], at)
  for (const { x, y, width, height, colour = BLACK } of boxes) {
    for (let row = y; row < y + height; row += 1) {
      for (let column = x; column < x + width; column += 1) {
        data.set([...colour, 255], (row * WIDTH + column) * 4)
      }
    }
  }
  return { width: WIDTH, height: HEIGHT, data }
}

/** Five glyphs of 8 px, 8 px apart, from row `top` to row `bottom`. */
const glyphs = (top: number, bottom: number): PixelRect[] =>
  [20, 36, 52, 68, 84].map((x) => ({
    x,
    y: top,
    width: 8,
    height: bottom - top,
  }))

const BOX: PixelRect = { x: 10, y: 20, width: 100, height: 30 }

describe('cutEdgesIn', () => {
  it('finds no cut in a line with rows of no ink above and below it', () => {
    expect(cutEdgesIn(draw(glyphs(26, 44)), BOX)).toEqual([])
  })

  it('finds the edge where the ink stops at the last row of the box', () => {
    expect(cutEdgesIn(draw(glyphs(26, 50)), BOX)).toEqual(['bottom'])
    expect(cutEdgesIn(draw(glyphs(20, 44)), BOX)).toEqual(['top'])
    expect(cutEdgesIn(draw(glyphs(20, 50)), BOX)).toEqual(['top', 'bottom'])
  })

  it('finds no cut when the ink goes on past the edge', () => {
    expect(cutEdgesIn(draw(glyphs(26, 60)), BOX)).toEqual([])
    expect(cutEdgesIn(draw(glyphs(10, 44)), BOX)).toEqual([])
  })

  it('finds no cut in a border, which fills the row', () => {
    const border = { x: 10, y: 49, width: 100, height: 1 }

    expect(cutEdgesIn(draw([...glyphs(26, 44), border]), BOX)).toEqual([])
  })

  it('finds no cut in one px of ink, the soft edge of a glyph', () => {
    const speck = { x: 30, y: 49, width: 1, height: 1 }

    expect(cutEdgesIn(draw([...glyphs(26, 44), speck]), BOX)).toEqual([])
  })

  it('finds a cut on a surface of another colour than the page', () => {
    const card = { ...BOX, colour: [0x1d, 0x1d, 0x1f] }
    const light = glyphs(26, 50).map((glyph) => ({ ...glyph, colour: WHITE }))

    expect(cutEdgesIn(draw([card, ...light]), BOX)).toEqual(['bottom'])
  })

  it('takes a text at the end of the image as cut there', () => {
    const last = { x: 10, y: 50, width: 100, height: 30 }

    expect(cutEdgesIn(draw(glyphs(56, 80)), last)).toEqual(['bottom'])
  })
})

describe('inkLinesIn', () => {
  const TALL: PixelRect = { x: 10, y: 10, width: 100, height: 60 }

  it('counts one line, and two lines with rows of no ink between them', () => {
    expect(inkLinesIn(draw(glyphs(16, 34)), TALL)).toBe(1)
    expect(inkLinesIn(draw([...glyphs(16, 34), ...glyphs(42, 60)]), TALL)).toBe(
      2,
    )
  })

  it('counts one line for a short second line, such as one digit', () => {
    const digit = { x: 20, y: 42, width: 8, height: 18 }

    expect(inkLinesIn(draw([...glyphs(16, 34), digit]), TALL)).toBe(2)
  })

  it('leaves out a low band of ink, such as the dot of an "i"', () => {
    const dot = { x: 20, y: 12, width: 3, height: 3 }

    expect(inkLinesIn(draw([dot, ...glyphs(18, 36)]), TALL)).toBe(1)
  })

  it('counts no line in a box with no ink', () => {
    expect(inkLinesIn(draw([]), TALL)).toBe(0)
  })
})

describe('checkTruncated, a line that the screen cuts', () => {
  const text = (frame: PixelRect, extra: Partial<UiNode> = {}): UiNode => ({
    type: 'staticText',
    text: 'Trade plan',
    frame,
    ...extra,
  })
  const screenOf = (
    nodes: UiNode[],
    image: Image,
    extra: Partial<CheckedScreen> = {},
  ): CheckedScreen => ({
    platform: 'ios',
    display: {
      orientation: 'portrait',
      size: { width: WIDTH, height: HEIGHT },
      pixels: { width: WIDTH, height: HEIGHT },
      scale: 1,
    },
    nodes,
    insets: { safeArea: { top: 0, right: 0, bottom: 0, left: 0 } },
    image,
    ...extra,
  })
  const page = (children: UiNode[]): UiNode => ({
    type: 'other',
    frame: { x: 0, y: 0, width: WIDTH, height: HEIGHT },
    children,
  })
  const named = { failTruncated: true }

  it('gives a finding for a text whose own box cuts its line', () => {
    const result = checkTruncated(
      screenOf([page([text(BOX)])], draw(glyphs(26, 50))),
      named,
    )

    expect(result.passed).toBe(false)
    expect(result.findings).toEqual([
      {
        element: expect.objectContaining({ text: 'Trade plan' }),
        message:
          '"Trade plan" is cut at the bottom of a line, at y 50: its own box is lower than the line, or a view around it clips it.',
        details: { y: 50 },
      },
    ])
  })

  it('gives a finding for a text that the view around it clips', () => {
    const tall = text({ x: 10, y: 20, width: 100, height: 40 })
    const clip: UiNode = { type: 'other', frame: BOX, children: [tall] }

    expect(
      checkTruncated(screenOf([page([clip])], draw(glyphs(26, 50))), named)
        .findings,
    ).toMatchObject([{ details: { y: 50 } }])
  })

  it('passes a text that runs out of a view which does not clip it', () => {
    const tall = text({ x: 10, y: 20, width: 100, height: 40 })
    const open: UiNode = { type: 'other', frame: BOX, children: [tall] }

    expect(
      checkTruncated(screenOf([page([open])], draw(glyphs(26, 56))), named),
    ).toMatchObject({ passed: true, checked: 1, findings: [] })
  })

  it('gives a warning, and passes, when the caller does not name the rule', () => {
    const result = checkTruncated(
      screenOf([page([text(BOX)])], draw(glyphs(26, 50))),
    )

    expect(result).toMatchObject({ passed: true, findings: [] })
    expect(result.warnings).toEqual([
      'The screen cuts a text at the top or the bottom of a line: "Trade plan" at the bottom (y 50). The box of the text is lower than its line, or a view around it clips it. It\'s no finding by default. To make it one, name truncated in rules.',
    ])
  })

  it('leaves out a text that its scroll view shows only in part', () => {
    const list: UiNode = {
      type: 'scrollView',
      scrollable: true,
      frame: { x: 0, y: 0, width: WIDTH, height: 50 },
      children: [text({ x: 10, y: 30, width: 100, height: 30 })],
    }

    expect(
      checkTruncated(screenOf([page([list])], draw(glyphs(36, 50))), named)
        .findings,
    ).toEqual([])
  })

  it('leaves out a text that an element with a name covers', () => {
    const bar: UiNode = {
      type: 'other',
      label: 'Bar',
      frame: { x: 0, y: 40, width: WIDTH, height: 40 },
    }
    const image = draw([...glyphs(26, 40)])

    expect(
      checkTruncated(screenOf([page([text(BOX), bar])], image), named).findings,
    ).toEqual([])
  })

  it('keeps a text on a card that comes before it in the tree and holds it', () => {
    // Fabric puts a view's children beside it in the Android tree.
    const card: UiNode = {
      type: 'android.view.ViewGroup',
      label: 'Plan',
      clickable: true,
      frame: { x: 0, y: 10, width: WIDTH, height: 60 },
    }
    const image = draw(glyphs(26, 50))

    expect(
      checkTruncated(screenOf([page([card, text(BOX)])], image), named)
        .findings,
    ).toHaveLength(1)
  })

  it('leaves out a text under a sticky header that comes before it in the tree', () => {
    const chip: UiNode = {
      type: 'other',
      label: 'All',
      frame: { x: 10, y: 40, width: 40, height: 30 },
    }
    const image = draw(glyphs(26, 40))

    expect(
      checkTruncated(screenOf([page([chip, text(BOX)])], image), named)
        .findings,
    ).toEqual([])
  })

  it("leaves Expo Go's own overlay out of what can cover a text", () => {
    const tools: UiNode = {
      type: 'm03',
      frame: { x: 0, y: 0, width: WIDTH, height: HEIGHT },
      children: [
        {
          type: 'android.widget.ImageView',
          label: 'Tools',
          frame: { x: 90, y: 20, width: 20, height: 20 },
        },
      ],
    }
    const result = checkTruncated(
      screenOf(
        [
          tools,
          {
            ...page([text(BOX, { type: 'android.widget.TextView' })]),
            type: 'android.widget.FrameLayout',
          },
        ],
        draw(glyphs(26, 50)),
        { platform: 'android', app: 'host.exp.exponent' },
      ),
      named,
    )

    expect(result.findings).toHaveLength(1)
  })

  it('leaves out a web page, where a text has the frame of its glyphs', () => {
    expect(
      checkTruncated(
        screenOf([page([text(BOX)])], draw(glyphs(20, 50)), {
          app: 'com.apple.mobilesafari',
        }),
        named,
      ).findings,
    ).toEqual([])
  })

  describe('a text with no space on two lines', () => {
    const TALL: PixelRect = { x: 10, y: 10, width: 100, height: 60 }
    const twoLines = draw([
      ...glyphs(16, 34),
      { x: 20, y: 42, width: 8, height: 18 },
    ])
    const figure = (words: string) => page([text(TALL, { text: words })])

    it('gives a finding for a figure that breaks before its last digit', () => {
      const result = checkTruncated(
        screenOf([figure('₹1,23,456.70')], twoLines),
        named,
      )

      expect(result.passed).toBe(false)
      expect(result.findings).toEqual([
        {
          element: expect.objectContaining({ text: '₹1,23,456.70' }),
          message:
            '"₹1,23,456.70" has no space in it, and the screen breaks it into 2 lines: it reads as 2 texts.',
          details: { lines: 2 },
        },
      ])
    })

    it('gives a warning, and passes, when the caller does not name the rule', () => {
      const result = checkTruncated(
        screenOf([figure('₹1,23,456.70')], twoLines),
      )

      expect(result).toMatchObject({ passed: true, findings: [] })
      expect(result.warnings).toEqual([
        'The screen breaks a text with no space into two lines or more: "₹1,23,456.70" (2 lines). A figure or a word then reads as two. A long word can break on purpose, so it\'s no finding by default. To make it one, name truncated in rules.',
      ])
    })

    it('passes a text with a space on two lines, and a figure on one line', () => {
      expect(
        checkTruncated(screenOf([figure('Trade plan')], twoLines), named)
          .findings,
      ).toEqual([])
      expect(
        checkTruncated(
          screenOf([figure('₹1,23,456.70')], draw(glyphs(16, 34))),
          named,
        ).findings,
      ).toEqual([])
    })
  })
})
