import { describe, expect, it } from 'vitest'
import { type DisplayState } from './display'
import { type ProbeReading } from './probe'
import { type UiNode } from './ui'
import {
  browserOf,
  CHROME_PAGE,
  describeWebPage,
  hasPageNodes,
  webPageOf,
  type WebScreen,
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
          ? node(CHROME_PAGE)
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

  it("takes the page from the probe's place and window, cut to the screen", () => {
    const warnings: string[] = []

    expect(webPageOf(chrome({ probe: probe() }), warnings)).toEqual({
      browser: 'chrome',
      page: {
        x: 0,
        y: 275 / SCALE,
        width: 1080 / SCALE,
        height: expect.closeTo(786, 9),
      },
      pageSource: 'probe',
    })
    expect(warnings).toEqual([])
  })

  it('scales a zoomed page to the screen, with a warning', () => {
    const warnings: string[] = []

    const zoomed = probe(SCALE * 1.25, { width: 200, height: 300 })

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
  })

  it('says when the page frame is unknown', () => {
    expect(describeWebPage({ browser: 'chrome' }, 'dp')).toBe(
      'Web page in Chrome: page frame unknown',
    )
  })
})
