import { z } from 'zod'
import { type DisplayState } from './display'
import {
  describeElement,
  type Element,
  elementsOnScreen,
  type FoundElement,
  type Selector,
} from './element'
import { LoupeError } from './errors'
import { NO_INSETS } from './insets'
import { type PageLink, type ProbeReading, type ProbeReport } from './probe'
import { isScrollIndicator, rectSchema, type UiNode } from './ui'
import {
  containsRect,
  type Insets,
  intersection,
  type Rect,
  rectBottom,
  rectCentre,
  rectRight,
  round2,
  type Size,
} from './units'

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

/** The XCUITest type of the nodes that hold a web page in Safari's tree. */
export const SAFARI_PAGE = 'webView'

/** A probe frame this close to the WebView's corner is at its corner, in dp. */
const CORNER_TOLERANCE = 1

function isPageNode(node: UiNode, browser: Browser): boolean {
  return node.type === (browser === 'chrome' ? CHROME_PAGE : SAFARI_PAGE)
}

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
    .enum(['probe', 'web-view', 'web-area'])
    .optional()
    .describe(
      "Where the page frame comes from: the page's probe (its place and its window), or, when the page shows no probe, Chrome's WebView node or Safari's web area (the page's own node, which holds its title).",
    ),
})

export type WebPage = z.infer<typeof webSchema>

/** The screen of a web target, as a driver reads it. */
export interface WebScreen {
  display: DisplayState
  app?: string
  nodes: readonly UiNode[]
  probe?: ProbeReading
  /** Why Chrome's tree can have no page, from the Android driver. */
  pageWarning?: string
}

function* everyNode(nodes: readonly UiNode[]): Generator<UiNode> {
  for (const node of nodes) {
    yield node
    yield* everyNode(node.children ?? [])
  }
}

/**
 * Whether the tree holds the page. With no accessibility service on,
 * Chrome takes the page out of its tree: then the tree has no WebView
 * node, or a WebView node with nothing in it (recorder round 14).
 */
export function hasPageNodes(
  nodes: readonly UiNode[],
  browser: Browser,
): boolean {
  if (browser !== 'chrome') return true
  for (const node of everyNode(nodes)) {
    if (node.type === CHROME_PAGE && (node.children?.length ?? 0) > 0) {
      return true
    }
  }
  return false
}

/**
 * Throws `timeout` for a screen with Chrome in front and no node of the page
 * in its tree: then the rules would take Chrome's bars for the page. The
 * page can be drawn all the same; Chrome leaves it out of its tree at
 * times (CI 47315379180: about 40 % of the screens of a sweep).
 */
export function requirePageNodes(screen: WebScreen): void {
  const browser = browserOf(screen.app)
  if (browser === undefined || hasPageNodes(screen.nodes, browser)) return
  throw new LoupeError(
    'timeout',
    `Chrome's tree had no node of the page, so loupe didn't check the screen: the rules would take Chrome's bars for the page. ${screen.pageWarning ?? "Chrome takes a page out of its tree while no accessibility service is on; loupe turned one on, and the page still didn't come. Open the link again, then try again."}`,
  )
}

/** The part of `rect` on the screen, or undefined when none is. */
function onScreen(rect: Rect, display: DisplayState): Rect | undefined {
  const { width, height } = display.size
  return intersection(rect, { x: 0, y: 0, width, height }) ?? undefined
}

/**
 * dp (pt on iOS) per CSS px of a page. 1 CSS px is 1 dp (1 pt) when the page
 * isn't zoomed; a zoom shows as a probe scale (`devicePixelRatio`) that
 * isn't the screen's.
 */
function zoomOf(report: ProbeReport, display: DisplayState): number {
  return report.scale / display.scale
}

/** dp (pt on iOS) per unit of the probe's frames: 1 in an app (`zoomOf`). */
export function pageZoom(screen: WebScreen): number {
  const report = screen.probe?.report
  return report && browserOf(screen.app) !== undefined
    ? zoomOf(report, screen.display)
    : 1
}

/**
 * The page of a web target, from the probe: its node sits at the page's
 * top-left, and its window is the page in CSS px.
 */
function pageOfProbe(
  probe: ProbeReading,
  display: DisplayState,
  warnings: string[],
): Rect | undefined {
  const { report, frame } = probe
  if (!report) return undefined
  const zoom = zoomOf(report, display)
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
 * Whether the probe's corner is on the screen. A probe before `position:
 * fixed` sits at the top of the document, so on a page that scrolls its
 * document, a scroll takes it off the screen, and its place is no longer
 * the page's corner. Safari gives such a frame as it is (y -758 pt).
 */
function isProbeOnScreen(frame: Rect, display: DisplayState): boolean {
  const { width, height } = display.size
  return (
    frame.x >= -CORNER_TOLERANCE &&
    frame.y >= -CORNER_TOLERANCE &&
    frame.x < width &&
    frame.y < height
  )
}

function probeOffScreenWarning(
  frame: Rect,
  display: DisplayState,
  browser: Browser,
): string {
  const where = `${round2(frame.x)}, ${round2(frame.y)} ${display.unit ?? 'dp'}`
  const fallback =
    browser === 'chrome'
      ? "loupe takes Chrome's WebView for the page."
      : "Safari's tree doesn't give the page, so loupe can't find it on the screen, and the rules take the whole screen."
  return `The page's probe is off the screen, at ${where}: the document scrolled, and the probe moved with it. ${fallback} Use @rootnative/loupe-probe at the version of loupe: it stays at the corner of the browser's view. Or scroll the page to the top.`
}

/**
 * Chrome's WebView, when it starts at the corner of the page that the probe
 * gives. The probe's window is in whole CSS px (786 for a WebView of 786.29
 * dp, round 13), so the WebView's size is the exact one.
 */
function exactChromePage(page: Rect, screen: WebScreen): Rect | undefined {
  if (browserOf(screen.app) !== 'chrome') return undefined
  for (const node of everyNode(screen.nodes)) {
    if (
      node.type === CHROME_PAGE &&
      Math.abs(node.frame.x - page.x) <= CORNER_TOLERANCE &&
      Math.abs(node.frame.y - page.y) <= CORNER_TOLERANCE
    ) {
      return onScreen(node.frame, screen.display)
    }
  }
  return undefined
}

/** The innermost of Safari's web views, which come one in another. */
function innermostSafariPage(nodes: readonly UiNode[]): UiNode | undefined {
  for (const node of everyNode(nodes)) {
    if (node.type !== SAFARI_PAGE) continue
    let page = node
    for (;;) {
      const inner = page.children?.find((child) => child.type === SAFARI_PAGE)
      if (!inner) return page
      page = inner
    }
  }
  return undefined
}

function sameSize(a: Size, b: Size): boolean {
  return (
    Math.abs(a.width - b.width) <= CORNER_TOLERANCE &&
    Math.abs(a.height - b.height) <= CORNER_TOLERANCE
  )
}

/**
 * Safari's web area: the page's own node, with the page's title as its
 * label. It is the first node of another size under the innermost web view
 * and its wrappers, each an only child with the web view's size, and it
 * starts at the corner of its wrapper. While the document doesn't scroll,
 * its frame is the page on the screen: the probe's page in each recorded
 * tree that has both. When the document scrolls, it is the whole document,
 * so it runs off the screen or under Safari's bars, and it isn't the page.
 * On Safari's start page, Safari's own elements cover it.
 */
function safariWebArea(screen: WebScreen): Rect | undefined {
  const page = innermostSafariPage(screen.nodes)
  if (!page) return undefined
  let wrapper = page
  for (;;) {
    const [only, ...more] = wrapper.children ?? []
    if (!only || more.length > 0) return undefined
    if (!sameSize(only.frame, page.frame)) {
      return pageOfWebArea(only.frame, wrapper.frame, screen)
    }
    wrapper = only
  }
}

function pageOfWebArea(
  area: Rect,
  wrapper: Rect,
  screen: WebScreen,
): Rect | undefined {
  const { width, height } = screen.display.size
  const atCorner =
    Math.abs(area.x - wrapper.x) <= CORNER_TOLERANCE &&
    Math.abs(area.y - wrapper.y) <= CORNER_TOLERANCE
  const inside =
    area.width > 0 &&
    area.height > 0 &&
    containsRect({ x: 0, y: 0, width, height }, area, CORNER_TOLERANCE)
  if (!atCorner || !inside) return undefined
  for (const element of browserElements(screen.nodes, 'safari')) {
    if (intersection(element.frame, area)) return undefined
  }
  return onScreen(area, screen.display)
}

/**
 * The edges of the screen that `page` reaches and where iOS can have a
 * system inset. A screen in portrait has none at its left and right
 * edges, where Safari's page reaches in portrait.
 */
function edgesReached(page: Rect, display: DisplayState): string[] {
  const { width, height } = display.size
  const gaps: Insets = {
    top: page.y,
    right: width - rectRight(page),
    bottom: height - rectBottom(page),
    left: page.x,
  }
  const sides = display.orientation.startsWith('landscape')
    ? (['top', 'right', 'bottom', 'left'] as const)
    : (['top', 'bottom'] as const)
  return sides.filter((side) => gaps[side] <= 0.5 / display.scale)
}

/**
 * The warning for a page from Safari's web area that reaches an edge of the
 * screen: iOS gives loupe the system's inset there only through the probe.
 */
function webAreaEdgeWarning(edges: string[]): string {
  const where =
    edges.length === 1
      ? `the ${edges[0]} edge`
      : `the ${edges.slice(0, -1).join(', ')} and ${edges.at(-1)} edges`
  return `With no probe to read, loupe takes the page from Safari's web area. The page reaches ${where} of the screen, and only the probe gives the system's inset there (the home indicator or the cutout), so the safe area takes none: inset can miss an element there. Render <LoupeProbe /> of @rootnative/loupe-probe near the root of the app.`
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

  const { probe, display } = screen
  const offScreen =
    probe?.report !== undefined && !isProbeOnScreen(probe.frame, display)
  if (offScreen) {
    warnings.push(probeOffScreenWarning(probe.frame, display, browser))
  }

  const fromProbe = probe && !offScreen && pageOfProbe(probe, display, warnings)
  if (fromProbe) {
    return {
      browser,
      page: exactChromePage(fromProbe, screen) ?? fromProbe,
      pageSource: 'probe',
    }
  }

  if (browser === 'safari') {
    if (offScreen) return { browser }
    const area = safariWebArea(screen)
    if (area) {
      const edges = edgesReached(area, display)
      if (edges.length > 0) warnings.push(webAreaEdgeWarning(edges))
      return { browser, page: area, pageSource: 'web-area' }
    }
    warnings.push(
      "loupe can't find the page on the screen: the page shows no probe, and Safari's web area isn't the page on the screen (it is the whole document when the document scrolls). Render <LoupeProbe /> of @rootnative/loupe-probe near the root of the app.",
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
      : (screen.pageWarning ??
          "Chrome's tree has no nodes of the page now: Chrome takes a page out of its tree while no accessibility service is on. loupe turned one on, and the page didn't come. Open the link again, then read the screen again."),
  )
  return { browser }
}

/**
 * The links of a web target whose box is larger than their text, from the
 * probe, with their sizes in dp (pt on iOS). Undefined for an app, and when
 * the page's probe gives no links (no probe, or an older one).
 */
export function pageLinks(screen: WebScreen): PageLink[] | undefined {
  const report = screen.probe?.report
  if (browserOf(screen.app) === undefined || !report?.links) return undefined
  const zoom = zoomOf(report, screen.display)
  return report.links.map((link) => ({
    ...link,
    width: link.width * zoom,
    height: link.height * zoom,
  }))
}

/** One line for a person, with dp (pt on iOS) rounded to 2 places. */
export function describeWebPage(web: WebPage, unit: string): string {
  const name = web.browser === 'chrome' ? 'Chrome' : 'Safari'
  if (!web.page) return `Web page in ${name}: page frame unknown`
  const { x, y, width, height } = web.page
  const source = {
    probe: "from the page's probe",
    'web-view': "from Chrome's WebView",
    'web-area': "from Safari's web area",
  }[web.pageSource ?? 'web-view']
  return `Web page in ${name}: ${round2(x)}, ${round2(y)}, ${round2(width)} × ${round2(height)} ${unit} (${source})`
}

/**
 * The nodes of the page alone: what Chrome's WebView or Safari's web views
 * hold, with no browser bar and no web view node. Undefined when the tree
 * has no page node.
 */
export function pageNodes(
  nodes: readonly UiNode[],
  browser: Browser,
): UiNode[] | undefined {
  let found = false
  const inPage = (list: readonly UiNode[]): UiNode[] =>
    list.flatMap((node) => {
      const children = inPage(node.children ?? [])
      if (isPageNode(node, browser)) return children
      return [{ ...node, children: children.length > 0 ? children : undefined }]
    })
  const outside = (list: readonly UiNode[]): UiNode[] =>
    list.flatMap((node) => {
      if (!isPageNode(node, browser)) return outside(node.children ?? [])
      found = true
      return inPage(node.children ?? [])
    })
  const page = outside(nodes)
  return found ? page : undefined
}

/** Where a selector looks on a web target. */
export interface SelectorNodes {
  nodes: readonly UiNode[]
  /** The browser, when the element that the selector names is its own. */
  browser?: Browser
}

export const BROWSER_NAMES: Record<Browser, string> = {
  chrome: 'Chrome',
  safari: 'Safari',
}

/**
 * The nodes in which a selector names an element: on a web target, the
 * page's own nodes when one of them matches, because a name such as "Share"
 * can also be a button of the browser. Else the whole tree, so a step can
 * still use the browser's address field or share sheet; then `browser` says
 * that the element is the browser's own.
 */
export function selectorNodes(
  screen: WebScreen,
  selector: Selector,
): SelectorNodes {
  const browser = browserOf(screen.app)
  if (browser === undefined) return { nodes: screen.nodes }
  const { size } = screen.display
  const page = pageNodes(screen.nodes, browser)
  if (page && elementsOnScreen(page, selector, size).length > 0) {
    return { nodes: page }
  }
  return elementsOnScreen(screen.nodes, selector, size).length > 0
    ? { nodes: screen.nodes, browser }
    : { nodes: screen.nodes }
}

/**
 * The elements of the browser itself: outside its page, with text, a label
 * or a touch, and not a scroll bar.
 */
function* browserElements(
  nodes: readonly UiNode[],
  browser: Browser,
  parent?: UiNode,
): Generator<UiNode> {
  const platform = browser === 'safari' ? 'ios' : 'android'
  for (const node of nodes) {
    if (isPageNode(node, browser)) continue
    const { width, height } = node.frame
    const seen = Boolean(node.text || node.label || node.clickable)
    if (
      seen &&
      width > 0 &&
      height > 0 &&
      !isScrollIndicator(node, platform, parent)
    ) {
      yield node
    }
    yield* browserElements(node.children ?? [], browser, node)
  }
}

/**
 * The part of the screen where a touch reaches the page: the page's frame.
 * With none (Safari with no probe, on a page whose document scrolls), the
 * screen with no band of the browser's own bars: the band at the bottom starts at the highest element
 * of the browser in the lower half, and the band at the top ends at the
 * lowest one in the upper half (recorder round 13: Safari's bar from 748 pt,
 * under a page that ends at 740 pt).
 */
function touchArea(screen: WebScreen, browser: Browser): Rect {
  const page = webPageOf(screen, [])?.page
  if (page) return page
  const { width, height } = screen.display.size
  let top = 0
  let bottom = height
  for (const { frame } of browserElements(screen.nodes, browser)) {
    if (frame.y + frame.height / 2 < height / 2) {
      top = Math.max(top, rectBottom(frame))
    } else {
      bottom = Math.min(bottom, frame.y)
    }
  }
  return { x: 0, y: top, width, height: Math.max(0, bottom - top) }
}

/** `touchArea` of a web target. Undefined for an app. */
export function pageTouchArea(screen: WebScreen): Rect | undefined {
  const browser = browserOf(screen.app)
  return browser === undefined ? undefined : touchArea(screen, browser)
}

/**
 * The point to touch an element of a web page: the centre of its part where
 * a touch reaches the page (`touchArea`). An element of the browser itself
 * (`own`) keeps its point. With no part there, it throws: a touch would
 * reach the browser's bar (Safari's address field took the tap of a card
 * under it).
 */
export function aimOnPage(
  screen: WebScreen,
  found: FoundElement,
  own: Browser | undefined,
): FoundElement {
  const browser = browserOf(screen.app)
  if (browser === undefined || own !== undefined) return found
  const part = intersection(found.element.frame, touchArea(screen, browser))
  if (part && part.width > 0 && part.height > 0) {
    return { ...found, point: rectCentre(part) }
  }
  const name = BROWSER_NAMES[browser]
  throw new LoupeError(
    'element_not_found',
    `${describeElement(found.element)} is on the screen, but ${name}'s own bars cover it, so a touch there reaches ${name}, not the page. Scroll it into view with scroll-to, then try again.`,
  )
}

/**
 * A wait that found an element of the browser, not of the page, gets a
 * warning: a "Share" of Safari's toolbar passed a wait for the page's Share
 * before the page showed.
 */
export function withBrowserWarning<
  T extends { element?: Element; warnings?: string[] },
>(result: T, browser: Browser | undefined): T {
  if (browser === undefined || !result.element) return result
  return {
    ...result,
    warnings: [
      ...(result.warnings ?? []),
      `${describeElement(result.element)} is ${BROWSER_NAMES[browser]}'s own, outside the page: the page can still be loading, or have no such element. To wait for the page, wait for a text of it.`,
    ],
  }
}

/**
 * The safe area of a web page, as insets from the screen's edges (D8 and
 * D8a of the plan): the page frame, then the probe's inset of each side
 * where the page reaches the screen's edge. Where it doesn't, the browser
 * keeps the page out of that side, so the probe's inset there isn't the
 * page's (Safari in landscape gives 62 pt on the left and the right of a
 * page that starts at 62 pt).
 */
export function pageSafeArea(
  page: Rect,
  size: Size,
  probe: Insets = NO_INSETS,
  tolerance = 0,
): Insets {
  const top = page.y
  const left = page.x
  const right = size.width - rectRight(page)
  const bottom = size.height - rectBottom(page)
  const at = (gap: number, inset: number) =>
    gap <= tolerance ? Math.max(gap, 0) + inset : gap
  return {
    top: at(top, probe.top),
    right: at(right, probe.right),
    bottom: at(bottom, probe.bottom),
    left: at(left, probe.left),
  }
}

/** A node this far past the page's edge, in dp (pt on iOS), is past it. */
const PAST_PAGE = 0.5

/**
 * The page's nodes in one scroll view at the page's frame, when the
 * document scrolls. Then the rules skip the page's top and bottom edges,
 * as they skip the edges of a scroll view in an app: the row that the
 * page's edge cuts scrolls into view. Chrome marks its WebView as
 * scrollable only then. Safari marks each web view as scrollable, but
 * gives whole frames, so a node past the page's top or bottom says that
 * the document scrolls; with none below, the page shows its end.
 */
function inPageScroll(
  nodes: UiNode[],
  page: Rect,
  screen: WebScreen,
  browser: Browser,
): UiNode[] {
  let scrolls: boolean
  let atEnd = false
  if (browser === 'chrome') {
    scrolls = [...everyNode(screen.nodes)].some(
      (node) => node.type === CHROME_PAGE && node.scrollable === true,
    )
  } else {
    const frames = [...everyNode(nodes)]
      .map((node) => node.frame)
      .filter((frame) => frame.width > 0 && frame.height > 0)
    const below = frames.some(
      (frame) => rectBottom(frame) > rectBottom(page) + PAST_PAGE,
    )
    const above = frames.some((frame) => frame.y < page.y - PAST_PAGE)
    scrolls = below || above
    atEnd = !below
  }
  if (!scrolls) return nodes
  return [
    {
      type: browser === 'chrome' ? CHROME_PAGE : SAFARI_PAGE,
      frame: page,
      scrollable: true,
      scrolledToEnd: atEnd ? true : undefined,
      children: nodes,
    },
  ]
}

/** A web page as the rules see it: its frame, and its own nodes. */
export interface CheckedPage {
  /** Left out when loupe can't find the page: the rules take the screen. */
  page?: Rect
  nodes: UiNode[]
}

/**
 * The page of a web target for the rules; undefined for an app. The rules
 * never take the browser's own nodes: they aren't the page, and its small
 * buttons gave findings that an agent read as defects of the app. With no
 * page frame (Safari with no probe, on a page whose document scrolls), the
 * rules take the page's nodes over the whole screen. With no node of the page in the tree, they get none,
 * and the check gives no pass. `warnings` says why.
 */
export function checkedPageOf(
  screen: WebScreen,
  warnings: string[],
): CheckedPage | undefined {
  const web = webPageOf(screen, warnings)
  if (!web) return undefined
  const nodes = pageNodes(screen.nodes, web.browser)
  if (!web.page) return { nodes: nodes ?? [] }
  if (!nodes) {
    warnings.push(
      "loupe found the page's frame, but not the page in the tree, so the rules checked nothing: the browser's bars aren't the page. Wait for a text of the page, then check again.",
    )
    return { page: web.page, nodes: [] }
  }
  return {
    page: web.page,
    nodes: inPageScroll(nodes, web.page, screen, web.browser),
  }
}
