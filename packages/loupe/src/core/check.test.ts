import { describe, expect, it } from 'vitest'
import {
  checkCentred,
  checkInset,
  checkMirrored,
  checkOverflow,
  type CheckedScreen,
  checkTouchTarget,
  describeResults,
  EMPTY_SCREEN_WARNING,
  HIT_SLOPS_CUT_WARNING,
  LINKS_CUT_WARNING,
  NO_HIT_SLOPS_WARNING,
  NO_LINK_BOXES_WARNING,
  NO_PAIR_WARNING,
  NO_PRESSABLES_WARNING,
  PRESSABLES_CUT_WARNING,
  isEmptyScreen,
  isOverlay,
  type RuleResult,
  rulesOf,
  type ScreenTree,
  TURNED_CUT_WARNING,
  verdictOf,
} from './check'
import { type Image } from './png'
import { type UiNode } from './ui'

const SIZE = { width: 900, height: 400 }

/** A screen in landscape: bars of 24 dp, and a cutout 50 dp wide on the left. */
function screen(nodes: UiNode[], app = 'com.example.app'): CheckedScreen {
  const safeArea = { top: 24, right: 0, bottom: 24, left: 50 }
  return {
    platform: 'android',
    display: {
      orientation: 'landscape-left',
      size: SIZE,
      pixels: { width: 1800, height: 800 },
      scale: 2,
    },
    app,
    nodes,
    insets: {
      safeArea,
      cutoutRects: [{ x: 0, y: 300, width: 50, height: 60 }],
    },
  }
}

function node(
  frame: [number, number, number, number],
  extra: Partial<UiNode> = {},
): UiNode {
  const [x, y, width, height] = frame
  return {
    type: 'android.widget.TextView',
    frame: { x, y, width, height },
    ...extra,
  }
}

/** A full-screen root, as uiautomator gives one. */
function root(children: UiNode[], type = 'android.widget.FrameLayout'): UiNode {
  return node([0, 0, SIZE.width, SIZE.height], { type, children })
}

describe('rulesOf', () => {
  it('gives each rule by default, and a comma list in order, once each', () => {
    expect(rulesOf(undefined)).toEqual([
      'inset',
      'overflow',
      'centred',
      'touch-target',
      'mirrored',
      'truncated',
    ])
    expect(rulesOf('touch-target, inset,inset')).toEqual([
      'touch-target',
      'inset',
    ])
  })

  it('refuses a name that is not a rule', () => {
    expect(() => rulesOf('inset,centered')).toThrow(
      expect.objectContaining({
        code: 'invalid_input',
        message: expect.stringContaining('"centered" isn\'t a rule'),
      }),
    )
  })
})

describe('checkInset', () => {
  it('finds a label that reaches into an inset, with the numbers', () => {
    const result = checkInset(
      screen([root([node([10, 10, 100, 20], { text: 'Title' })])]),
    )

    expect(result).toMatchObject({ rule: 'inset', passed: false, checked: 1 })
    expect(result.findings).toEqual([
      {
        element: expect.objectContaining({ text: 'Title' }),
        message:
          '"Title" reaches 14 dp into the top inset and 40 dp into the left inset.',
        details: { top: 14, left: 40 },
      },
    ])
  })

  it('says when the element is over the cutout', () => {
    const [finding] = checkInset(
      screen([root([node([10, 320, 100, 20], { label: 'Menu' })])]),
    ).findings

    expect(finding?.message).toMatch(/, over the cutout\.$/)
    expect(finding?.details.cutout).toBe(1)
  })

  it('looks only at elements with text, a label or a touch, on the screen', () => {
    const result = checkInset(
      screen([
        root([
          node([0, 0, 900, 400], { type: 'android.view.ViewGroup' }),
          node([0, 0, 0, 0], { text: 'API 30 gives no size past its cut' }),
          node([10, 10, 30, -20], { text: 'Upside down' }),
          node([60, 30, 100, 20], { text: 'Inside' }),
        ]),
      ]),
    )

    expect(result).toMatchObject({ passed: true, checked: 1 })
  })

  it('skips the edges along the axis of a scroll view, and checks the other axis', () => {
    const list = node([0, 0, 900, 400], {
      type: 'android.widget.ScrollView',
      scrollable: true,
      children: [
        node([60, 390, 100, 20], { text: 'Under the gesture bar' }),
        node([10, 100, 100, 20], { text: 'Under the cutout side' }),
      ],
    })
    const carousel = node([60, 100, 840, 100], {
      type: 'android.widget.HorizontalScrollView',
      scrollable: true,
      children: [node([10, 100, 100, 20], { text: 'Card' })],
    })

    const result = checkInset(screen([root([list, carousel])]))

    expect(result.findings.map((finding) => finding.message)).toEqual([
      '"Under the cutout side" reaches 40 dp into the left inset.',
    ])
  })

  it('counts the bottom edge of a scroll view that shows the end of its content', () => {
    // Buttons at the end of a page rest in the bottom inset, and the page
    // can't scroll them out of it.
    const page = (scrolledToEnd?: true) =>
      node([0, 0, 900, 400], {
        type: 'android.widget.ScrollView',
        scrollable: true,
        ...(scrolledToEnd ? { scrolledToEnd } : {}),
        children: [
          node([100, 366, 48, 40], { label: 'Zoom in', clickable: true }),
        ],
      })

    expect(checkInset(screen([root([page()])])).passed).toBe(true)
    expect(
      checkInset(screen([root([page(true)])])).findings.map(
        ({ message }) => message,
      ),
    ).toEqual([
      expect.stringMatching(
        /^label "Zoom in" reaches [\d.]+ dp into the bottom inset/,
      ),
    ])
  })

  it("leaves out Expo Go's own overlay, and only in Expo Go", () => {
    const overlay = node([0, 0, 100, 100], {
      type: 'c23',
      children: [node([10, 10, 30, 30], { label: 'Tools' })],
    })

    expect(
      checkInset(screen([root([overlay])], 'host.exp.exponent')),
    ).toMatchObject({ passed: true, checked: 0 })
    expect(checkInset(screen([root([overlay])]))).toMatchObject({
      passed: false,
      checked: 1,
    })
  })

  it('takes half a pixel as rounding', () => {
    expect(
      checkInset(
        screen([root([node([49.8, 23.8, 100, 20], { text: 'Edge' })])]),
      ).passed,
    ).toBe(true)
  })

  it('leaves out an overlay that covers the screen, and checks what it holds', () => {
    const scrim = node([0, 0, 900, 400], {
      type: 'android.widget.Button',
      label: 'Close sheet',
      clickable: true,
      children: [
        node([60, 100, 200, 20], { text: 'Sheet title' }),
        node([10, 200, 100, 20], { text: 'Under the cutout side' }),
      ],
    })
    const bar = node([0, 0, 900, 64], { label: 'Toolbar' })

    const result = checkInset(screen([root([bar, scrim])]))

    expect(result.checked).toBe(3)
    expect(result.findings.map((finding) => finding.message)).toEqual([
      'label "Toolbar" reaches 24 dp into the top inset and 50 dp into the left inset.',
      '"Under the cutout side" reaches 40 dp into the left inset.',
    ])
  })

  describe('the panel of a modal drawer, at three edges of the screen', () => {
    const drawer = (extra: Partial<UiNode> = {}) =>
      node([0, 0, 336, 400], {
        type: 'android.view.ViewGroup',
        label: 'Menu',
        ...extra,
      })
    const item = node([62, 40, 262, 56], { label: 'Settings', clickable: true })

    it('fills the insets on purpose: only what it holds counts', () => {
      // Android can give the children of a view beside it, or in it.
      for (const nodes of [[drawer(), item], [drawer({ children: [item] })]]) {
        expect(checkInset(screen([root(nodes)]))).toMatchObject({
          passed: true,
          checked: 2,
        })
      }

      const title = node([62, 4, 100, 20], { text: 'News' })
      expect(
        checkInset(screen([root([drawer(), title, item])])).findings.map(
          ({ message }) => message,
        ),
      ).toEqual(['"News" reaches 20 dp into the top inset.'])
    })

    it('counts at an edge that it does not touch', () => {
      const panel = drawer({
        frame: { x: 0, y: 10, width: 336, height: 390 },
      })

      const [finding] = checkInset(screen([root([panel, item])])).findings
      expect(finding?.details).toMatchObject({ top: 14 })
      expect(finding?.details).not.toHaveProperty('left')
      expect(finding?.details).not.toHaveProperty('bottom')
    })

    it.each([
      ['with nothing in it', drawer(), []],
      ['that takes a touch', drawer({ clickable: true }), [item]],
      ['with a text of its own', drawer({ text: 'Menu' }), [item]],
      [
        'that holds only a copy of itself',
        drawer(),
        [node([0, 0, 336, 400], { label: 'Menu' })],
      ],
    ])('counts a view %s', (_name, view, inside) => {
      expect(checkInset(screen([root([view, ...inside])])).passed).toBe(false)
    })
  })

  it('leaves out an overlay that covers the tree where it ends short of the screen', () => {
    const scrim = node([0, 0, 860, 400], {
      label: 'Close menu',
      clickable: true,
    })

    expect(
      checkInset(
        screen([
          node([0, 0, 860, 400], {
            type: 'android.widget.FrameLayout',
            children: [scrim],
          }),
        ]),
      ),
    ).toMatchObject({ passed: true, checked: 0 })
  })
})

describe('isOverlay', () => {
  const tree = (overlay: UiNode) => screen([root([overlay])])

  it('is a node with a label or a touch that covers the screen', () => {
    const full = node([0, 0, 900, 400], { label: 'Close menu' })

    expect(isOverlay(full, tree(full))).toBe(true)
  })

  it("isn't a node that leaves an edge free, or one with nothing to read or use", () => {
    const short = node([0, 0, 900, 380], { label: 'Close menu' })
    const plain = node([0, 0, 900, 400], { type: 'android.view.ViewGroup' })

    expect(isOverlay(short, tree(short))).toBe(false)
    expect(isOverlay(plain, tree(plain))).toBe(false)
  })
})

describe('checkTouchTarget', () => {
  it('needs 44 × 44 pt on iOS, and names pt', () => {
    const result = checkTouchTarget({
      ...screen([
        root([
          node([100, 100, 30, 30], { label: 'Close', clickable: true }),
          node([200, 100, 44, 44], { label: 'Done', clickable: true }),
        ]),
      ]),
      platform: 'ios',
    })

    expect(result.findings).toEqual([
      {
        element: expect.objectContaining({ label: 'Close' }),
        message:
          'label "Close" is 30 × 30 pt; a touch target needs 44 × 44 pt.',
        details: { width: 30, height: 30, min: 44 },
      },
    ])
  })

  it('finds a touch target under 40 dp', () => {
    const result = checkTouchTarget(
      screen([
        root([node([100, 100, 24, 24], { label: 'Close', clickable: true })]),
      ]),
    )

    expect(result.findings).toEqual([
      {
        element: expect.objectContaining({ label: 'Close' }),
        message:
          'label "Close" is 24 × 24 dp; a touch target needs 48 × 48 dp.',
        details: { width: 24, height: 24, min: 48 },
      },
    ])
  })

  it('gives a warning, no finding, from 40 dp: a hitSlop can make it 48 dp', () => {
    const result = checkTouchTarget(
      screen([
        root([
          node([100, 100, 40, 40], { label: 'More', clickable: true }),
          node([200, 100, 120, 44], { label: 'Chip', clickable: true }),
        ]),
      ]),
    )

    expect(result).toMatchObject({ passed: true, checked: 2, findings: [] })
    expect(result.warnings).toEqual([
      'label "More" is 40 × 40 dp; a hitSlop of 4 dp on each side makes it 48 × 48 dp, but the tree doesn\'t show hitSlop.',
      'label "Chip" is 120 × 44 dp; a hitSlop of 2 dp on each side makes it 124 × 48 dp, but the tree doesn\'t show hitSlop.',
    ])
  })

  it('gives one warning line for the elements of one size', () => {
    const buttons = [1, 2, 3, 4, 5, 6, 7].map((index) =>
      node([index * 60, 100, 40, 40], {
        label: `Icon ${index}`,
        clickable: true,
      }),
    )
    const result = checkTouchTarget(screen([root(buttons)]))

    expect(result).toMatchObject({ passed: true, checked: 7, findings: [] })
    expect(result.warnings).toEqual([
      '7 elements are 40 × 40 dp: label "Icon 1", label "Icon 2", label "Icon 3", label "Icon 4", label "Icon 5", and 2 more. A hitSlop of 4 dp on each side makes each 48 × 48 dp, but the tree doesn\'t show hitSlop.',
    ])
  })

  it('finds a target under 40 dp on one axis, and takes a pixel as rounding at 40', () => {
    const result = checkTouchTarget(
      screen([
        root([
          node([100, 100, 48, 39], { label: 'Thin', clickable: true }),
          node([200, 100, 39.8, 48], { label: 'Rounded', clickable: true }),
        ]),
      ]),
    )

    expect(result.findings.map((finding) => finding.element.label)).toEqual([
      'Thin',
    ])
    expect(result.warnings).toHaveLength(2)
    expect(result.warnings?.[0]).toMatch(/^label "Rounded"/)
    expect(result.warnings?.[1]).toBe(NO_HIT_SLOPS_WARNING)
  })

  it('takes up to 1 px under 48 dp as rounding', () => {
    // At 2.75 px per dp, 48 dp is 132 px. Rounded edges can give 131 px.
    const base = screen([])
    const result = checkTouchTarget({
      ...screen([
        root([
          node([100, 100, 131 / 2.75, 48], { label: 'Tonal', clickable: true }),
          node([200, 100, 130 / 2.75, 48], { label: 'Short', clickable: true }),
        ]),
      ]),
      display: { ...base.display, scale: 2.75 },
    })

    expect(result).toMatchObject({ passed: true, checked: 2, findings: [] })
    expect(result.warnings).toHaveLength(1)
    expect(result.warnings?.[0]).toMatch(/^label "Short" is 47.27 × 48 dp/)
  })

  it('passes 48 dp, and an element that takes no touch', () => {
    expect(
      checkTouchTarget(
        screen([
          root([
            node([100, 100, 48, 48], { clickable: true }),
            node([200, 100, 16, 16], { label: 'Decoration' }),
          ]),
        ]),
      ),
    ).toMatchObject({ passed: true, checked: 1 })
  })

  it("doesn't trust an axis where the element touches the screen or the tree edge", () => {
    // The tree ends at 814 dp, as on API 30 in landscape.
    const short = node([0, 0, 814, 400], {
      children: [
        node([790, 100, 24, 48], { label: 'Cut by the tree', clickable: true }),
        node([100, 376, 48, 24], {
          label: 'Cut by the screen',
          clickable: true,
        }),
      ],
    })

    expect(checkTouchTarget(screen([short])).passed).toBe(true)
  })

  describe('inside a scroll view', () => {
    // A page that scrolls down to 340 dp, above a bar. uiautomator cuts the
    // button at its end to the part that shows. A carousel scrolls across.
    const page = (children: UiNode[]) =>
      node([0, 40, 900, 300], {
        type: 'android.widget.ScrollView',
        scrollable: true,
        children,
      })
    const cut = node([100, 320, 80, 20], { label: 'Send', clickable: true })
    const carousel = node([0, 150, 900, 30], {
      type: 'android.widget.HorizontalScrollView',
      scrollable: true,
      children: [
        node([0, 150, 30, 30], { label: 'First card', clickable: true }),
      ],
    })

    it("doesn't trust the axis of a scroll view whose edge the element touches", () => {
      expect(checkTouchTarget(screen([root([page([cut])])]))).toMatchObject({
        passed: true,
        checked: 1,
      })
    })

    it('still checks the other axis, and an element clear of the edge', () => {
      const small = node([300, 100, 24, 24], {
        label: 'Close',
        clickable: true,
      })
      const result = checkTouchTarget(
        screen([root([page([cut, small, carousel])])]),
      )

      expect(result.findings.map(({ element }) => element.label)).toEqual([
        'Close',
        'First card',
      ])
    })

    it('trusts each axis on iOS, whose tree gives the whole frame', () => {
      const result = checkTouchTarget({
        ...screen([root([page([cut])])]),
        platform: 'ios',
      })

      expect(result.findings.map(({ element }) => element.label)).toEqual([
        'Send',
      ])
    })
  })
})

describe('checkTouchTarget with a target in a sentence', () => {
  // A nested Text with a link at the end of a paragraph. The sizes are the
  // ones that XCUITest gave on an iPhone 16 Pro: the paragraph is a static
  // text that holds the link's words, and the link is one line high inside
  // its frame.
  const ios = (nodes: UiNode[]): CheckedScreen => ({
    ...screen([root(nodes)]),
    platform: 'ios',
  })
  const paragraph = (text: string) =>
    node([37, 133, 328, 38.33], { type: 'staticText', text })
  const link = (label: string) =>
    node([174.23, 152, 103.55, 19], { type: 'link', label, clickable: true })
  const sentence =
    'Temperatures for the summit at 1422 m. The base is warmer. Forecast from Example Weather.'

  it('gives a warning, not a finding, for a link in the frame of a text that holds its words and more', () => {
    const result = checkTouchTarget(
      ios([paragraph(sentence), link('Example Weather')]),
    )

    expect(result).toMatchObject({ passed: true, checked: 1, findings: [] })
    expect(result.warnings).toEqual([
      'label "Example Weather" is 103.55 × 19 pt, in the text "Temperatures for the summit at 1422 m. The base is warmer.…". WCAG 2.5.8 exempts a target in a sentence from the size rule, so loupe gives no finding. A target on its own needs 44 × 44 pt.',
    ])
  })

  it('finds a link that is the whole text, or that sits outside the text', () => {
    const result = checkTouchTarget(
      ios([
        paragraph('Example Weather'),
        link('Example Weather'),
        node([37, 200, 328, 38.33], { type: 'staticText', text: sentence }),
        node([37, 260, 103.55, 19], {
          type: 'link',
          label: 'Example Weather',
          clickable: true,
        }),
      ]),
    )

    expect(result.findings).toHaveLength(2)
    expect(result.warnings).toEqual([NO_HIT_SLOPS_WARNING])
  })

  it("finds a link in the frame of a text that doesn't hold its words", () => {
    const result = checkTouchTarget(
      ios([paragraph('A photo of the summit at sunrise.'), link('Share')]),
    )

    expect(result.findings.map(({ element }) => element.label)).toEqual([
      'Share',
    ])
  })

  it('finds a target whose name is only a part of a word in the text', () => {
    const result = checkTouchTarget(
      ios([
        paragraph('Elevation 1422 m, with a steep climb at the end.'),
        node([340, 152, 20, 20], {
          type: 'button',
          label: 'i',
          clickable: true,
        }),
      ]),
    )

    expect(result.findings.map(({ element }) => element.label)).toEqual(['i'])
  })

  it('gives one warning line for the targets in a sentence', () => {
    const terms = 'Read the Terms and the Privacy policy before you sign up.'
    const result = checkTouchTarget(
      screen([
        root([
          node([60, 100, 400, 40], { text: terms }),
          node([120, 110, 50, 20], { text: 'Terms', clickable: true }),
          node([230, 110, 110, 20], {
            text: 'Privacy policy',
            clickable: true,
          }),
        ]),
      ]),
    )

    expect(result).toMatchObject({ passed: true, checked: 2, findings: [] })
    expect(result.warnings).toEqual([
      '2 targets are in a sentence: "Terms", "Privacy policy". WCAG 2.5.8 exempts a target in a sentence from the size rule, so loupe gives no finding. A target on its own needs 48 × 48 dp.',
    ])
  })
})

describe('checkTouchTarget with the hitSlop that the probe gives', () => {
  const all = (size: number) => ({
    top: size,
    right: size,
    bottom: size,
    left: size,
  })
  const rect = (x: number, y: number, width: number, height: number) => ({
    x,
    y,
    width,
    height,
  })
  // A chip of 32 dp, whose press node has no label, only its text inside,
  // and a remove button of 24 dp.
  const chip = node([100, 100, 90, 32], {
    type: 'android.view.ViewGroup',
    clickable: true,
    children: [node([116, 108, 58, 16], { text: 'Filter' })],
  })
  const remove = node([300, 100, 24, 24], {
    label: 'Remove tag',
    id: 'remove-tag',
    clickable: true,
  })

  it('adds the hitSlop of a view, matched by its label, testID or text', () => {
    for (const hitSlops of [
      [
        { text: 'Filter', slop: all(8) },
        { label: 'Remove tag', slop: all(12) },
      ],
      [
        { text: 'Filter', slop: all(8) },
        { id: 'remove-tag', slop: all(12) },
      ],
    ]) {
      const result = checkTouchTarget({
        ...screen([root([chip, remove])]),
        hitSlops,
      })

      expect(result).toMatchObject({ passed: true, checked: 2, findings: [] })
      expect(result).not.toHaveProperty('warnings')
    }
  })

  it('gives a finding, not a warning, when the hitSlop is too small', () => {
    const more = node([300, 100, 40, 40], { label: 'More', clickable: true })
    const result = checkTouchTarget({
      ...screen([root([more])]),
      hitSlops: [{ label: 'More', slop: all(2) }],
    })

    expect(result.findings).toEqual([
      {
        element: expect.objectContaining({ label: 'More' }),
        message:
          'label "More" is 40 × 40 dp, 44 × 44 dp with its hitSlop; a touch target needs 48 × 48 dp.',
        details: {
          width: 40,
          height: 40,
          min: 48,
          touchWidth: 44,
          touchHeight: 44,
        },
      },
    ])
  })

  it('matches a text with the glyph of an icon font on either side', () => {
    // A button of 32 dp: an icon from an icon font, then its label. The
    // glyph is a private-use character, in the BMP or in plane 15.
    const send = node([100, 200, 84, 32], { label: 'Send', clickable: true })
    const sendText = node([100, 300, 84, 32], {
      text: '\u{f1165} Send',
      clickable: true,
    })

    for (const text of ['\u{f1165} Send', 'Send ', 'Send']) {
      const result = checkTouchTarget({
        ...screen([root([send, sendText])]),
        hitSlops: [{ text, slop: { top: 8, right: 0, bottom: 8, left: 0 } }],
      })

      expect(result).toMatchObject({ passed: true, checked: 2, findings: [] })
      expect(result).not.toHaveProperty('warnings')
    }
  })

  it("doesn't match an icon with no text to every element", () => {
    const icon = node([100, 200, 40, 40], { label: 'More', clickable: true })
    const result = checkTouchTarget({
      ...screen([root([icon])]),
      hitSlops: [{ text: '\u{f0140}', slop: all(4) }],
    })

    expect(result.warnings).toHaveLength(1)
  })

  describe('with a view that was outside the screen when the probe read it', () => {
    const control = (width: number, height: number, y = 300) =>
      node([60, y, width, height], { label: 'Sample switch', clickable: true })
    const read = (width: number, height: number) => [
      {
        label: 'Sample switch',
        slop: all(8),
        frame: rect(60, SIZE.height + 200, width, height),
      },
    ]

    it('counts its hitSlop: a scroll brought it to the screen', () => {
      expect(
        checkTouchTarget({
          ...screen([root([control(52, 32)])]),
          hitSlops: read(52, 32),
        }),
      ).toMatchObject({ passed: true, checked: 1 })
    })

    it('leaves it out at another size, as an item of a closed drawer', () => {
      expect(
        checkTouchTarget({
          ...screen([root([control(52, 32)])]),
          hitSlops: read(280, 48),
        }).findings[0]?.message,
      ).toBe(
        'label "Sample switch" is 52 × 32 dp; a touch target needs 48 × 48 dp.',
      )
    })

    it('does not compare an axis on which a scroll view cut the element', () => {
      const list = node([0, 100, SIZE.width, 250], {
        type: 'android.widget.ScrollView',
        scrollable: true,
        children: [control(32, 20, 100)],
      })

      expect(
        checkTouchTarget({
          ...screen([root([list])]),
          hitSlops: read(32, 32),
        }),
      ).toMatchObject({ passed: true, checked: 1 })
    })
  })

  it('gives a warning, not a finding, when only the largest of the hitSlops that match makes it whole', () => {
    // Two buttons with one text and no testID: loupe can't tell which view
    // of the probe is which.
    const result = checkTouchTarget({
      ...screen([root([remove])]),
      hitSlops: [
        { label: 'Remove tag', slop: all(12) },
        { label: 'Remove tag', slop: all(4) },
      ],
    })

    expect(result).toMatchObject({ passed: true, findings: [] })
    expect(result.warnings).toEqual([
      'label "Remove tag" is 24 × 24 dp. 2 views of the probe match its name, with different hitSlops: they make it 32 × 32 dp to 48 × 48 dp. loupe can\'t tell which view it is, so it gives no finding. Give each view its own testID.',
    ])
  })

  it('gives a finding with the smallest hitSlop when even the largest is too small', () => {
    const result = checkTouchTarget({
      ...screen([root([remove])]),
      hitSlops: [
        { label: 'Remove tag', slop: all(6) },
        { label: 'Remove tag', slop: all(4) },
      ],
    })

    expect(result.findings).toHaveLength(1)
    expect(result.findings[0]?.details).toMatchObject({
      touchWidth: 32,
      touchHeight: 32,
    })
    expect(result).not.toHaveProperty('warnings')
  })

  it("takes the hitSlop of the view whose frame is the element's, of views with one name", () => {
    // A split button in three sizes, each "Send" with its own hitSlop: the
    // probe gives each view's frame, so each button gets its own.
    const send = (y: number) =>
      node([16, y, 82.55, 32], { label: 'Send', clickable: true })
    const slops = [
      { label: 'Send', slop: all(8), frame: rect(16, 120, 82.55, 32) },
      { label: 'Send', slop: all(4), frame: rect(16.4, 180, 82.55, 32) },
      { label: 'Send', slop: all(4), frame: rect(16, 240, 82.55, 32) },
    ]
    const result = checkTouchTarget({
      ...screen([root([send(120), send(180), send(240)])]),
      hitSlops: slops,
    })

    expect(result).not.toHaveProperty('warnings')
    expect(result.findings.map(({ details }) => details)).toEqual([
      expect.objectContaining({ touchHeight: 40 }),
      expect.objectContaining({ touchHeight: 40 }),
    ])
    expect(result.findings.map(({ element }) => element.frame.y)).toEqual([
      180, 240,
    ])
  })

  it("takes each view with the name when no frame is the element's", () => {
    // The view measures larger than the element in the UI tree, or the
    // probe's place on the screen is off: loupe can't tell, as before.
    const result = checkTouchTarget({
      ...screen([root([remove])]),
      hitSlops: [
        { label: 'Remove tag', slop: all(12), frame: rect(300, 400, 24, 24) },
        { label: 'Remove tag', slop: all(4), frame: rect(300, 500, 24, 24) },
      ],
    })

    expect(result.findings).toEqual([])
    expect(result.warnings).toEqual([
      expect.stringContaining('2 views of the probe match its name'),
    ])
  })

  it("takes the hitSlop of the view whose frame is the element's when no name matches", () => {
    // A switch whose only name is a nativeID, which the iOS tree doesn't
    // show, and a clear button whose text is an icon glyph only.
    const toggle = node([326, 200.67, 52, 32], {
      type: 'switch',
      clickable: true,
    })
    const clear = node([326, 260.33, 36, 24], {
      type: 'button',
      clickable: true,
    })
    const result = checkTouchTarget({
      ...screen([root([toggle, clear])]),
      hitSlops: [
        { id: '1315', slop: all(8), frame: rect(326, 200.67, 52, 32) },
        { text: '\u{f0159}', slop: all(12), frame: rect(326, 260.33, 36, 24) },
      ],
    })

    expect(result).toMatchObject({ passed: true, checked: 2, findings: [] })
    expect(result).not.toHaveProperty('warnings')
  })

  it('adds the reach of the box around a text field, by its name or by its frame', () => {
    const field = (y: number, label?: string) =>
      node([40, y, 322, 24.33], { type: 'textField', label, clickable: true })
    const reach = { top: 16, right: 16, bottom: 15.67, left: 16 }
    const result = checkTouchTarget({
      ...screen([root([field(116, 'Email'), field(216), field(316, 'City')])]),
      platform: 'ios',
      hitSlops: [
        { label: 'Email', slop: reach, frame: rect(40, 116, 322, 24.33) },
        { slop: reach, frame: rect(40, 216, 322, 24.33) },
      ],
    })

    expect(result.checked).toBe(3)
    expect(result.findings.map(({ element }) => element.label)).toEqual([
      'City',
    ])
  })

  it('gives the finding of a view with no name when no frame is its own', () => {
    const toggle = node([326, 200.67, 52, 32], {
      type: 'switch',
      clickable: true,
    })
    const result = checkTouchTarget({
      ...screen([root([toggle])]),
      hitSlops: [{ id: '1315', slop: all(8), frame: rect(326, 300, 52, 32) }],
    })

    expect(result.findings.map(({ element }) => element.type)).toEqual([
      'switch',
    ])
  })

  it('takes a match by testID over a label, and a label over text', () => {
    const send = node([300, 100, 82, 32], {
      label: 'More send options',
      id: 'send-menu',
      text: 'Send',
      clickable: true,
    })

    for (const hitSlops of [
      [
        { id: 'send-menu', slop: all(8) },
        { label: 'More send options', slop: all(2) },
      ],
      [
        { label: 'More send options', slop: all(8) },
        { text: 'Send', slop: all(2) },
      ],
    ]) {
      expect(
        checkTouchTarget({ ...screen([root([send])]), hitSlops }),
      ).toMatchObject({ passed: true, findings: [] })
    }
  })

  it('warns with a finding when the probe gave no hitSlop for the screen', () => {
    // A 32 dp chip of a library sets a hitSlop of 8 dp, but the probe
    // doesn't show on the screen, so loupe can't know it.
    const chip32 = node([100, 100, 94, 32], {
      label: 'Route chip',
      clickable: true,
    })
    const withNone = checkTouchTarget(screen([root([chip32])]))
    const withEmpty = checkTouchTarget({
      ...screen([root([chip32])]),
      hitSlops: [],
    })
    const passing = checkTouchTarget(
      screen([root([node([100, 100, 48, 48], { clickable: true })])]),
    )

    expect(withNone.findings).toHaveLength(1)
    expect(withNone.warnings).toEqual([NO_HIT_SLOPS_WARNING])
    expect(withEmpty.findings).toHaveLength(1)
    expect(withEmpty).not.toHaveProperty('warnings')
    expect(passing).not.toHaveProperty('warnings')
  })

  it('keeps the warning of an element that no view matches', () => {
    const more = node([300, 100, 40, 40], { label: 'More', clickable: true })
    const result = checkTouchTarget({
      ...screen([root([more])]),
      hitSlops: [{ label: 'Other', slop: all(4) }],
    })

    expect(result).toMatchObject({ passed: true, findings: [] })
    expect(result.warnings).toHaveLength(1)
  })

  it('warns when the probe stopped at its limit and an element had no match', () => {
    const cut = (
      hitSlops: {
        text?: string
        label?: string
        slop: ReturnType<typeof all>
      }[],
    ) =>
      checkTouchTarget({
        ...screen([root([chip, remove])]),
        hitSlops,
        hitSlopsCut: true,
      })

    const missing = cut([{ text: 'Filter', slop: all(8) }])
    expect(missing.findings).toHaveLength(1)
    expect(missing.warnings).toEqual([HIT_SLOPS_CUT_WARNING])

    const matched = cut([
      { text: 'Filter', slop: all(8) },
      { label: 'Remove tag', slop: all(12) },
    ])
    expect(matched).toMatchObject({ passed: true, findings: [] })
    expect(matched).not.toHaveProperty('warnings')
  })
})

describe('checkTouchTarget with a link in Safari', () => {
  const SAFARI = 'com.apple.mobilesafari'
  // A button that renders as a link: Safari's tree gives it the frame of
  // its text, 172 × 18 pt, though its box is larger.
  const maps = node([90, 300, 172, 18], {
    type: 'link',
    label: 'Open in Maps',
    clickable: true,
  })
  const box = (width: number, height: number) => [
    { text: 'Open in Maps', width, height },
  ]

  function page(extra: Partial<CheckedScreen>, app = SAFARI): CheckedScreen {
    return {
      ...screen([root([maps])], app),
      platform: 'ios',
      hitSlops: [],
      ...extra,
    }
  }

  it('takes the size of its box from the probe, by its text or its label', () => {
    for (const links of [
      box(224.33, 48),
      [{ label: 'Open in Maps', text: 'Maps', width: 224.33, height: 48 }],
    ]) {
      const result = checkTouchTarget(page({ links }))

      expect(result).toMatchObject({ passed: true, checked: 1, findings: [] })
      expect(result).not.toHaveProperty('warnings')
    }
  })

  it('gives a 40 pt box the hitSlop warning, as an app gets', () => {
    expect(checkTouchTarget(page({ links: box(224.33, 40) }))).toMatchObject({
      passed: true,
      warnings: [
        'label "Open in Maps" is 224.33 × 40 pt; a hitSlop of 2 pt on each side makes it 228.33 × 44 pt, but the tree doesn\'t show hitSlop.',
      ],
    })
  })

  it('gives a finding with both sizes when its box is too small', () => {
    expect(checkTouchTarget(page({ links: box(224.33, 30) }))).toMatchObject({
      passed: false,
      findings: [
        {
          message:
            'label "Open in Maps" is 224.33 × 30 pt (its box; Safari gives the frame of its text, 172 × 18 pt); a touch target needs 44 × 44 pt.',
          details: { width: 224.33, height: 30, min: 44 },
        },
      ],
    })
  })

  it('keeps the finding of a link that the probe leaves out: its box is its text', () => {
    const result = checkTouchTarget(page({ links: [] }))

    expect(result.findings.map(({ message }) => message)).toEqual([
      'label "Open in Maps" is 172 × 18 pt; a touch target needs 44 × 44 pt.',
    ])
    expect(result).not.toHaveProperty('warnings')
  })

  it('warns on the finding when the probe sent no link boxes, or stopped at its limit', () => {
    expect(checkTouchTarget(page({})).warnings).toEqual([NO_LINK_BOXES_WARNING])
    expect(
      checkTouchTarget(page({ links: [], linksCut: true })).warnings,
    ).toEqual([LINKS_CUT_WARNING])
  })

  it('leaves a link of an app as its tree gives it', () => {
    const result = checkTouchTarget(
      page({ links: box(224.33, 48) }, 'com.example.app'),
    )

    expect(result.findings).toHaveLength(1)
    expect(result).not.toHaveProperty('warnings')
  })
})

describe('checkOverflow', () => {
  const row = (last: number) =>
    root([
      node([100, 50, 200, 30], { text: 'One' }),
      node([300, 50, 200, 30], { text: 'Two' }),
      node([500, 50, 200, 30], { text: 'Three' }),
      node([700, 50, last, 30], { text: 'Four' }),
    ])

  it('passes a row whose last item ends at the edge with its full size', () => {
    expect(checkOverflow(screen([row(200)]))).toMatchObject({
      passed: true,
      checked: 4,
    })
  })

  it('finds an item cut at a screen edge, next to siblings that agree on a size', () => {
    const cut = root([
      node([180, 50, 200, 30], { text: 'One' }),
      node([380, 50, 200, 30], { text: 'Two' }),
      node([580, 50, 200, 30], { text: 'Three' }),
      node([780, 50, 120, 30], { text: 'Four' }),
    ])

    expect(checkOverflow(screen([cut])).findings).toEqual([
      {
        element: expect.objectContaining({ text: 'Four' }),
        message:
          '"Four" is cut at the right edge of the screen: 120 dp shows, and its siblings are 200 dp.',
        details: { visible: 120, siblings: 200 },
      },
    ])
  })

  it('finds the cut item on iOS, where the frame goes on past the edge', () => {
    // A row 1200 pt wide on a screen 900 pt wide: XCUITest gives each item
    // its whole frame, so "Five" is 200 pt wide, and 100 pt of it shows.
    const wide = root(
      ['One', 'Two', 'Three', 'Four', 'Five', 'Six'].map((text, index) =>
        node([index * 200, 50, 200, 30], { type: 'staticText', text }),
      ),
      'application',
    )

    expect(
      checkOverflow({ ...screen([wide]), platform: 'ios' }).findings,
    ).toEqual([
      {
        element: expect.objectContaining({ text: 'Five' }),
        message:
          '"Five" is cut at the right edge of the screen: 100 pt shows, and its siblings are 200 pt.',
        details: { visible: 100, siblings: 200 },
      },
    ])
  })

  it('needs two siblings in its row that agree on a size', () => {
    const labels = root([
      node([60, 30, 57, 20], { text: 'Top start' }),
      node([849, 30, 51, 20], { text: 'Top end' }),
    ])
    const bar = root([
      node([0, 30, 48, 48], {
        type: 'android.view.ViewGroup',
        label: 'Back',
        clickable: true,
      }),
      node([0, 24, 900, 64], { type: 'android.view.ViewGroup' }),
      node([0, 24, 900, 64], { type: 'android.view.ViewGroup' }),
    ])

    expect(checkOverflow(screen([labels])).passed).toBe(true)
    expect(checkOverflow(screen([bar])).passed).toBe(true)
  })

  it('skips the axis of a scroll view', () => {
    const carousel = root([
      node([0, 100, 900, 100], {
        type: 'android.widget.HorizontalScrollView',
        scrollable: true,
        children: [
          node([100, 100, 200, 100], { text: 'Card 1' }),
          node([300, 100, 200, 100], { text: 'Card 2' }),
          node([500, 100, 200, 100], { text: 'Card 3' }),
          node([700, 100, 200, 100], { text: 'Card 4' }),
          node([900, 100, 0, 100], { text: 'Card 5' }),
        ],
      }),
    ])

    expect(checkOverflow(screen([carousel])).passed).toBe(true)
  })

  it('skips the axis of an iOS carousel, read from the frames of its cards', () => {
    // CI run 46291294494: the probe app's carousel failed overflow on iOS,
    // where its type is only scrollView.
    const carousel = root(
      [
        node([0, 100, 900, 100], {
          type: 'scrollView',
          scrollable: true,
          children: [0, 200, 400, 600, 800, 1000].map((x, index) =>
            node([x, 100, 200, 100], {
              type: 'staticText',
              text: `Card ${index + 1}`,
            }),
          ),
        }),
      ],
      'application',
    )

    expect(
      checkOverflow({ ...screen([carousel]), platform: 'ios' }).passed,
    ).toBe(true)
  })
})

describe('an iOS scroll view that hides rows', () => {
  // A demo screen on an iPhone 16 Pro in portrait: 402 × 874 pt, bottom
  // inset 34 pt. XCUITest gives the rows that the scroll view hides their
  // whole frames.
  const iosScreen = (nodes: UiNode[]): CheckedScreen => ({
    platform: 'ios',
    display: {
      orientation: 'portrait',
      size: { width: 402, height: 874 },
      pixels: { width: 1206, height: 2622 },
      scale: 3,
    },
    app: 'host.exp.Exponent',
    nodes,
    insets: { safeArea: { top: 62, right: 0, bottom: 34, left: 0 } },
  })
  const at = (
    frame: [number, number, number, number],
    extra: Partial<UiNode> = {},
  ): UiNode => node(frame, { type: 'other', ...extra })
  /** A scroll view from below the header to `bottom`. */
  const page = (bottom: number, ...children: UiNode[]): UiNode =>
    at([0, 0, 402, 874], {
      type: 'application',
      children: [
        at([0, 118, 402, bottom - 118], {
          type: 'scrollView',
          scrollable: true,
          children,
        }),
      ],
    })
  const rows = [
    at([56, 745, 48, 48], { label: 'Product updates', clickable: true }),
    at([56, 801, 48, 48], { label: 'Security alerts', clickable: true }),
    at([56, 857, 48, 48], { label: 'Weekly digest', clickable: true }),
    at([112, 870.67, 94, 20.33], { type: 'staticText', text: 'Weekly digest' }),
  ]
  // A text whose frame goes 7 pt past the right side: with it, loupe took
  // the list for a horizontal one.
  const wide = at([89, 900, 320, 32], {
    type: 'staticText',
    text: 'A render function receives the resolved size and color.',
  })

  it('checks only the part of a row that shows, and no row that the scroll view hides', () => {
    const result = checkInset(iosScreen([page(840, ...rows, wide)]))

    expect(result).toMatchObject({ passed: true, checked: 2, findings: [] })
  })

  it('takes no row that the scroll view cuts as cut at the screen edge', () => {
    const result = checkOverflow(iosScreen([page(840, ...rows, wide)]))

    expect(result).toMatchObject({ passed: true, checked: 2, findings: [] })
  })

  it('checks no touch target that the scroll view hides', () => {
    const hidden = at([56, 850, 24, 24], { label: 'Hidden', clickable: true })

    expect(checkTouchTarget(iosScreen([page(840, hidden)]))).toMatchObject({
      passed: true,
      checked: 0,
    })
  })

  it('skips the bottom inset of a list that runs under it, with a text past a side', () => {
    const result = checkInset(iosScreen([page(874, ...rows, wide)]))

    expect(result).toMatchObject({ passed: true, findings: [] })
    expect(result.checked).toBe(4)
  })
})

describe('an iOS tab bar', () => {
  // The native tab bar of a new Expo app on an iPhone 16 Pro in portrait:
  // 402 × 874 pt, bottom inset 34 pt. UIKit gives the bar's own frame the
  // strip under the home indicator, and keeps its items above it.
  const iosScreen = (nodes: UiNode[]): CheckedScreen => ({
    platform: 'ios',
    display: {
      orientation: 'portrait',
      size: { width: 402, height: 874 },
      pixels: { width: 1206, height: 2622 },
      scale: 3,
    },
    app: 'host.exp.Exponent',
    nodes,
    insets: { safeArea: { top: 62, right: 0, bottom: 34, left: 0 } },
  })
  const at = (
    frame: [number, number, number, number],
    extra: Partial<UiNode> = {},
  ): UiNode => node(frame, { type: 'other', ...extra })
  const tabBar = (...items: UiNode[]): UiNode =>
    at([0, 0, 402, 874], {
      type: 'application',
      children: [
        at([0, 791, 402, 83], {
          type: 'tabBar',
          label: 'Tab Bar',
          children: items,
        }),
      ],
    })
  const home = at([2, 792, 197, 48], {
    type: 'button',
    label: 'Home',
    clickable: true,
  })

  it('leaves out the bar, which fills the bottom inset, and checks its items', () => {
    const explore = at([203, 792, 197, 48], {
      type: 'button',
      label: 'Explore',
      clickable: true,
    })

    expect(checkInset(iosScreen([tabBar(home, explore)]))).toMatchObject({
      passed: true,
      checked: 2,
      findings: [],
    })
  })

  it('still finds an item of the bar that reaches into the bottom inset', () => {
    const tall = at([203, 792, 197, 70], {
      type: 'button',
      label: 'Explore',
      clickable: true,
    })

    expect(
      checkInset(iosScreen([tabBar(home, tall)])).findings.map(
        (finding) => finding.message,
      ),
    ).toEqual(['label "Explore" reaches 22 pt into the bottom inset.'])
  })
})

describe('checkTouchTarget with a press that iOS does not show', () => {
  // XCUITest gives a tab the type `other`, with no sign of its role.
  const tab = (name: string, width: number, extra: Partial<UiNode> = {}) =>
    node([400, 200, width, 32], {
      type: 'other',
      label: name,
      id: `tab-${name}`,
      ...extra,
    })
  const sized = (name: string, width: number, height = 32) => ({
    id: `tab-${name}`,
    text: name,
    frame: { x: 400, y: 200, width, height },
  })
  const ios = (nodes: UiNode[]): CheckedScreen => ({
    ...screen([root(nodes, 'window')]),
    platform: 'ios',
  })

  it('finds a small tab that the probe gives, and passes a tab that is large enough', () => {
    const large = node([200, 200, 80, 80], { type: 'other', id: 'tab-Plans' })
    const result = checkTouchTarget({
      ...ios([tab('Scan', 60, { selected: true }), large]),
      hitSlops: [],
      pressables: [
        sized('Scan', 60),
        { id: 'tab-Plans', frame: { x: 200, y: 200, width: 80, height: 80 } },
      ],
    })

    expect(result).toMatchObject({ passed: false, checked: 2 })
    expect(result.findings.map(({ message }) => message)).toEqual([
      'label "Scan" is 60 × 32 pt; a touch target needs 44 × 44 pt.',
    ])
    expect(result.warnings).toBeUndefined()
  })

  it('matches by the name and the size, also after a scroll moved the tab', () => {
    const at = (view: ReturnType<typeof sized>, y: number) => ({
      ...view,
      frame: { ...view.frame, y },
    })
    const checked = (pressables: CheckedScreen['pressables']) =>
      checkTouchTarget({ ...ios([tab('Scan', 60)]), pressables }).checked

    expect(checked([at(sized('Scan', 60), 700)])).toBe(1)
    expect(checked([sized('Plans', 60)])).toBe(0)
    expect(checked([sized('Scan', 90)])).toBe(0)
    expect(checked([{ text: 'Scan' }])).toBe(0)
  })

  it('takes the pressable once, not the text of the same size in it', () => {
    const inner = node([400, 200, 60, 32], { type: 'staticText', text: 'Scan' })
    const result = checkTouchTarget({
      ...ios([tab('Scan', 60, { children: [inner] })]),
      pressables: [sized('Scan', 60)],
    })

    expect(result.checked).toBe(1)
    expect(result.findings).toHaveLength(1)
  })

  it('adds the hitSlop of the tab to its size', () => {
    const slop = { top: 6, right: 0, bottom: 6, left: 0 }
    const result = checkTouchTarget({
      ...ios([tab('Scan', 60)]),
      pressables: [sized('Scan', 60)],
      hitSlops: [{ ...sized('Scan', 60), slop }],
    })

    expect(result).toMatchObject({ passed: true, checked: 1, findings: [] })
  })

  it('warns about a selected element when the probe gives no presses', () => {
    const tabs = ios([tab('Scan', 60, { selected: true }), tab('Plans', 60)])
    const warningsOf = (more: Partial<CheckedScreen>) =>
      checkTouchTarget({ ...tabs, ...more }).warnings

    expect(warningsOf({})).toEqual([NO_PRESSABLES_WARNING])
    expect(warningsOf({ pressables: [] })).toBeUndefined()
    expect(warningsOf({ platform: 'android' })).toBeUndefined()
    // A page's probe is on the web, where it gives no presses.
    expect(
      warningsOf({ area: { x: 0, y: 24, width: 900, height: 352 } }),
    ).toBeUndefined()
    expect(checkTouchTarget(ios([tab('Scan', 60)])).warnings).toBeUndefined()
    expect(
      checkTouchTarget(
        ios([tab('Scan', 60, { selected: true, clickable: true })]),
      ).warnings,
    ).not.toContain(NO_PRESSABLES_WARNING)
  })

  it('says when the probe stopped at its limit', () => {
    expect(
      checkTouchTarget({ ...ios([]), pressables: [], pressablesCut: true })
        .warnings,
    ).toEqual([PRESSABLES_CUT_WARNING])
  })
})

describe('an element in a turned view, from the probe', () => {
  const box = (x: number, y: number, width: number, height: number) => ({
    x,
    y,
    width,
    height,
  })
  // A round button of 56 dp turned 20 degrees: its box is 71.78 dp, and
  // reaches 1.89 dp into the bottom inset, which starts at 376.
  const add = node([800, 306.11, 71.78, 71.78], {
    label: 'Add',
    clickable: true,
  })
  const turned = [{ label: 'Add', frame: box(800, 306.11, 71.78, 71.78) }]

  it('gives an inset warning, not a finding', () => {
    expect(checkInset({ ...screen([root([add])]), turned })).toEqual({
      rule: 'inset',
      passed: true,
      checked: 1,
      findings: [],
      warnings: [
        'label "Add" reaches 1.89 dp into the bottom inset. It\'s in a turned view, so these numbers are of the box around it, and what shows can end before that box. So loupe gives no finding: look at the edge in a screenshot.',
      ],
    })
  })

  it('gives an overflow warning, also when the tree cuts the frame at the screen', () => {
    const tree = screen([
      root([
        node([180, 50, 200, 30], { text: 'One' }),
        node([380, 50, 200, 30], { text: 'Two' }),
        node([580, 50, 200, 30], { text: 'Three' }),
        node([780, 50, 120, 30], { text: 'Four' }),
      ]),
    ])
    const result = checkOverflow({
      ...tree,
      turned: [{ text: 'Four', frame: box(780, 50, 200, 30) }],
    })

    expect(result).toMatchObject({ passed: true, findings: [] })
    expect(result.warnings).toEqual([
      expect.stringMatching(/^"Four" is cut at the right edge .* turned view/),
    ])
  })

  it('keeps the finding of another element with the same name', () => {
    const result = checkInset({
      ...screen([root([add])]),
      turned: [{ label: 'Add', frame: box(100, 100, 71.78, 71.78) }],
    })

    expect(result.findings).toHaveLength(1)
    expect(result).not.toHaveProperty('warnings')
  })

  it('takes the same centre of a view with the name, for a view that turns now', () => {
    const now = [{ label: 'Add', frame: box(796.29, 302.4, 79.2, 79.2) }]
    const other = [{ ...now[0], label: 'Other' }]
    const tree = screen([root([add])])

    expect(checkInset({ ...tree, turned: now }).findings).toEqual([])
    expect(checkInset({ ...tree, turned: other }).findings).toHaveLength(1)
  })

  it('takes the frame with no name in the tree, and the name with no frame', () => {
    const bare = node([800, 306.11, 71.78, 71.78], { clickable: true })

    expect(checkInset({ ...screen([root([bare])]), turned }).findings).toEqual(
      [],
    )
    expect(
      checkInset({ ...screen([root([add])]), turned: [{ label: 'Add' }] })
        .findings,
    ).toEqual([])
  })

  it('warns that a touch target can be smaller than its box, and passes it', () => {
    const result = checkTouchTarget({ ...screen([root([add])]), turned })

    expect(result).toMatchObject({ passed: true, findings: [] })
    expect(result.warnings).toEqual([
      'label "Add" is in a turned view, with a box of 71.78 × 71.78 dp. The tree gives only the box around it, so the element itself can be smaller. A touch target needs 48 × 48 dp: look in the code for its size.',
    ])
  })

  it('keeps the finding of a touch target whose box is too small', () => {
    const small = node([300, 100, 30, 30], { label: 'Pin', clickable: true })
    const result = checkTouchTarget({
      ...screen([root([small])]),
      hitSlops: [],
      turned: [{ label: 'Pin', frame: box(300, 100, 30, 30) }],
    })

    expect(result.findings).toHaveLength(1)
    expect(result.warnings).toEqual([
      expect.stringContaining('label "Pin" is in a turned view'),
    ])
  })

  it('gives one line for more than one touch target', () => {
    const pins = [100, 200, 300].map((x) =>
      node([x, 100, 60, 60], { label: `Pin ${x}`, clickable: true }),
    )
    const result = checkTouchTarget({
      ...screen([root(pins)]),
      turned: pins.map(({ label, frame }) => ({ label, frame })),
    })

    expect(result.warnings).toEqual([
      expect.stringMatching(
        /^3 touch targets are in a turned view: label "Pin 100", label "Pin 200", label "Pin 300"\. The tree gives only the box around each/,
      ),
    ])
  })

  it('says when the probe stopped at its limit', () => {
    const tree = { ...screen([root([add])]), turned: [], turnedCut: true }

    expect(checkInset(tree).warnings).toEqual([TURNED_CUT_WARNING])
    expect(checkTouchTarget(tree).warnings).toEqual([TURNED_CUT_WARNING])
    expect(checkOverflow(tree)).not.toHaveProperty('warnings')
  })
})

describe('verdictOf', () => {
  const passing: RuleResult = {
    rule: 'inset',
    passed: true,
    checked: 2,
    findings: [],
  }

  it('passes a screen with an element when each rule passed', () => {
    const tree = screen([root([node([100, 100, 80, 20], { text: 'Title' })])])

    expect(verdictOf(tree, [passing], ['A note.'])).toEqual({
      passed: true,
      warnings: ['A note.'],
    })
  })

  it('fails a screen with no element that has text, a label or a touch', () => {
    // A loading screen: layouts and a progress bar with no label.
    const tree = screen([
      root([node([400, 180, 48, 48], { type: 'android.widget.ProgressBar' })]),
    ])

    expect(isEmptyScreen(tree)).toBe(true)
    expect(verdictOf(tree, [passing], [])).toEqual({
      passed: false,
      empty: true,
      warnings: [EMPTY_SCREEN_WARNING],
    })
  })

  it('fails a screen when a rule failed, or did not run', () => {
    const tree = screen([root([node([100, 100, 80, 20], { text: 'Title' })])])
    const notRun = { ...passing, passed: false, ran: false, checked: 0 }

    expect(verdictOf(tree, [notRun], []).passed).toBe(false)
  })
})

describe('checkCentred', () => {
  const button = (x: number, label: string) =>
    node([x, 32, 48, 48], {
      type: 'android.view.ViewGroup',
      label,
      clickable: true,
    })

  /**
   * A bar across the safe area (50–900 dp, centre 475), a back button and
   * three actions. As in Fabric's tree, they sit beside the bar, not in it.
   */
  function bar(title: UiNode, width = SIZE.width): UiNode {
    return root([
      node([50, 24, width - 50, 64], {
        type: 'android.view.ViewGroup',
        id: 'bar',
      }),
      button(50, 'Back'),
      title,
      button(width - 144, 'Search'),
      button(width - 96, 'Share'),
      button(width - 48, 'More'),
    ])
  }

  const title = (x: number, width = 120) =>
    node([x, 44, width, 24], { text: 'Title', id: 'title' })

  it('finds a title clear of both ends, off the centre of its container', () => {
    const result = checkCentred(screen([bar(title(520))]))

    expect(result).toMatchObject({ rule: 'centred', passed: false, checked: 1 })
    expect(result.findings).toEqual([
      {
        element: expect.objectContaining({ text: 'Title' }),
        message:
          '"Title" sits between label "Back" and label "Search", clear of both, but 105 dp right of the centre of its container, #bar.',
        details: {
          offCentre: 105,
          centre: 580,
          containerCentre: 475,
          leftGap: 422,
          rightGap: 116,
        },
      },
    ])
  })

  it('passes a title within 4 dp of the centre', () => {
    expect(checkCentred(screen([bar(title(415))]))).toMatchObject({
      passed: true,
      checked: 1,
    })
    expect(checkCentred(screen([bar(title(419))])).passed).toBe(true)
    expect(checkCentred(screen([bar(title(420))])).passed).toBe(false)
  })

  it('skips a title within 24 dp of an end: it can be aligned to it', () => {
    expect(checkCentred(screen([bar(title(122))]))).toMatchObject({
      passed: true,
      checked: 0,
    })
  })

  it('skips a text with nothing on one side, a row of like items, and a horizontal scroll view', () => {
    const oneSide = root([button(50, 'Back'), title(520)])
    const likeItems = root(
      ['One', 'Two', 'Three', 'Four'].map((text, index) =>
        node([100 + index * 200, 200, 60, 20], { text }),
      ),
    )
    const carousel = root([
      node([0, 100, 900, 100], {
        type: 'android.widget.HorizontalScrollView',
        scrollable: true,
        children: [button(100, 'Previous'), title(520), button(800, 'Next')],
      }),
    ])

    for (const nodes of [oneSide, likeItems, carousel]) {
      expect(checkCentred(screen([nodes]))).toMatchObject({
        passed: true,
        checked: 0,
      })
    }
  })

  describe('an entry of a legend, in a row with buttons at the end', () => {
    // A legend at the start of a row ("Summit", "Fort", each after a symbol
    // with no label) and two buttons at the end.
    const zoom = (x: number, label: string) =>
      node([x, 296, 48, 48], {
        type: 'android.view.ViewGroup',
        label,
        clickable: true,
      })
    const row = (other: UiNode) =>
      root([
        node([50, 290, 850, 60], { type: 'android.view.ViewGroup' }),
        other,
        node([170, 310, 40, 20], { text: 'Fort' }),
        zoom(756, 'Zoom in'),
        zoom(804, 'Zoom out'),
      ])

    it('skips a text beside another entry of the list', () => {
      const summit = node([70, 310, 60, 20], { text: 'Summit' })

      expect(checkCentred(screen([row(summit)]))).toMatchObject({
        passed: true,
        checked: 0,
      })
    })

    it('checks a text beside a text of another height, or one that takes a touch', () => {
      for (const other of [
        node([70, 306, 60, 28], { text: 'Summit' }),
        node([70, 310, 60, 20], { text: 'Summit', clickable: true }),
      ]) {
        expect(checkCentred(screen([row(other)]))).toMatchObject({
          passed: false,
          checked: 1,
        })
      }
    })
  })

  describe('a caption under each item of a row that starts at the left', () => {
    // A demo screen of three FABs, each with its caption below it, in a
    // row that is vertically centred: the middle caption sits between the
    // caption on its left and the large FAB on its right.
    const fab = (x: number, y: number, size: number, label: string) =>
      node([x, y, size, size], {
        type: 'android.view.ViewGroup',
        label,
        clickable: true,
      })
    const caption = (x: number, y: number, width: number, text: string) =>
      node([x, y, width, 16], { text })
    const row = (middle: number) =>
      root([
        node([50, 100, 850, 140], { type: 'android.view.ViewGroup' }),
        fab(66, 128, 40, 'Small FAB'),
        caption(58, 172, 48, 'Small'),
        fab(130, 120, 56, 'Medium FAB'),
        caption(middle, 180, 46, 'Medium'),
        fab(230, 100, 96, 'Large FAB'),
        caption(260, 200, 36, 'Large'),
      ])

    it('skips a caption centred under the item above it', () => {
      expect(checkCentred(screen([row(135)]))).toMatchObject({
        passed: true,
        checked: 0,
      })
    })

    it('checks a text that the item above it does not centre', () => {
      expect(checkCentred(screen([row(145)]))).toMatchObject({
        passed: false,
        checked: 1,
      })
    })
  })

  describe('a line of a column of texts, beside another part of the layout', () => {
    // A navigation rail beside a card. The lines of the card start at its
    // padding, 42 dp after the rail item, and a chip ends the first line.
    const railItem = node([62, 96, 80, 56], {
      type: 'android.view.ViewGroup',
      label: 'Plans',
      clickable: true,
    })
    const chip = node([420, 100, 80, 24], {
      type: 'android.view.ViewGroup',
      label: 'Breakout',
    })
    const first = (x: number, width: number) =>
      node([x, 102, width, 20], { text: 'SAMPLE' })
    const second = (x: number, width: number, y = 126) =>
      node([x, y, width, 16], { text: 'Sample Company Limited' })
    const card = (...lines: UiNode[]) =>
      screen([root([railItem, ...lines, chip])])

    it('checks the text when it is alone', () => {
      expect(checkCentred(card(first(184, 70)))).toMatchObject({
        passed: false,
        checked: 1,
        findings: [{ details: { leftGap: 42, rightGap: 166 } }],
      })
    })

    it('skips a text that starts where the line below it starts', () => {
      expect(
        checkCentred(card(first(184, 70), second(184, 150))),
      ).toMatchObject({ passed: true, checked: 0 })
    })

    it('skips a text that ends where the line below it ends', () => {
      expect(
        checkCentred(card(first(200, 70), second(150, 120))),
      ).toMatchObject({ passed: true, checked: 0 })
    })

    it('checks a text over a line that has its centre', () => {
      for (const below of [second(169, 100), second(184, 70)]) {
        expect(checkCentred(card(first(184, 70), below))).toMatchObject({
          passed: false,
          checked: 1,
        })
      }
    })

    it('checks a text when the next line is more than the clear gap away', () => {
      expect(
        checkCentred(card(first(184, 70), second(184, 150, 147))),
      ).toMatchObject({ passed: false, checked: 1 })
      expect(
        checkCentred(card(first(184, 70), second(184, 150, 146))),
      ).toMatchObject({ passed: true, checked: 0 })
    })

    describe('with a screenshot, and two boxes of the width of the card', () => {
      const SCALE = 2
      const lines = [
        node([184, 102, 220, 20], { text: 'SAMPLE' }),
        node([184, 126, 220, 16], { text: 'Sample Company Limited' }),
      ]

      /** The screen at 2 px per dp, with the ink of the two lines in black. */
      function shot(inks: { from: number; to: number }[]): Image {
        const width = SIZE.width * SCALE
        const height = SIZE.height * SCALE
        const data = new Uint8Array(width * height * 4).fill(0xee)
        inks.forEach(({ from, to }, index) => {
          const { y } = lines[index]!.frame
          for (let row = (y + 4) * SCALE; row < (y + 12) * SCALE; row += 1) {
            for (let column = from * SCALE; column < to * SCALE; column += 1) {
              data.set([0, 0, 0, 255], (row * width + column) * 4)
            }
          }
        })
        return { width, height, data }
      }

      it('skips lines whose ink starts at one edge', () => {
        const image = shot([
          { from: 184, to: 254 },
          { from: 184, to: 334 },
        ])

        expect(checkCentred({ ...card(...lines), image })).toMatchObject({
          passed: true,
          checked: 0,
        })
      })

      it('checks lines whose ink has one centre', () => {
        const image = shot([
          { from: 259, to: 329 },
          { from: 219, to: 369 },
        ])

        expect(checkCentred({ ...card(...lines), image })).toMatchObject({
          passed: false,
          checked: 1,
        })
      })
    })
  })

  it('finds a title and a subtitle off the centre together', () => {
    const subtitle = node([520, 70, 120, 10], { text: 'Subtitle' })
    const titled = bar(title(520))
    const result = checkCentred(
      screen([{ ...titled, children: [...(titled.children ?? []), subtitle] }]),
    )

    expect(result.passed).toBe(false)
    expect(result.findings.map(({ element }) => element.text)).toContain(
      'Title',
    )
  })

  it('skips a container that ends where the tree ends, short of the screen', () => {
    // On API 30 in landscape, the tree and the bar end at 814 dp.
    const short = {
      ...bar(title(470), 814),
      frame: { x: 0, y: 0, width: 814, height: 400 },
    }

    expect(checkCentred(screen([short]))).toMatchObject({
      passed: true,
      checked: 0,
    })
  })

  describe('with a screenshot', () => {
    const SCALE = 2

    /** The screen at 2 px per dp: the bar, its buttons, and black ink. */
    function shot(ink: { from: number; to: number }): Image {
      const width = SIZE.width * SCALE
      const height = SIZE.height * SCALE
      const data = new Uint8Array(width * height * 4)
      const paint = (
        x: number,
        y: number,
        w: number,
        h: number,
        colour: number[],
      ) => {
        for (let row = y * SCALE; row < (y + h) * SCALE; row += 1) {
          for (let column = x * SCALE; column < (x + w) * SCALE; column += 1) {
            data.set([...colour, 255], (row * width + column) * 4)
          }
        }
      }
      paint(0, 0, SIZE.width, SIZE.height, [0xf3, 0xf0, 0xea])
      paint(50, 24, 850, 64, [0xd9, 0xe2, 0xec])
      for (const x of [50, 756, 804, 852])
        paint(x, 32, 48, 48, [0xbc, 0xcc, 0xdc])
      paint(ink.from, 48, ink.to - ink.from, 16, [0, 0, 0])
      return { width, height, data }
    }

    it('finds text centred in a wide frame that fills the space between the ends', () => {
      const wide = title(98, 658)
      const centredInFrame = { from: 397, to: 457 }

      expect(checkCentred(screen([bar(wide)])).checked).toBe(0)
      const result = checkCentred({
        ...screen([bar(wide)]),
        image: shot(centredInFrame),
      })
      expect(result.findings.map((finding) => finding.message)).toEqual([
        '"Title" sits between label "Back" and label "Search", clear of both, but 48 dp left of the centre of its container, #bar.',
      ])
    })

    it('skips text at the start of a frame that fills the space between the ends', () => {
      // The title of a small top app bar: its node runs from the back
      // button to the actions, and its text starts after some padding.
      const wide = title(98, 658)

      expect(
        checkCentred({
          ...screen([bar(wide)]),
          image: shot({ from: 130, to: 250 }),
        }),
      ).toMatchObject({ passed: true, checked: 0 })
    })

    it('passes text at the centre of a frame over the whole bar, with the buttons masked', () => {
      const over = node([50, 24, 850, 64], { text: 'Title' })

      expect(
        checkCentred({
          ...screen([bar(over)]),
          image: shot({ from: 445, to: 505 }),
        }),
      ).toMatchObject({ passed: true, checked: 1 })
    })
  })

  describe('in Safari, where a text has the frame of its glyphs', () => {
    // The probe app's bar in Safari's tree (recorder round 13): the title's
    // box runs from the back button to the actions, but its node holds only
    // the glyphs.
    function barPage(titleX: number, app: string): CheckedScreen {
      const button = (x: number, label: string) =>
        node([x, 70, 48, 48], { type: 'other', label })
      return {
        platform: 'ios',
        display: {
          orientation: 'portrait',
          size: { width: 402, height: 874 },
          pixels: { width: 1206, height: 2622 },
          scale: 3,
        },
        app,
        nodes: [
          node([0, 62, 402, 678], {
            type: 'other',
            label: 'Probe app',
            children: [
              button(0, 'Back'),
              node([titleX, 81, 108, 26], {
                type: 'staticText',
                text: 'Centred title',
              }),
              button(258, 'Search'),
              button(306, 'Share'),
              button(354, 'More'),
            ],
          }),
        ],
        insets: {
          safeArea: { top: 62, right: 0, bottom: 34, left: 0 },
          cutoutRects: [],
        },
        area: { x: 0, y: 62, width: 402, height: 678 },
      }
    }
    const SAFARI = 'com.apple.mobilesafari'

    it('finds a title centred between the ends, off the centre of its container', () => {
      expect(checkCentred(barPage(99, SAFARI))).toMatchObject({
        passed: false,
        checked: 1,
        findings: [
          {
            details: {
              offCentre: -48,
              leftGap: 51,
              rightGap: 51,
            },
          },
        ],
      })
    })

    it('skips a title at the start of the space between the ends', () => {
      // A small top app bar: the title starts after some padding.
      expect(checkCentred(barPage(76, SAFARI))).toMatchObject({
        passed: true,
        checked: 0,
      })
      expect(checkCentred(barPage(76, 'com.example.app'))).toMatchObject({
        passed: false,
        checked: 1,
      })
    })
  })

  describe('a named element', () => {
    it('is checked against its container, whatever sits beside it', () => {
      const result = checkCentred(screen([bar(title(122))]), {
        centred: [
          { by: 'text', value: 'Title' },
          { by: 'id', value: 'title' },
        ],
      })

      expect(result).toMatchObject({ passed: false, checked: 1 })
      expect(result.findings).toEqual([
        {
          element: expect.objectContaining({ text: 'Title' }),
          message:
            '"Title" is 293 dp left of the centre of its container, #bar.',
          details: { offCentre: -293, centre: 182, containerCentre: 475 },
        },
      ])
    })

    it('must be on the screen', () => {
      expect(() =>
        checkCentred(screen([bar(title(415))]), {
          centred: [{ by: 'text', value: 'Heading' }],
        }),
      ).toThrow(expect.objectContaining({ code: 'element_not_found' }))
    })

    it('gives a warning when the tree cuts its container short', () => {
      const short = {
        ...bar(title(470), 814),
        frame: { x: 0, y: 0, width: 814, height: 400 },
      }

      expect(
        checkCentred(screen([short]), {
          centred: [{ by: 'text', value: 'Title' }],
        }),
      ).toEqual({
        rule: 'centred',
        passed: true,
        checked: 0,
        findings: [],
        warnings: [
          'loupe can\'t find the centre of the container of "Title": the tree ends short of the screen there.',
        ],
      })
    })
  })
})

describe('checkMirrored', () => {
  // The safe area is 50–900 dp: its centre is 475 dp.
  const edit = (x: number, extra: Partial<UiNode> = {}) =>
    node([x, 100, 140, 20], { text: 'Edit', ...extra })

  function rtl(nodes: UiNode[]): CheckedScreen {
    return { ...screen([root(nodes)]), direction: 'rtl' }
  }

  function ltr(nodes: UiNode[]): ScreenTree {
    const { platform, display, app } = screen([])
    return { platform, display, app, nodes: [root(nodes)], direction: 'ltr' }
  }

  it('passes an element mirrored about the centre of the safe area', () => {
    expect(
      checkMirrored(rtl([edit(750)]), { mirrorOf: ltr([edit(60)]) }),
    ).toEqual({ rule: 'mirrored', passed: true, checked: 1, findings: [] })
  })

  it('finds an element that RTL leaves on the side where LTR puts it', () => {
    const { findings } = checkMirrored(rtl([edit(10)]), {
      mirrorOf: ltr([edit(60)]),
    })

    expect(findings).toEqual([
      {
        element: expect.objectContaining({ text: 'Edit' }),
        message:
          '"Edit" sits at 10–150 dp in RTL. LTR puts it at 60–200 dp, so mirrored it belongs at 750–890 dp.',
        details: {
          from: 10,
          to: 150,
          expectedFrom: 750,
          expectedTo: 890,
          referenceFrom: 60,
          referenceTo: 200,
        },
      },
    ])
  })

  it('takes LTR as the reference when this screen is the LTR one', () => {
    const live: CheckedScreen = {
      ...screen([root([edit(60)])]),
      direction: 'ltr',
    }
    const saved = { ...ltr([edit(10)]), direction: 'rtl' as const }

    expect(
      checkMirrored(live, { mirrorOf: saved }).findings.map(
        (finding) => finding.message,
      ),
    ).toEqual([
      '"Edit" sits at 10–150 dp in RTL. LTR puts it at 60–200 dp, so mirrored it belongs at 750–890 dp.',
    ])
  })

  it('takes the saved screen as the reference with no directions', () => {
    const live = screen([root([edit(10)])])
    const saved = { ...screen([]), nodes: [root([edit(60)])] }

    expect(checkMirrored(live, { mirrorOf: saved }).findings[0]?.message).toBe(
      '"Edit" sits at 10–150 dp in this screen. The saved screen puts it at 60–200 dp, so mirrored it belongs at 750–890 dp.',
    )
  })

  it('lets an element that LTR centres on the screen stay where it is', () => {
    const caption = node([400, 300, 100, 20], { text: 'Caption' })

    expect(
      checkMirrored(rtl([caption]), { mirrorOf: ltr([caption]) }),
    ).toMatchObject({ passed: true, checked: 1 })
  })

  it('lets an element in a side inset mirror about the centre of the screen', () => {
    // LTR puts it under the cutout, and RTL in the far corner: `inset`
    // reports the LTR one.
    const corner = (x: number) => node([x, 30, 60, 20], { text: 'Corner' })

    expect(
      checkMirrored(rtl([corner(840)]), { mirrorOf: ltr([corner(0)]) }),
    ).toMatchObject({ passed: true, checked: 1 })
  })

  it('pairs by id, then label, then text, each once on each screen', () => {
    const live = rtl([
      node([10, 100, 140, 20], { id: 'first', text: 'Item' }),
      node([10, 140, 140, 20], { text: 'Item' }),
      node([10, 180, 140, 20], { label: 'Only here' }),
    ])
    const saved = ltr([
      node([60, 100, 140, 20], { id: 'first', text: 'Item' }),
      node([60, 140, 140, 20], { text: 'Item' }),
    ])

    const result = checkMirrored(live, { mirrorOf: saved })

    expect(result.checked).toBe(1)
    expect(result.findings.map((finding) => finding.element.id)).toEqual([
      'first',
    ])
  })

  it("doesn't compare an edge at the screen or at the end of the tree", () => {
    const wide = (from: number, to: number) =>
      node([from, 100, to - from, 20], { text: 'Wide' })
    const mirrored = (here: UiNode, there: UiNode) =>
      checkMirrored(rtl([here]), { mirrorOf: ltr([there]) })

    expect(mirrored(wide(0, 900), wide(0, 900))).toMatchObject({
      passed: true,
      checked: 0,
    })
    // Only LTR's left edge is known, so only RTL's right edge counts.
    expect(mirrored(wide(0, 850), wide(100, 900))).toMatchObject({
      passed: true,
      checked: 1,
    })
    expect(mirrored(wide(0, 700), wide(100, 900)).passed).toBe(false)
  })

  it.each<[string, UiNode[], UiNode[]]>([
    ['translated texts', [edit(10, { text: 'تعديل' })], [edit(60)]],
    ['a text that is there twice', [edit(10), edit(400)], [edit(60)]],
    ['an empty saved screen', [edit(10)], []],
  ])("doesn't run, or pass, with nothing to compare: %s", (_, here, there) => {
    const result = checkMirrored(rtl(here), { mirrorOf: ltr(there) })

    expect(result).toEqual({
      rule: 'mirrored',
      passed: false,
      ran: false,
      checked: 0,
      findings: [],
      warnings: [NO_PAIR_WARNING],
    })
    expect(describeResults([result])).toEqual([
      "mirrored: fail (it didn't run)",
      `  Warning: ${NO_PAIR_WARNING}`,
    ])
  })

  it('finds the defect of a translated element that has an id', () => {
    const result = checkMirrored(
      rtl([edit(10, { id: 'edit', text: 'تعديل' })]),
      { mirrorOf: ltr([edit(60, { id: 'edit' })]) },
    )

    expect(result).toMatchObject({ passed: false, checked: 1 })
    expect(result.findings).toHaveLength(1)
  })

  it('needs the other screen', () => {
    expect(() => checkMirrored(rtl([edit(750)]))).toThrow(
      expect.objectContaining({ code: 'invalid_input' }),
    )
  })
})

describe('describeResults', () => {
  it('gives one line for each rule, each finding and each warning', () => {
    const results = [
      checkInset(screen([root([node([10, 10, 100, 20], { text: 'Title' })])])),
      checkTouchTarget(screen([root([])])),
      { ...checkTouchTarget(screen([root([])])), warnings: ['Look again.'] },
    ]

    expect(describeResults(results)).toEqual([
      'inset: fail (1 elements, 1 findings)',
      '  "Title" reaches 14 dp into the top inset and 40 dp into the left inset.',
      'touch-target: pass (0 elements)',
      'touch-target: pass (0 elements)',
      '  Warning: Look again.',
    ])
  })
})
