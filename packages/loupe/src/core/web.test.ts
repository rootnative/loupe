import { describe, expect, it } from 'vitest'
import { checkOverflow } from './check'
import { type DisplayState } from './display'
import { findElement } from './element'
import { type ProbeReading } from './probe'
import { type UiNode } from './ui'
import { rectBottom } from './units'
import { type ElementResult } from './wait'
import { LoupeError } from './errors'
import {
  aimOnPage,
  browserOf,
  CHROME_PAGE,
  checkedPageOf,
  describeWebPage,
  hasPageNodes,
  pageLinks,
  pageNodes,
  pageSafeArea,
  SAFARI_PAGE,
  selectorNodes,
  webPageOf,
  type WebScreen,
  withBrowserWarning,
} from './web'

const SCALE = 2.625

// Recorder round 13: API 36 in portrait, and Chrome's WebView below its
// toolbar. The probe gives whole CSS px (412 × 786); the WebView is
// 1080 × 2064 px.
const PORTRAIT: DisplayState = {
  orientation: 'portrait',
  size: { width: 1080 / SCALE, height: 2400 / SCALE },
  pixels: { width: 1080, height: 2400 },
  scale: SCALE,
}
const WEB_VIEW = {
  x: 0,
  y: 275 / SCALE,
  width: 1080 / SCALE,
  height: 2064 / SCALE,
}

function probe(
  scale = SCALE,
  window = { width: 412, height: 786 },
): ProbeReading {
  return {
    report: {
      insets: { top: 0, right: 0, bottom: 0, left: 0 },
      window,
      scale,
      direction: 'ltr',
      route: '/inset/defect',
    },
    frame: { x: 0, y: 275 / SCALE, width: 5 / SCALE, height: 5 / SCALE },
    warnings: [],
  }
}

function node(type: string, frame = WEB_VIEW, children?: UiNode[]): UiNode {
  return { type, frame, children }
}

/** A Chrome screen: the root, and the page in it unless `page` is false. */
function chrome(options: { probe?: ProbeReading; page?: boolean }): WebScreen {
  const page = options.page ?? true
  return {
    display: PORTRAIT,
    app: 'com.android.chrome',
    nodes: [
      node('android.widget.FrameLayout', WEB_VIEW, [
        page
          ? node(CHROME_PAGE, WEB_VIEW, [node('android.view.View')])
          : {
              type: 'android.widget.FrameLayout',
              label: 'Web View',
              frame: WEB_VIEW,
            },
      ]),
    ],
    probe: options.probe,
  }
}

describe('browserOf', () => {
  it.each([
    ['com.android.chrome', 'chrome'],
    ['com.apple.mobilesafari', 'safari'],
    ['host.exp.exponent', undefined],
    ['constructor', undefined],
    [undefined, undefined],
  ])('gives %j: %j', (app, browser) => {
    expect(browserOf(app)).toBe(browser)
  })
})

describe('hasPageNodes', () => {
  it("finds Chrome's WebView at any depth", () => {
    expect(hasPageNodes(chrome({}).nodes, 'chrome')).toBe(true)
  })

  it('gives false for Chrome with no WebView', () => {
    expect(hasPageNodes(chrome({ page: false }).nodes, 'chrome')).toBe(false)
  })

  // Round 14: Chrome can keep the WebView node with nothing in it.
  it('gives false for a WebView with nothing in it', () => {
    expect(hasPageNodes([node(CHROME_PAGE)], 'chrome')).toBe(false)
  })

  it("gives true for Safari, whose tree doesn't show the page as a node", () => {
    expect(hasPageNodes([], 'safari')).toBe(true)
  })
})

describe('webPageOf', () => {
  it('gives undefined for an app, with no warning', () => {
    const warnings: string[] = []

    expect(
      webPageOf({ ...chrome({}), app: 'host.exp.exponent' }, warnings),
    ).toBeUndefined()
    expect(warnings).toEqual([])
  })

  it("takes the page from the probe's place, with the WebView's exact size", () => {
    const warnings: string[] = []

    expect(webPageOf(chrome({ probe: probe() }), warnings)).toEqual({
      browser: 'chrome',
      page: {
        ...WEB_VIEW,
        width: expect.closeTo(WEB_VIEW.width, 9),
        height: expect.closeTo(WEB_VIEW.height, 9),
      },
      pageSource: 'probe',
    })
    expect(warnings).toEqual([])
  })

  it("takes the probe's window, cut to the screen, with no WebView at its corner", () => {
    const moved = { ...probe(), frame: { x: 0, y: 200, width: 1, height: 1 } }

    expect(webPageOf(chrome({ probe: moved }), [])?.page).toEqual({
      x: 0,
      y: 200,
      width: 1080 / SCALE,
      height: expect.closeTo(2400 / SCALE - 200, 9),
    })
  })

  it('scales a zoomed page to the screen, with a warning', () => {
    const warnings: string[] = []

    const zoomed = {
      ...probe(SCALE * 1.25, { width: 200, height: 300 }),
      frame: { x: 0, y: 200, width: 1, height: 1 },
    }

    const web = webPageOf(chrome({ probe: zoomed }), warnings)

    expect(web?.page?.width).toBeCloseTo(250, 9)
    expect(web?.page?.height).toBeCloseTo(375, 9)
    expect(warnings).toEqual([expect.stringContaining('The page is zoomed')])
  })

  it("takes Chrome's WebView when the page shows no probe", () => {
    const warnings: string[] = []

    expect(webPageOf(chrome({}), warnings)).toEqual({
      browser: 'chrome',
      page: {
        ...WEB_VIEW,
        width: expect.closeTo(WEB_VIEW.width, 9),
        height: expect.closeTo(WEB_VIEW.height, 9),
      },
      pageSource: 'web-view',
    })
    expect(warnings).toEqual([])
  })

  it("takes Chrome's WebView when loupe can't read the probe", () => {
    const warnings: string[] = []
    const unread: ProbeReading = { ...probe(), report: undefined }

    expect(webPageOf(chrome({ probe: unread }), warnings)?.pageSource).toBe(
      'web-view',
    )
  })

  it('gives no page, with a warning, when Chrome leaves the page out', () => {
    const warnings: string[] = []

    expect(webPageOf(chrome({ page: false }), warnings)).toEqual({
      browser: 'chrome',
    })
    expect(warnings).toEqual([
      expect.stringContaining("Chrome's tree has no nodes of the page now"),
    ])
  })

  it("takes Chrome's WebView, with a warning, when the probe is off the screen", () => {
    const warnings: string[] = []
    const scrolled = {
      ...probe(),
      frame: { x: 0, y: -600, width: 1, height: 1 },
    }

    expect(webPageOf(chrome({ probe: scrolled }), warnings)).toEqual({
      browser: 'chrome',
      page: {
        ...WEB_VIEW,
        width: expect.closeTo(WEB_VIEW.width, 9),
        height: expect.closeTo(WEB_VIEW.height, 9),
      },
      pageSource: 'web-view',
    })
    expect(warnings).toEqual([
      expect.stringContaining(
        "The page's probe is off the screen, at 0, -600 dp",
      ),
    ])
  })

  // An iPhone 16 Pro simulator in portrait: Safari's page is at y 62, between
  // the status bar and Safari's bottom bar.
  const SAFARI_PORTRAIT: DisplayState = {
    orientation: 'portrait',
    size: { width: 402, height: 874 },
    pixels: { width: 1206, height: 2622 },
    scale: 3,
    unit: 'pt',
  }

  function safari(frame: ProbeReading['frame']): WebScreen {
    return {
      display: SAFARI_PORTRAIT,
      app: 'com.apple.mobilesafari',
      nodes: [node(SAFARI_PAGE, { x: 0, y: 0, width: 402, height: 874 })],
      probe: { ...probe(3, { width: 402, height: 678 }), frame },
    }
  }

  it("takes Safari's page from the probe at the corner of the browser's view", () => {
    const warnings: string[] = []

    expect(
      webPageOf(safari({ x: 0, y: 62, width: 1, height: 1 }), warnings),
    ).toEqual({
      browser: 'safari',
      page: { x: 0, y: 62, width: 402, height: 678 },
      pageSource: 'probe',
    })
    expect(warnings).toEqual([])
  })

  // A page that scrolls its document, with a probe at the top of the
  // document: Safari gives its frame above the screen, and the page from it
  // was 2 pt tall.
  it('gives no page in Safari, with a warning, when the probe is off the screen', () => {
    const warnings: string[] = []

    expect(
      webPageOf(safari({ x: 0, y: -758, width: 1, height: 1 }), warnings),
    ).toEqual({ browser: 'safari' })
    expect(warnings).toEqual([
      expect.stringContaining(
        "The page's probe is off the screen, at 0, -758 pt",
      ),
    ])
    expect(warnings[0]).toContain("Safari's tree doesn't give the page")
  })

  it('gives no page in Safari with no probe, with a warning', () => {
    const warnings: string[] = []
    const safari: WebScreen = {
      display: { ...PORTRAIT, scale: 3, unit: 'pt' },
      app: 'com.apple.mobilesafari',
      nodes: [],
    }

    expect(webPageOf(safari, warnings)).toEqual({ browser: 'safari' })
    expect(warnings).toEqual([expect.stringContaining('<LoupeProbe />')])
  })
})

// Safari's tree on an iPhone 16 Pro simulator, as the recorded trees give
// it: three web views and three wrappers with the screen's size, then the
// web area, whose label is the page's title. Where those trees also had the
// probe, the web area of a page whose document doesn't scroll was the
// probe's page. Safari's own bars are outside the web views.
describe("webPageOf from Safari's web area", () => {
  const PORTRAIT_PT: DisplayState = {
    orientation: 'portrait',
    size: { width: 402, height: 874 },
    pixels: { width: 1206, height: 2622 },
    scale: 3,
    unit: 'pt',
  }
  const LANDSCAPE_PT: DisplayState = {
    orientation: 'landscape-left',
    size: { width: 874, height: 402 },
    pixels: { width: 2622, height: 1206 },
    scale: 3,
    unit: 'pt',
  }
  const own = (
    type: string,
    label: string,
    [x, y, width, height]: [number, number, number, number],
  ): UiNode => ({ type, label, frame: { x, y, width, height } })
  const BOTTOM_BARS = [
    own('button', 'Page Menu', [28, 748, 50.33, 45]),
    own('textField', 'Address', [166.67, 758.33, 69, 24.33]),
    own('toolbar', 'Toolbar', [0, 796, 402, 44]),
  ]
  const TOP_BARS = [
    own('button', 'Back', [82, 7, 16, 36]),
    own('textField', 'Address', [300, 7, 274, 36]),
  ]

  function area(x: number, y: number, width: number, height: number) {
    return {
      type: 'other',
      label: 'Example',
      frame: { x, y, width, height },
      children: [
        {
          type: 'other',
          label: 'main',
          frame: { x, y: y + 64, width, height: 200 },
        },
      ],
    }
  }

  function safari(
    webArea: UiNode,
    display = PORTRAIT_PT,
    bars = BOTTOM_BARS,
  ): WebScreen {
    const whole = { x: 0, y: 0, ...display.size }
    const corner = { ...whole, x: webArea.frame.x, y: webArea.frame.y }
    return {
      display,
      app: 'com.apple.mobilesafari',
      nodes: [
        node('window', whole, [
          node(SAFARI_PAGE, whole, [
            node(SAFARI_PAGE, whole, [
              node(SAFARI_PAGE, whole, [
                node('other', whole, [
                  node('other', whole, [node('other', corner, [webArea])]),
                ]),
              ]),
              own('other', 'Vertical scroll bar, 1 page', [369, 62, 30, 678]),
            ]),
          ]),
          node('other', whole, bars),
        ]),
      ],
    }
  }

  it('takes the web area as the page when the page shows no probe', () => {
    const warnings: string[] = []

    expect(webPageOf(safari(area(0, 62, 402, 678)), warnings)).toEqual({
      browser: 'safari',
      page: { x: 0, y: 62, width: 402, height: 678 },
      pageSource: 'web-area',
    })
    expect(warnings).toEqual([])
  })

  it('says that the safe area has no inset at an edge that the page reaches', () => {
    const warnings: string[] = []

    expect(
      webPageOf(
        safari(area(62, 83, 750, 319), LANDSCAPE_PT, TOP_BARS),
        warnings,
      ),
    ).toEqual({
      browser: 'safari',
      page: { x: 62, y: 83, width: 750, height: 319 },
      pageSource: 'web-area',
    })
    expect(warnings).toEqual([
      expect.stringContaining(
        'The page reaches the bottom edge of the screen, and only the probe gives the system',
      ),
    ])
  })

  it('takes no web area of a document that scrolls: it runs off the screen', () => {
    const warnings: string[] = []

    expect(webPageOf(safari(area(0, -1294, 402, 2818)), warnings)).toEqual({
      browser: 'safari',
    })
    expect(warnings).toEqual([
      expect.stringContaining("loupe can't find the page on the screen"),
    ])
  })

  it("takes no web area that runs under Safari's bars", () => {
    expect(webPageOf(safari(area(0, 62, 402, 700)), [])).toEqual({
      browser: 'safari',
    })
  })

  it("takes no web area that Safari's own elements cover, as on its start page", () => {
    const favourites = [own('staticText', 'Favourites', [16, 102, 136, 32])]

    expect(
      webPageOf(safari(area(0, 0, 158, 342), PORTRAIT_PT, favourites), []),
    ).toEqual({ browser: 'safari' })
  })

  it('keeps the probe first', () => {
    const screen: WebScreen = {
      ...safari(area(0, 62, 402, 600)),
      probe: {
        ...probe(3, { width: 402, height: 678 }),
        frame: { x: 0, y: 62, width: 1, height: 1 },
      },
    }

    expect(webPageOf(screen, [])).toMatchObject({
      page: { x: 0, y: 62, width: 402, height: 678 },
      pageSource: 'probe',
    })
  })
})

describe('pageLinks', () => {
  const links = [{ text: 'Open in Maps', width: 224, height: 40 }]
  function withLinks(scale = SCALE): ProbeReading {
    const { report, ...rest } = probe(scale)
    return { ...rest, report: report && { ...report, links } }
  }

  it("gives the probe's links of a page, in dp", () => {
    expect(pageLinks(chrome({ probe: withLinks() }))).toEqual(links)
  })

  it('scales the links of a zoomed page', () => {
    expect(pageLinks(chrome({ probe: withLinks(SCALE * 1.5) }))).toEqual([
      { text: 'Open in Maps', width: 336, height: 60 },
    ])
  })

  it('gives none for an app, nor for a probe with no links', () => {
    expect(
      pageLinks({ ...chrome({ probe: withLinks() }), app: 'com.example.app' }),
    ).toBeUndefined()
    expect(pageLinks(chrome({ probe: probe() }))).toBeUndefined()
    expect(pageLinks(chrome({}))).toBeUndefined()
  })
})

// Safari's tree: the page in its web views, and its toolbar outside them,
// with a Share of its own (recorder round 12).
describe('selectorNodes', () => {
  const whole = { x: 0, y: 0, width: 402, height: 874 }
  const button = (label: string, y: number, id?: string): UiNode => ({
    type: 'button',
    label,
    ...(id ? { id } : {}),
    clickable: true,
    frame: { x: 24, y, width: 120, height: 44 },
  })
  const safariShare = button('Share', 820, 'ShareButton')
  function safari(page: UiNode[]): WebScreen {
    return {
      display: {
        ...PORTRAIT,
        size: { width: 402, height: 874 },
        scale: 3,
        unit: 'pt',
      },
      app: 'com.apple.mobilesafari',
      nodes: [
        node('window', whole, [
          node(SAFARI_PAGE, whole, page),
          node('other', whole, [safariShare, button('Address', 780)]),
        ]),
      ],
    }
  }
  const share = { by: 'label', value: 'Share' } as const

  it("takes the page's element when the browser has one with its name", () => {
    const pageShare = button('Share', 300)

    const found = selectorNodes(safari([pageShare]), share)

    expect(found).not.toHaveProperty('browser')
    expect(
      findElement(found.nodes, share, { width: 402, height: 874 }).element,
    ).toMatchObject({ frame: { y: 300 } })
  })

  it("takes the browser's own when the page has none, and says so", () => {
    const found = selectorNodes(safari([button('Save', 300)]), share)

    expect(found.browser).toBe('safari')
    expect(
      findElement(found.nodes, share, { width: 402, height: 874 }).element,
    ).toMatchObject({ id: 'ShareButton' })
  })

  it('keeps the whole tree of an app, and of a name that nothing has', () => {
    const screen = safari([])

    expect(selectorNodes({ ...screen, app: 'com.example.app' }, share)).toEqual(
      { nodes: screen.nodes },
    )
    expect(selectorNodes(screen, { by: 'label', value: 'Missing' })).toEqual({
      nodes: screen.nodes,
    })
  })
})

// Safari in portrait with no probe on the page (recorder round 13): its own
// bar starts at 748 pt, under a page that ends at 740 pt.
describe('aimOnPage', () => {
  const whole = { x: 0, y: 0, width: 402, height: 874 }
  const own = (
    type: string,
    label: string,
    [x, y, width, height]: [number, number, number, number],
  ): UiNode => ({ type, label, frame: { x, y, width, height } })
  const BARS = [
    own('button', 'Page Menu', [28, 748, 50.33, 45]),
    own('textField', 'Address', [166.67, 760.33, 69, 20.33]),
    own('toolbar', 'Toolbar', [0, 796, 402, 44]),
    own('button', 'Tabs', [342, 796, 60, 44]),
  ]
  const card = (y: number): UiNode => ({
    type: 'link',
    label: 'Card',
    clickable: true,
    frame: { x: 16, y, width: 160, height: 45 },
  })
  function safari(page: UiNode[]): WebScreen {
    return {
      display: {
        ...PORTRAIT,
        size: { width: 402, height: 874 },
        scale: 3,
        unit: 'pt',
      },
      app: 'com.apple.mobilesafari',
      nodes: [
        node('window', whole, [
          node(SAFARI_PAGE, whole, page),
          node('other', whole, BARS),
        ]),
      ],
    }
  }
  const aim = (screen: WebScreen, label = 'Card') => {
    const found = findElement(
      screen.nodes,
      { by: 'label', value: label },
      screen.display.size,
    )
    return { found, aimed: () => aimOnPage(screen, found, undefined) }
  }

  it('keeps the point of an element that a touch reaches', () => {
    expect(aim(safari([card(300)])).aimed().point).toEqual({
      x: 96,
      y: 322.5,
    })
  })

  it("aims at the part of an element above Safari's bar", () => {
    expect(aim(safari([card(720)])).aimed().point).toEqual({ x: 96, y: 734 })
  })

  it('keeps to the part of an element that a bar in the page leaves free', () => {
    const screen = safari([card(300)])
    const { found } = aim(screen)
    const part = { ...found.part, y: 325, height: 20 }

    expect(aimOnPage(screen, { ...found, part }, undefined).point).toEqual({
      x: 96,
      y: 335,
    })
  })

  it("refuses an element under Safari's bar", () => {
    const { aimed } = aim(safari([card(748)]))

    expect(aimed).toThrow(LoupeError)
    expect(() => aimed()).toThrow(
      'label "Card" is on the screen, but Safari\'s own bars cover it, so a touch there reaches Safari, not the page. Scroll it into view with scroll-to, then try again.',
    )
  })

  it("keeps the point of the browser's own element, and in an app", () => {
    const screen = safari([])
    const { found } = aim(screen, 'Tabs')

    expect(aimOnPage(screen, found, 'safari')).toBe(found)
    expect(
      aimOnPage({ ...screen, app: 'com.example.app' }, found, undefined),
    ).toBe(found)
  })

  it('aims inside the page frame that Chrome and the probe give', () => {
    const cut = {
      type: 'android.widget.Button',
      label: 'Card',
      clickable: true as const,
      frame: { x: 16, y: WEB_VIEW.y - 20, width: 160, height: 60 },
    }
    const screen = {
      ...chrome({ probe: probe() }),
      nodes: [
        node('android.widget.FrameLayout', WEB_VIEW, [
          node(CHROME_PAGE, WEB_VIEW, [cut]),
        ]),
      ],
    }

    const { point } = aim(screen).aimed()
    expect(point.x).toBe(96)
    expect(point.y).toBeCloseTo(WEB_VIEW.y + 20)
  })
})

describe('withBrowserWarning', () => {
  const element = {
    type: 'button',
    label: 'Share',
    frame: { x: 189, y: 820, width: 24, height: 36 },
  }

  it("warns that a found element is the browser's own", () => {
    expect(withBrowserWarning({ element, ms: 5, reads: 1 }, 'safari')).toEqual({
      element,
      ms: 5,
      reads: 1,
      warnings: [
        'label "Share" is Safari\'s own, outside the page: the page can still be loading, or have no such element. To wait for the page, wait for a text of it.',
      ],
    })
  })

  it("gives no warning for the page's element, nor with no element", () => {
    const found = { element, ms: 5, reads: 1 }
    const none: ElementResult = { ms: 5, reads: 3 }

    expect(withBrowserWarning(found, undefined)).toBe(found)
    expect(withBrowserWarning(none, 'safari')).toBe(none)
  })
})

describe('describeWebPage', () => {
  it('gives the page and where it comes from', () => {
    expect(
      describeWebPage(
        {
          browser: 'safari',
          page: { x: 62, y: 83, width: 750, height: 319 },
          pageSource: 'probe',
        },
        'pt',
      ),
    ).toBe("Web page in Safari: 62, 83, 750 × 319 pt (from the page's probe)")
    expect(
      describeWebPage(
        {
          browser: 'safari',
          page: { x: 0, y: 62, width: 402, height: 678 },
          pageSource: 'web-area',
        },
        'pt',
      ),
    ).toBe("Web page in Safari: 0, 62, 402 × 678 pt (from Safari's web area)")
  })

  it('says when the page frame is unknown', () => {
    expect(describeWebPage({ browser: 'chrome' }, 'dp')).toBe(
      'Web page in Chrome: page frame unknown',
    )
  })
})

describe('pageNodes', () => {
  const text = (words: string, y: number): UiNode => ({
    type: 'android.widget.TextView',
    text: words,
    frame: { x: 0, y, width: 100, height: 20 },
  })

  it("keeps what Chrome's WebView holds, with no toolbar and no WebView", () => {
    const tree = [
      node('android.widget.FrameLayout', WEB_VIEW, [
        node('android.widget.EditText', {
          x: 80,
          y: 52,
          width: 175,
          height: 50,
        }),
        node(CHROME_PAGE, WEB_VIEW, [
          node('android.view.View', WEB_VIEW, [text('Top start', 105)]),
        ]),
      ]),
    ]

    expect(pageNodes(tree, 'chrome')).toEqual([
      {
        type: 'android.view.View',
        frame: WEB_VIEW,
        children: [text('Top start', 105)],
      },
    ])
  })

  it("unwraps Safari's web views in each other", () => {
    const screen = { x: 0, y: 0, width: 402, height: 874 }
    const tree = [
      node('other', screen, [
        node(SAFARI_PAGE, screen, [
          node(SAFARI_PAGE, screen, [text('Top start', 62)]),
        ]),
        node('toolbar', { x: 0, y: 796, width: 402, height: 44 }),
      ]),
    ]

    expect(pageNodes(tree, 'safari')).toEqual([text('Top start', 62)])
  })

  it('gives undefined with no page node', () => {
    expect(pageNodes(chrome({ page: false }).nodes, 'chrome')).toBeUndefined()
  })
})

describe('pageSafeArea', () => {
  const half = 0.5 / 3

  it('gives the bars around the page, with no probe inset where the page stops short of the edge', () => {
    // Safari in portrait (round 13): the page is at y 62–740.
    expect(
      pageSafeArea(
        { x: 0, y: 62, width: 402, height: 678 },
        { width: 402, height: 874 },
        { top: 0, right: 0, bottom: 0, left: 0 },
        half,
      ),
    ).toEqual({ top: 62, right: 0, bottom: 134, left: 0 })
  })

  // Safari in landscape (round 13c): the page is at x 62–812, y 83–402, and
  // the probe gives 0/62/21/62. Only the bottom of the page reaches the
  // screen's edge, so only its inset counts.
  it('adds the probe inset only where the page reaches the edge', () => {
    expect(
      pageSafeArea(
        { x: 62, y: 83, width: 750, height: 319 },
        { width: 874, height: 402 },
        { top: 0, right: 62, bottom: 21, left: 62 },
        half,
      ),
    ).toEqual({ top: 83, right: 62, bottom: 21, left: 62 })
  })

  it('gives the page frame alone with no probe insets', () => {
    expect(
      pageSafeArea(WEB_VIEW, PORTRAIT.size, undefined, 0.5 / SCALE),
    ).toEqual({
      top: WEB_VIEW.y,
      right: 0,
      bottom: expect.closeTo(
        PORTRAIT.size.height - WEB_VIEW.y - WEB_VIEW.height,
        9,
      ),
      left: 0,
    })
  })
})

describe('checkedPageOf', () => {
  it('gives the page and its own nodes', () => {
    const checked = checkedPageOf(chrome({ probe: probe() }), [])

    expect(checked?.page?.y).toBe(WEB_VIEW.y)
    expect(checked?.nodes).toHaveLength(1)
  })

  it('gives undefined for an app', () => {
    expect(
      checkedPageOf({ ...chrome({}), app: 'host.exp.exponent' }, []),
    ).toBeUndefined()
  })

  it("gives no node of the browser's own when the tree has no page", () => {
    const warnings: string[] = []

    expect(checkedPageOf(chrome({ page: false }), warnings)).toEqual({
      nodes: [],
    })
    expect(warnings).toHaveLength(1)
  })

  it("says so when it finds the page's frame but no page in the tree", () => {
    const warnings: string[] = []
    const screen = chrome({ probe: probe() })
    const noPage = {
      ...screen,
      nodes: [node('android.widget.FrameLayout', WEB_VIEW)],
    }

    expect(checkedPageOf(noPage, warnings)).toEqual({
      page: expect.objectContaining({ y: WEB_VIEW.y }),
      nodes: [],
    })
    expect(warnings).toEqual([
      expect.stringContaining('the rules checked nothing'),
    ])
  })

  // Safari's tree with no probe on the page (recorder round 12): each web
  // view has the frame of the whole screen, so loupe can't find the page,
  // and its bars are small buttons outside the web views.
  it("gives a Safari page with no probe its own nodes, with no Safari's bar", () => {
    const whole = { x: 0, y: 0, width: 402, height: 874 }
    const link = {
      type: 'link',
      label: 'Learn more…',
      clickable: true as const,
      frame: { x: 24, y: 300, width: 99, height: 20 },
    }
    const share = {
      type: 'button',
      label: 'Share',
      id: 'ShareButton',
      clickable: true as const,
      frame: { x: 189, y: 820, width: 24, height: 36 },
    }
    const warnings: string[] = []
    const checked = checkedPageOf(
      {
        display: {
          ...PORTRAIT,
          size: { width: 402, height: 874 },
          scale: 3,
          unit: 'pt',
        },
        app: 'com.apple.mobilesafari',
        nodes: [
          node('window', whole, [
            node(SAFARI_PAGE, whole, [node(SAFARI_PAGE, whole, [link])]),
            node('other', whole, [share]),
          ]),
        ],
      },
      warnings,
    )

    expect(checked).toEqual({ nodes: [link] })
    expect(warnings).toEqual([
      expect.stringContaining("loupe can't find the page on the screen"),
    ])
  })
})

// The probe app's /document-scroll in Chrome on API 36, after a scroll (CI
// run 47553623379): rows of 48.76 dp, and Chrome cuts the last one at the
// WebView's bottom edge. Chrome marks the WebView scrollable only on a page
// whose document scrolls.
describe('checkedPageOf of a page whose document scrolls', () => {
  function rows(top: number, count: number): UiNode[] {
    const end = rectBottom(WEB_VIEW)
    return Array.from({ length: count }, (_, index) => {
      const y = top + 48.76 * index
      return {
        type: 'android.widget.Button',
        text: `Item ${index + 1}`,
        clickable: true as const,
        frame: { x: 16, y, width: 380.95, height: Math.min(48.76, end - y) },
      }
    }).filter((row) => row.frame.height > 0)
  }

  function scrolled(scrollable: boolean): WebScreen {
    const page: UiNode = {
      ...node(CHROME_PAGE, WEB_VIEW, [
        node('android.view.View', WEB_VIEW, rows(136.76, 20)),
      ]),
      scrollable: scrollable ? true : undefined,
    }
    return {
      display: PORTRAIT,
      app: 'com.android.chrome',
      nodes: [node('android.widget.FrameLayout', WEB_VIEW, [page])],
      probe: probe(),
    }
  }

  function overflowOf(screen: WebScreen) {
    const checked = checkedPageOf(screen, [])
    if (!checked?.page) throw new Error('no page')
    return checkOverflow({
      platform: 'android',
      display: screen.display,
      app: screen.app,
      nodes: checked.nodes,
      area: checked.page,
      insets: { safeArea: pageSafeArea(checked.page, PORTRAIT.size) },
    })
  }

  it("keeps Chrome's page in one scroll view at the page's frame", () => {
    const checked = checkedPageOf(scrolled(true), [])

    expect(checked?.nodes).toEqual([
      {
        type: CHROME_PAGE,
        frame: checked?.page,
        scrollable: true,
        children: [expect.objectContaining({ type: 'android.view.View' })],
      },
    ])
    expect(checkedPageOf(scrolled(false), [])?.nodes).toEqual([
      expect.objectContaining({ type: 'android.view.View' }),
    ])
  })

  it("doesn't take the row that the page's edge cuts for a cut", () => {
    expect(overflowOf(scrolled(false)).findings).toHaveLength(1)
    expect(overflowOf(scrolled(true))).toMatchObject({
      passed: true,
      findings: [],
    })
  })

  // Safari gives whole frames, past the page's edges.
  function safari(rowsAt: number[]): WebScreen {
    const page = { x: 0, y: 62, width: 402, height: 678 }
    const screen = { x: 0, y: 0, width: 402, height: 874 }
    return {
      display: {
        ...PORTRAIT,
        size: { width: 402, height: 874 },
        scale: 3,
        unit: 'pt',
      },
      app: 'com.apple.mobilesafari',
      nodes: [
        node(
          SAFARI_PAGE,
          screen,
          rowsAt.map((y) => ({
            type: 'button',
            label: `Row at ${y}`,
            frame: { x: 16, y, width: 370, height: 48 },
          })),
        ),
      ],
      probe: {
        ...probe(3, { width: 402, height: 678 }),
        frame: { ...page, width: 1, height: 1 },
      },
    }
  }

  it('keeps a Safari page in one scroll view when a node is past its top or bottom', () => {
    const below = checkedPageOf(safari([100, 720, 768]), [])
    const above = checkedPageOf(safari([10, 100]), [])
    const fits = checkedPageOf(safari([100, 600]), [])

    expect(below?.nodes).toEqual([
      expect.objectContaining({ type: SAFARI_PAGE, scrollable: true }),
    ])
    expect(below?.nodes[0]).not.toHaveProperty('scrolledToEnd', true)
    expect(above?.nodes).toEqual([
      expect.objectContaining({ scrollable: true, scrolledToEnd: true }),
    ])
    expect(fits?.nodes).toHaveLength(2)
  })
})
