import { z } from 'zod'
import { type DisplayState } from './display'
import { type ProbeReading } from './probe'
import { rectSchema, type UiNode } from './ui'
import { intersection, type Rect, round2 } from './units'

/**
 * The browsers that loupe knows, by the app in front: a screen with one of
 * them in front is a web target.
 */
export const BROWSERS = {
  'com.android.chrome': 'chrome',
  'com.apple.mobilesafari': 'safari',
} as const

export type Browser = (typeof BROWSERS)[keyof typeof BROWSERS]

/** The class of the node that holds a web page in Chrome's tree. */
export const CHROME_PAGE = 'android.webkit.WebView'

/** A zoom closer to 1 than this is rounding, not a zoom. */
const ZOOM_TOLERANCE = 0.01

/** The browser of a web target, or undefined for an app. */
export function browserOf(app: string | undefined): Browser | undefined {
  return app !== undefined && Object.hasOwn(BROWSERS, app)
    ? BROWSERS[app as keyof typeof BROWSERS]
    : undefined
}

export const webSchema = z.object({
  browser: z
    .enum(['chrome', 'safari'])
    .describe(
      'The browser in front. A screen with a browser in front is a web page.',
    ),
  page: rectSchema
    .optional()
    .describe(
      "The page on the screen, in dp (pt on iOS): the browser's bars and the system bars are outside it. Left out when loupe can't find it.",
    ),
  pageSource: z
    .enum(['probe', 'web-view'])
    .optional()
    .describe(
      "Where the page frame comes from: the page's probe (its place and its window), or Chrome's WebView node when the page shows no probe.",
    ),
})

export type WebPage = z.infer<typeof webSchema>

/** The screen of a web target, as a driver reads it. */
export interface WebScreen {
  display: DisplayState
  app?: string
  nodes: readonly UiNode[]
  probe?: ProbeReading
}

function* everyNode(nodes: readonly UiNode[]): Generator<UiNode> {
  for (const node of nodes) {
    yield node
    yield* everyNode(node.children ?? [])
  }
}

/**
 * Whether the tree holds the page. Chrome can leave the page out of the
 * tree for a moment, and after a scroll: then its tree has no WebView node.
 */
export function hasPageNodes(
  nodes: readonly UiNode[],
  browser: Browser,
): boolean {
  if (browser !== 'chrome') return true
  for (const node of everyNode(nodes)) {
    if (node.type === CHROME_PAGE) return true
  }
  return false
}

/** The part of `rect` on the screen, or undefined when none is. */
function onScreen(rect: Rect, display: DisplayState): Rect | undefined {
  const { width, height } = display.size
  return intersection(rect, { x: 0, y: 0, width, height }) ?? undefined
}

/**
 * The page of a web target, from the probe: its node sits at the page's
 * top-left, and its window is the page in CSS px. 1 CSS px is 1 dp (1 pt)
 * when the page isn't zoomed; a zoom shows as a probe scale
 * (`devicePixelRatio`) that isn't the screen's.
 */
function pageOfProbe(
  probe: ProbeReading,
  display: DisplayState,
  warnings: string[],
): Rect | undefined {
  const { report, frame } = probe
  if (!report) return undefined
  const zoom = report.scale / display.scale
  if (Math.abs(zoom - 1) > ZOOM_TOLERANCE) {
    warnings.push(
      `The page is zoomed: its devicePixelRatio is ${round2(report.scale)}, but the screen's scale is ${round2(display.scale)}. loupe scales the page's sizes by ${round2(zoom)}. Reset the zoom of the browser for numbers that match the app.`,
    )
  }
  return onScreen(
    {
      x: frame.x,
      y: frame.y,
      width: report.window.width * zoom,
      height: report.window.height * zoom,
    },
    display,
  )
}

/**
 * What loupe knows of a web target: the browser, and the page on the
 * screen. Undefined for a screen with no browser in front.
 */
export function webPageOf(
  screen: WebScreen,
  warnings: string[],
): WebPage | undefined {
  const browser = browserOf(screen.app)
  if (browser === undefined) return undefined

  const fromProbe =
    screen.probe && pageOfProbe(screen.probe, screen.display, warnings)
  if (fromProbe) return { browser, page: fromProbe, pageSource: 'probe' }

  if (browser === 'safari') {
    warnings.push(
      "loupe can't find the page on the screen: Safari's tree doesn't give it, and the page shows no probe. Render <LoupeProbe /> of @rootnative/loupe-probe near the root of the app.",
    )
    return { browser }
  }
  for (const node of everyNode(screen.nodes)) {
    if (node.type !== CHROME_PAGE) continue
    const page = onScreen(node.frame, screen.display)
    if (page) return { browser, page, pageSource: 'web-view' }
  }
  warnings.push(
    hasPageNodes(screen.nodes, browser)
      ? "loupe can't find the page on the screen: the page shows no probe, and Chrome's WebView isn't on the screen."
      : "Chrome's tree has no nodes of the page now. Chrome leaves the page out of its tree for a moment, and after a scroll. Read the screen again.",
  )
  return { browser }
}

/** One line for a person, with dp (pt on iOS) rounded to 2 places. */
export function describeWebPage(web: WebPage, unit: string): string {
  const name = web.browser === 'chrome' ? 'Chrome' : 'Safari'
  if (!web.page) return `Web page in ${name}: page frame unknown`
  const { x, y, width, height } = web.page
  const source =
    web.pageSource === 'probe'
      ? "from the page's probe"
      : "from Chrome's WebView"
  return `Web page in ${name}: ${round2(x)}, ${round2(y)}, ${round2(width)} × ${round2(height)} ${unit} (${source})`
}
