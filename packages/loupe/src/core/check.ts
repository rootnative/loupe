import { z } from 'zod'
import { type DisplayState, displaySchema } from './display'
import {
  describeElement,
  type Element,
  elementSchema,
  findNode,
  type Selector,
} from './element'
import { LoupeError } from './errors'
import { type CutEdge, cutEdgesIn, inkLinesIn } from './cut-line'
import { ellipsesIn } from './ellipsis'
import { type ColumnSpan, inkColumns } from './ink'
import { EDGES, type Edge, type InsetsReading } from './insets'
import { type Image, type PixelRect } from './png'
import {
  type HitSlop,
  type PageLink,
  type PressableView,
  type TurnedView,
} from './probe'
import {
  type Axis,
  isExpoGoOverlay,
  isScrollIndicator,
  scrollAxisOf,
  type UiNode,
} from './ui'
import {
  containsRect,
  type Insets,
  intersection,
  type Platform,
  type Rect,
  rectBottom,
  rectCentre,
  rectRight,
  round2,
  type Size,
  type Unit,
  unitOf,
} from './units'
import { browserOf } from './web'

export const RULES = [
  'inset',
  'overflow',
  'centred',
  'touch-target',
  'mirrored',
  'truncated',
] as const

export type RuleName = (typeof RULES)[number]

/** The rules that look at a screenshot. */
export const IMAGE_RULES: ReadonlySet<RuleName> = new Set([
  'centred',
  'truncated',
])

/** The smallest touch target: 48 × 48 dp on Android, 44 × 44 pt on iOS. */
export const MIN_TOUCH_TARGET: Readonly<Record<Platform, number>> = {
  android: 48,
  ios: 44,
}

/**
 * A touch target at most this much under the minimum can be whole with a
 * hitSlop, which the tree doesn't show: from 40 dp for 48, as a 40 dp icon
 * button with a 4 dp hitSlop on each side. It gives a warning, no finding.
 */
export const HIT_SLOP_BAND = 8

/** `touch-target` gives it when the probe's `hitSlops` stopped at its limit. */
export const HIT_SLOPS_CUT_WARNING =
  "The app's probe stopped at its limit of views with a hitSlop. An element here with no hitSlop can have one that the probe didn't send."

/**
 * A `touch-target` warning when the screen has a finding but no hitSlop
 * from the probe: a library control, such as a 32 dp chip, can set one.
 */
export const NO_HIT_SLOPS_WARNING =
  "loupe has no hitSlop for this screen: the probe doesn't show on it, or can't read the app's views. A hitSlop can make an element of a finding whole, as a library's chip or icon button often has. Look in the code for one before you change the element's size."

/**
 * A `touch-target` warning for a finding on a link in Safari when the page's
 * probe sent no link boxes: Safari's tree gives a link the frame of its text.
 */
export const NO_LINK_BOXES_WARNING =
  "Safari gives a link the frame of its text, not of its box, and the page's probe sent no link boxes: the page has no probe, or an older one. A link of a finding can be a button with a larger box. Use @rootnative/loupe-probe at the version of loupe, or check the page in Chrome."

/** `touch-target` gives it when the probe's `links` stopped at its limit. */
export const LINKS_CUT_WARNING =
  "The page's probe stopped at its limit of links. A link of a finding here can be a button with a box larger than its text, and the probe didn't send that box."

/** A rule gives it when the probe's `turned` stopped at its limit. */
export const TURNED_CUT_WARNING =
  "The app's probe stopped at its limit of views in a turned view. An element here can be in a turned view that the probe didn't send: then its frame is the box around it, and its numbers can be wrong."

/** `touch-target` gives it when the probe's `pressables` stopped at its limit. */
export const PRESSABLES_CUT_WARNING =
  "The app's probe stopped at its limit of views that take a press which iOS doesn't show. The rule can miss an element here, such as a tab."

/**
 * A `touch-target` warning on iOS when an element is selected, as a tab is,
 * but neither the tree nor the probe says that it takes a press.
 */
export const NO_PRESSABLES_WARNING =
  "An element here is selected, such as a tab, but iOS doesn't show that it takes a press, so the rule didn't check it or the elements beside it. Render <LoupeProbe /> of @rootnative/loupe-probe at the version of loupe, or measure them in the ui tree."

/** `centred` finds an element more than this off centre, in dp. */
export const CENTRE_TOLERANCE = 4

/**
 * A text more than this from the elements on each side, in dp, is aligned
 * to neither of them, so `centred` expects it at the centre of its
 * container.
 */
export const CLEAR_GAP = 24

export const findingSchema = z.object({
  element: elementSchema.describe('The element that the finding is about.'),
  message: z
    .string()
    .describe('What is wrong, with the numbers, for a person.'),
  details: z
    .record(z.string(), z.number())
    .describe('The numbers of the finding, in dp, by name.'),
})

export type Finding = z.infer<typeof findingSchema>

export const ruleResultSchema = z.object({
  rule: z.enum(RULES).describe('The name of the rule.'),
  passed: z
    .boolean()
    .describe('True when the rule ran and found nothing wrong.'),
  ran: z
    .boolean()
    .optional()
    .describe(
      "False when the rule couldn't run, for example inset on an iOS screen with no probe, or mirrored with no element that is on both screens: then it doesn't pass, and its warning says why. Left out when it ran.",
    ),
  checked: z.number().describe('The elements that the rule looked at.'),
  findings: z
    .array(findingSchema)
    .describe('Each element that breaks the rule, with its numbers.'),
  warnings: z
    .array(z.string())
    .optional()
    .describe(
      'Notes that are no finding: an element that you named but the rule could not check, a touch target that a hitSlop can make whole, an element in a turned view, whose frame is only the box around it, a probe that stopped at its limit of views, or the texts that the screen cuts with a "…", which are findings only when you name the truncated rule.',
    ),
})

export type RuleResult = z.infer<typeof ruleResultSchema>

/** One checked screen: the output of `check`, and of each screen of `sweep`. */
export const screenCheckSchema = displaySchema.extend({
  app: z.string().optional().describe('The package of the window in the tree.'),
  safeAreaSource: z
    .enum(['probe', 'dumpsys', 'page', 'none'])
    .describe(
      "Where the safe area comes from, as in `insets`. none: an iOS screen with no probe, where the inset rule doesn't run. page: a web page, where the rules take the page as the screen.",
    ),
  empty: z
    .boolean()
    .optional()
    .describe(
      "True when no element on the screen has text, a label or a touch: a blank, loading or not yet drawn screen. Then the check doesn't pass. Left out when the screen has one.",
    ),
  passed: z.boolean().describe('True when every rule passed.'),
  results: z
    .array(ruleResultSchema)
    .describe(
      'The result of each rule that ran: whether it passed, the elements it checked, its findings with their numbers in dp, and its warnings.',
    ),
  warnings: z
    .array(z.string())
    .describe(
      'What can make the check wrong, about the screen and not one rule: for example a safe area that the probe and the system give differently. Empty when there is none.',
    ),
})

export type ScreenCheck = z.infer<typeof screenCheckSchema>

/** The tree of one screen, as `ui` gives it. Sizes in dp. */
export interface ScreenTree {
  /** The platform of the tree: it says what a node's type means. */
  platform: Platform
  display: DisplayState
  /** The package of the window in the tree. */
  app?: string
  nodes: readonly UiNode[]
  /** The layout direction, from the probe. */
  direction?: 'ltr' | 'rtl'
  /**
   * The part of the screen that the rules take as the screen: the page of a
   * web target, in dp. The whole screen when left out.
   */
  area?: Rect
}

/** One screen, as the rules see it. */
export interface CheckedScreen extends ScreenTree {
  /** The safe area, and on Android the shapes of the cutout. */
  insets: Pick<InsetsReading, 'safeArea' | 'cutoutRects'>
  /**
   * A screenshot of the same screen, in px. `centred` finds the ink of a
   * text in it; with no image, it takes the whole frame as the ink.
   * `truncated` finds the "…" of a cut text in it.
   */
  image?: Image
  /** The views with a hitSlop, from the probe. The tree doesn't show it. */
  hitSlops?: readonly HitSlop[]
  /** True when the probe's `hitSlops` stopped at its limit. */
  hitSlopsCut?: boolean
  /**
   * The views in a turned view, from the probe. The tree gives each of them
   * the box around it.
   */
  turned?: readonly TurnedView[]
  /** True when the probe's `turned` stopped at its limit. */
  turnedCut?: boolean
  /**
   * The views that take a press which the iOS tree doesn't show, from the
   * probe. None: the probe doesn't give them.
   */
  pressables?: readonly PressableView[]
  /** True when the probe's `pressables` stopped at its limit. */
  pressablesCut?: boolean
  /**
   * On a web page, the links whose box is larger than their text, from the
   * probe, in dp. Safari's tree gives a link the frame of its text.
   */
  links?: readonly PageLink[]
  /** True when the probe's `links` stopped at its limit. */
  linksCut?: boolean
}

export interface CheckOptions {
  /** Elements that must be at the centre of their container (`centred`). */
  centred?: readonly Selector[]
  /** The same screen in the other layout direction (`mirrored`). */
  mirrorOf?: ScreenTree
  /**
   * True when the caller names `truncated`: then each cut text is a finding.
   * Else it's a warning, because an app can cut a text on purpose.
   */
  failTruncated?: boolean
}

/** One node, with what the rules need to know about where it sits. */
interface Placed {
  node: UiNode
  siblings: readonly UiNode[]
  /** The axes of the scroll views around it. */
  scrollAxes: ReadonlySet<Axis>
  /** The scroll views around it: the axis, and the part that shows. */
  scrollViews: readonly ScrollView[]
  /**
   * True when the nearest scroll view around it along y shows the end of its
   * content (`scrolledToEnd`): it can't scroll the node up from the bottom.
   */
  atScrollEnd: boolean
  /**
   * The part of its frame that shows: on the screen, and inside each scroll
   * view around it. Null when no part shows. XCUITest gives the whole frame
   * of a row that its scroll view hides.
   */
  shown: Rect | null
}

interface ScrollView {
  axis: Axis
  shown: Rect
}

/**
 * Each node that the rules can look at. In Expo Go, the subtree of its own
 * overlay (the "Tools" button) is left out, and so are the scroll
 * indicators of an iOS tree.
 */
function place(screen: ScreenTree): Placed[] {
  const placed: Placed[] = []
  const walk = (
    nodes: readonly UiNode[],
    scrollAxes: ReadonlySet<Axis>,
    scrollViews: readonly ScrollView[],
    clip: Rect | null,
    parent?: UiNode,
    atScrollEnd = false,
  ): void => {
    for (const node of nodes) {
      if (
        isExpoGoOverlay(node, screen.app, screen.platform) ||
        isScrollIndicator(node, screen.platform, parent)
      ) {
        continue
      }
      const shown = clip && intersection(node.frame, clip)
      placed.push({
        node,
        siblings: nodes,
        scrollAxes,
        scrollViews,
        atScrollEnd,
        shown,
      })
      if (!node.scrollable) {
        walk(
          node.children ?? [],
          scrollAxes,
          scrollViews,
          clip,
          node,
          atScrollEnd,
        )
        continue
      }
      const axis = scrollAxisOf(node, screen.platform)
      walk(
        node.children ?? [],
        new Set([...scrollAxes, axis]),
        shown ? [...scrollViews, { axis, shown }] : scrollViews,
        shown,
        node,
        axis === 'y' ? node.scrolledToEnd === true : atScrollEnd,
      )
    }
  }
  walk(screen.nodes, new Set(), [], screenRect(screen))
  return placed
}

function toElement({ type, text, label, id, frame }: UiNode): Element {
  return { type, text, label, id, frame }
}

/** The warning of a screen with no element that a rule can look at. */
export const EMPTY_SCREEN_WARNING =
  'No element on the screen has text, a label or a touch: the screen can be blank, loading, or not drawn yet, so loupe gives it no pass. Wait until the screen shows, then check it again.'

/**
 * True when no element that shows on the screen has text, a label or a
 * touch: each rule would pass it with nothing checked.
 */
export function isEmptyScreen(screen: ScreenTree): boolean {
  return !place(screen).some(
    ({ node, shown }) => shown !== null && matters(node),
  )
}

/**
 * The verdict of a screen: it passes when each rule ran and passed, and
 * the screen has an element that a rule can look at.
 */
export function verdictOf(
  screen: ScreenTree,
  results: readonly RuleResult[],
  warnings: readonly string[],
): Pick<ScreenCheck, 'passed' | 'empty' | 'warnings'> {
  const empty = isEmptyScreen(screen)
  return {
    passed: !empty && results.every((result) => result.passed),
    ...(empty ? { empty } : {}),
    warnings: empty ? [...warnings, EMPTY_SCREEN_WARNING] : [...warnings],
  }
}

/** Text, a label or a touch: a person can read it or use it. */
function matters(node: UiNode): boolean {
  return Boolean(
    node.text || node.label || node.clickable || node.longClickable,
  )
}

/** Half a pixel, in dp: less is rounding. */
function tolerance(screen: ScreenTree): number {
  return 0.5 / screen.display.scale
}

const AXIS_OF: Record<Edge, Axis> = {
  top: 'y',
  bottom: 'y',
  left: 'x',
  right: 'x',
}

/** How far the frame reaches past each edge of `inner`, in dp; 0 or more. */
function reachPast(frame: Rect, inner: Rect): Record<Edge, number> {
  return {
    top: Math.max(0, inner.y - frame.y),
    right: Math.max(0, frame.x + frame.width - (inner.x + inner.width)),
    bottom: Math.max(0, frame.y + frame.height - (inner.y + inner.height)),
    left: Math.max(0, inner.x - frame.x),
  }
}

/** The edges of `area` that the frame touches, to half a pixel. */
function edgesTouched(frame: Rect, area: Rect, screen: ScreenTree): Edge[] {
  const near = tolerance(screen)
  return EDGES.filter((edge) => {
    switch (edge) {
      case 'top':
        return frame.y <= area.y + near
      case 'left':
        return frame.x <= area.x + near
      case 'right':
        return frame.x + frame.width >= area.x + area.width - near
      case 'bottom':
        return frame.y + frame.height >= area.y + area.height - near
    }
  })
}

function screenRect(screen: ScreenTree): Rect {
  return screen.area ?? { x: 0, y: 0, ...screen.display.size }
}

/**
 * The part of the screen that the tree covers: the top nodes, inside the
 * screen. On API 30 it is shorter than the screen along the long side
 * (round 5), and a node past it is cut there or has no size.
 */
function treeArea(screen: ScreenTree): Rect {
  const frames = screen.nodes
    .map((node) => intersection(node.frame, screenRect(screen)))
    .filter((frame): frame is Rect => frame !== null)
  if (frames.length === 0) return screenRect(screen)
  const x = Math.min(...frames.map((frame) => frame.x))
  const y = Math.min(...frames.map((frame) => frame.y))
  return {
    x,
    y,
    width: Math.max(...frames.map((frame) => frame.x + frame.width)) - x,
    height: Math.max(...frames.map((frame) => frame.y + frame.height)) - y,
  }
}

function name(node: UiNode): string {
  return describeElement(toElement(node))
}

/**
 * True for a node with text, a label or a touch that covers the whole
 * screen: a scrim, or the region that closes a menu on an outside press.
 * Where the tree ends short of the screen (API 30), it covers the tree.
 */
export function isOverlay(node: UiNode, screen: ScreenTree): boolean {
  return (
    matters(node) &&
    [screenRect(screen), treeArea(screen)].some(
      (area) => edgesTouched(node.frame, area, screen).length === EDGES.length,
    )
  )
}

/**
 * True for the tab bar of iOS (UIKit's `UITabBar`). UIKit gives the bar's
 * own frame the strip under the home indicator, and keeps its items above
 * it. So the bar fills the bottom inset on purpose, and only its items
 * tell whether the layout is right.
 */
function isTabBar(node: UiNode, screen: ScreenTree): boolean {
  return screen.platform === 'ios' && node.type === 'tabBar'
}

/**
 * The edges of the screen that a surface fills on purpose: the panel of a
 * drawer or a sheet, or the background of a bar. A surface is a view with
 * only a label, no text and no touch, that holds smaller elements. Each of
 * those tells whether the layout is right. The frames tell what it holds:
 * the Android tree can give the children of a view beside it. None for a
 * view that isn't a surface.
 */
function surfaceEdges(
  node: UiNode,
  placed: readonly Placed[],
  screen: ScreenTree,
): Edge[] {
  if (node.text || node.clickable || node.longClickable) return []
  const near = tolerance(screen)
  const holds = placed.some(
    ({ node: other, shown }) =>
      shown !== null &&
      matters(other) &&
      containsRect(node.frame, other.frame, near) &&
      !containsRect(other.frame, node.frame, near),
  )
  return holds
    ? [screenRect(screen), treeArea(screen)].flatMap((area) =>
        edgesTouched(node.frame, area, screen),
      )
    : []
}

/**
 * The overlays with a label and a touch, in tree order, so the top one is
 * last: the scrim of a sheet, or the region that closes a menu. A
 * full-screen touch with no label, such as a wrapper that hides the
 * keyboard, isn't one.
 */
export function labelledOverlays(screen: ScreenTree): UiNode[] {
  return place(screen)
    .map(({ node }) => node)
    .filter(
      (node) =>
        Boolean(node.label) &&
        (node.clickable || node.longClickable) &&
        isOverlay(node, screen),
    )
}

/**
 * `inset`: an element with text, a label or a touch reaches past the safe
 * area into a bar or the cutout. Only the part that shows counts (`shown`).
 * Inside a scroll view, the edges along its axis don't count: content
 * scrolls under the bars on purpose. The bottom edge counts again when the
 * scroll view shows the end of its content (`scrolledToEnd`): there nothing
 * scrolls the element out from under the bar. An overlay (`isOverlay`)
 * covers the insets on purpose, so only what it holds counts. An iOS tab bar
 * (`isTabBar`) fills the bottom inset on purpose too, so only its items
 * count. The same goes for the panel of a drawer or a sheet at the edges of
 * the screen that it touches (`surfaceEdges`). An element in a turned view
 * gives a warning (`splitTurned`).
 */
export function checkInset(screen: CheckedScreen): RuleResult {
  const { size } = screen.display
  const { safeArea, cutoutRects } = screen.insets
  const safe = {
    x: safeArea.left,
    y: safeArea.top,
    width: size.width - safeArea.left - safeArea.right,
    height: size.height - safeArea.top - safeArea.bottom,
  }
  const near = tolerance(screen)
  const placed = place(screen)
  const checked = placed.filter(
    (item): item is Placed & { shown: Rect } =>
      matters(item.node) &&
      item.shown !== null &&
      !isOverlay(item.node, screen) &&
      !isTabBar(item.node, screen),
  )

  const found = checked.flatMap(
    ({ node, scrollAxes, scrollViews, atScrollEnd, shown }): Found[] => {
      const reach = reachPast(shown, safe)
      const reached = EDGES.filter(
        (edge) =>
          reach[edge] > near &&
          (!scrollAxes.has(AXIS_OF[edge]) ||
            (edge === 'bottom' && atScrollEnd)),
      )
      if (reached.length === 0) return []
      const filled = surfaceEdges(node, placed, screen)
      const edges = reached.filter((edge) => !filled.includes(edge))
      if (edges.length === 0) return []
      const overCutout = (cutoutRects ?? []).some(
        (rect) => intersection(shown, rect) !== null,
      )
      const parts = edges.map(
        (edge) =>
          `${round2(reach[edge])} ${unitOf(screen.platform)} into the ${edge} inset`,
      )
      return [
        {
          node,
          scrollViews,
          finding: {
            element: toElement(node),
            message: `${name(node)} reaches ${parts.join(' and ')}${overCutout ? ', over the cutout' : ''}.`,
            details: Object.fromEntries([
              ...edges.map((edge) => [edge, reach[edge]]),
              ...(overCutout ? [['cutout', 1]] : []),
            ]),
          },
        },
      ]
    },
  )
  const { findings, warnings } = splitTurned(found, screen)
  return {
    rule: 'inset',
    passed: findings.length === 0,
    checked: checked.length,
    findings,
    ...(warnings.length > 0 ? { warnings } : {}),
  }
}

/** The text of a node and of each node in it, joined with a space. */
function textInside(node: UiNode): string {
  return everyNode([node])
    .map((each) => each.text)
    .filter((text): text is string => Boolean(text))
    .join(' ')
    .replace(/\s+/g, ' ')
    .trim()
}

/**
 * A text with no icon-font glyph. An icon font draws its glyphs from the
 * Unicode private-use areas. The probe's text holds the glyph of an icon in
 * a button, but the tree can leave it out, and the glyph can come only
 * after the font loads.
 */
function withoutGlyphs(text: string | undefined): string {
  return (text ?? '')
    .replace(/\p{Co}/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

/** The names of an element that a view's text in the probe can match. */
function namesOf(node: UiNode): string[] {
  return [node.label, node.text, textInside(node)]
    .map(withoutGlyphs)
    .filter(Boolean)
}

/** The hitSlops of the views that match an element. */
interface SlopMatch {
  /** The smallest on each side. */
  least: Insets
  /** The largest on each side. */
  most: Insets
  /** How many views match. */
  count: number
  /** True when the views that match give different hitSlops. */
  differ: boolean
}

/**
 * A view of the probe whose frame on the screen is this close to the
 * element's frame, on each edge, is the element, in dp (pt on iOS):
 * Android's frames are whole px, and the probe's node is 1 px.
 */
const SAME_FRAME = 2

function isSameFrame(a: Rect, b: Rect): boolean {
  return (
    Math.abs(a.x - b.x) <= SAME_FRAME &&
    Math.abs(a.y - b.y) <= SAME_FRAME &&
    Math.abs(a.width - b.width) <= SAME_FRAME &&
    Math.abs(a.height - b.height) <= SAME_FRAME
  )
}

/** True when a view of the probe and an element have one name in common. */
function isNamedAs(
  { id, label, text }: PressableView | TurnedView,
  node: UiNode,
): boolean {
  return (
    (id !== undefined && id === node.id) ||
    (label !== undefined && label === node.label) ||
    (text !== undefined && namesOf(node).includes(withoutGlyphs(text)))
  )
}

/**
 * True for an element that takes a press which the iOS tree doesn't show,
 * from the probe: the same name and the same size. The place doesn't count,
 * because a scroll moves the views and the probe doesn't report again. The
 * text inside a pressable has its words too, but it's no target of its own.
 */
function takesHiddenPress(node: UiNode, screen: CheckedScreen): boolean {
  if (node.type === 'staticText') return false
  const { width, height } = node.frame
  return Boolean(
    screen.pressables?.some(
      (view) =>
        view.frame !== undefined &&
        Math.abs(view.frame.width - width) <= SAME_FRAME &&
        Math.abs(view.frame.height - height) <= SAME_FRAME &&
        isNamedAs(view, node),
    ),
  )
}

/**
 * True for an element in a turned view, from the probe. A name alone counts
 * only for a view with no frame: another element can have the same name. An
 * animation can turn the view between the reads of the probe and the tree,
 * which changes its box but not its centre, so with the name the same centre
 * is enough. uiautomator cuts a frame at the screen and at a scroll view,
 * and the probe doesn't, so both frames are cut before loupe compares them.
 */
function isTurned(
  { node, scrollViews }: Pick<Placed, 'node' | 'scrollViews'>,
  screen: CheckedScreen,
): boolean {
  if (!screen.turned?.length) return false
  const clip = scrollViews.at(-1)?.shown ?? screenRect(screen)
  const own = intersection(node.frame, clip)
  const centre = rectCentre(node.frame)
  return screen.turned.some((view) => {
    const { frame } = view
    const named = isNamedAs(view, node)
    if (!frame) return named
    const cut = intersection(frame, clip)
    if (own && cut && isSameFrame(own, cut)) return true
    const other = rectCentre(frame)
    return (
      named &&
      Math.abs(centre.x - other.x) <= SAME_FRAME &&
      Math.abs(centre.y - other.y) <= SAME_FRAME
    )
  })
}

/** A finding, with the place of its element in the tree. */
interface Found extends Pick<Placed, 'node' | 'scrollViews'> {
  finding: Finding
}

/**
 * The findings of a rule about an edge, less the ones on an element in a
 * turned view: each of those is a warning. Its frame is the box around it,
 * and a round or a turned shape can end before the edge of that box.
 */
function splitTurned(
  found: readonly Found[],
  screen: CheckedScreen,
): { findings: Finding[]; warnings: string[] } {
  const findings: Finding[] = []
  const warnings: string[] = []
  for (const item of found) {
    if (isTurned(item, screen)) {
      warnings.push(
        `${item.finding.message} It's in a turned view, so these numbers are of the box around it, and what shows can end before that box. So loupe gives no finding: look at the edge in a screenshot.`,
      )
    } else {
      findings.push(item.finding)
    }
  }
  if (screen.turnedCut && findings.length > 0) warnings.push(TURNED_CUT_WARNING)
  return { findings, warnings }
}

/** One warning line for all the touch targets in a turned view. */
function turnedWarning(targets: readonly UiNode[], min: number, unit: Unit) {
  const [first] = targets
  const rule = `The tree gives only the box around it, so the element itself can be smaller. A touch target needs ${min} × ${min} ${unit}: look in the code for its size.`
  if (targets.length === 1 && first) {
    return `${name(first)} is in a turned view, with a box of ${round2(first.frame.width)} × ${round2(first.frame.height)} ${unit}. ${rule}`
  }
  const listed = targets.slice(0, SLOP_NAMES).map(name).join(', ')
  const more = targets.length - SLOP_NAMES
  return `${targets.length} touch targets are in a turned view: ${listed}${more > 0 ? `, and ${more} more` : ''}. ${rule.replace('around it', 'around each')}`
}

/**
 * True for a view of the probe that can be the element by its name. The
 * probe can have read a view before a scroll brought it to the screen:
 * then its frame is outside the screen, and its size is the element's. A
 * view that stays outside, such as an item of a closed drawer, can have the
 * name of an element of another size. An axis on which the tree can have
 * cut the element (`clipped`) doesn't count.
 */
function canBeElement(
  { frame }: HitSlop,
  node: UiNode,
  screen: ScreenTree,
  clipped: ReadonlySet<Axis>,
): boolean {
  if (!frame || intersection(frame, screenRect(screen))) return true
  const { width, height } = node.frame
  return (
    (clipped.has('x') || Math.abs(frame.width - width) <= SAME_FRAME) &&
    (clipped.has('y') || Math.abs(frame.height - height) <= SAME_FRAME)
  )
}

/**
 * The hitSlop that the probe gives for the element: by its testID, else its
 * label, else the text in it. A match by a name that is more exact wins, so
 * a button with its own label doesn't take the hitSlop of other buttons
 * with its text. Of the views with that name, the ones whose frame on the
 * screen is the element's win (three "Send" buttons with three hitSlops).
 * With none there, such as a view that measures larger than the element
 * that the UI tree gives, or a probe that gives no frames, each view with
 * that name counts, when it can be the element (`canBeElement`). When no
 * name matches, the views whose frame is the element's count: the tree can
 * show no name for a view whose name the probe has, such as a `nativeID` on
 * iOS or a text of icon glyphs only.
 */
function hitSlopOf(
  node: UiNode,
  screen: CheckedScreen,
  clipped: ReadonlySet<Axis>,
): SlopMatch | undefined {
  const hitSlops = screen.hitSlops?.filter((view) =>
    canBeElement(view, node, screen, clipped),
  )
  if (!hitSlops?.length) return undefined
  const names = namesOf(node)
  const named = [
    hitSlops.filter(({ id }) => id !== undefined && id === node.id),
    hitSlops.filter(({ label }) => label !== undefined && label === node.label),
    hitSlops.filter(
      ({ text }) => text !== undefined && names.includes(withoutGlyphs(text)),
    ),
  ].find((tier) => tier.length > 0)
  const atFrame = (views: readonly HitSlop[]) =>
    views.filter(
      ({ frame }) => frame !== undefined && isSameFrame(frame, node.frame),
    )
  const here = atFrame(named ?? hitSlops)
  const matches = here.length > 0 || !named ? here : named
  if (matches.length === 0) return undefined
  const sides = (pick: (...values: number[]) => number): Insets => ({
    top: pick(...matches.map(({ slop }) => slop.top)),
    right: pick(...matches.map(({ slop }) => slop.right)),
    bottom: pick(...matches.map(({ slop }) => slop.bottom)),
    left: pick(...matches.map(({ slop }) => slop.left)),
  })
  const least = sides(Math.min)
  const most = sides(Math.max)
  return {
    least,
    most,
    count: matches.length,
    differ: EDGES.some((edge) => least[edge] !== most[edge]),
  }
}

/** True for a link in Safari's tree, which has the frame of its text. */
function isSafariLink(node: UiNode, screen: ScreenTree): boolean {
  return node.type === 'link' && browserOf(screen.app) === 'safari'
}

/**
 * The size of a Safari link's box, from the page's probe: by its label,
 * else the text in it; with more than one match, the smallest on each
 * axis. Undefined for a link whose box is its text: the probe leaves it out.
 */
function linkBoxOf(
  node: UiNode,
  links: readonly PageLink[] | undefined,
): Size | undefined {
  if (!links?.length) return undefined
  const names = namesOf(node)
  const matches = [
    links.filter(({ label }) => label !== undefined && label === node.label),
    links.filter(
      ({ text }) => text !== undefined && names.includes(withoutGlyphs(text)),
    ),
  ].find((tier) => tier.length > 0)
  if (!matches) return undefined
  return {
    width: Math.min(...matches.map(({ width }) => width)),
    height: Math.min(...matches.map(({ height }) => height)),
  }
}

/**
 * The axes on which a scroll view around the element can have cut its
 * frame: uiautomator clips a node to the part of its scroll view that
 * shows. XCUITest gives the whole frame, so on iOS none.
 */
function scrollClippedAxes(
  frame: Rect,
  scrollViews: readonly ScrollView[],
  screen: ScreenTree,
): Axis[] {
  if (screen.platform !== 'android') return []
  return scrollViews
    .filter(({ axis, shown }) =>
      edgesTouched(frame, shown, screen).some((edge) => AXIS_OF[edge] === axis),
    )
    .map(({ axis }) => axis)
}

/**
 * One pixel, in dp, and a hair more for float error. Layout rounds each
 * edge of a frame to a pixel, so a size can lose up to 1 px: 48 dp at 2.75
 * px per dp can be 131 px, 47.64 dp.
 */
function sizeRounding(screen: ScreenTree): number {
  return 1.001 / screen.display.scale
}

/** True when `text` holds `words` as whole words, and more. */
function holdsWords(text: string, words: string): boolean {
  if (text.length <= words.length) return false
  const escaped = words.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  return new RegExp(
    `(^|[^\\p{L}\\p{N}])${escaped}($|[^\\p{L}\\p{N}])`,
    'u',
  ).test(text)
}

/**
 * The text around an element in a sentence: a node whose frame holds the
 * element's frame, and whose text holds the element's name as whole words,
 * and more. WCAG 2.5.8 exempts a target in a sentence from the size rule,
 * and a link made 44 pt high breaks its line.
 */
function sentenceAround(
  node: UiNode,
  placed: readonly Placed[],
  tolerance: number,
): UiNode | undefined {
  const names = namesOf(node)
  return placed.find(({ node: other }) => {
    if (other === node || !other.text) return false
    const words = withoutGlyphs(other.text)
    return (
      containsRect(other.frame, node.frame, tolerance) &&
      names.some((each) => holdsWords(words, each))
    )
  })?.node
}

/** A target in a sentence, and the text around it. */
interface InlineTarget {
  node: UiNode
  sentence: UiNode
}

/** The characters of a sentence that a warning quotes. */
const SENTENCE_QUOTE = 60

/** One warning line for all the targets in a sentence on the screen. */
function inlineWarning(
  targets: readonly InlineTarget[],
  min: number,
  unit: Unit,
) {
  const rule = `WCAG 2.5.8 exempts a target in a sentence from the size rule, so loupe gives no finding. A target on its own needs ${min} × ${min} ${unit}.`
  const [first] = targets
  if (targets.length === 1 && first) {
    const { node, sentence } = first
    const words = withoutGlyphs(sentence.text)
    const quote =
      words.length > SENTENCE_QUOTE
        ? `${words.slice(0, SENTENCE_QUOTE - 1).trimEnd()}…`
        : words
    return `${name(node)} is ${round2(node.frame.width)} × ${round2(node.frame.height)} ${unit}, in the text ${JSON.stringify(quote)}. ${rule}`
  }
  const listed = targets
    .slice(0, SLOP_NAMES)
    .map(({ node }) => name(node))
    .join(', ')
  const more = targets.length - SLOP_NAMES
  return `${targets.length} targets are in a sentence: ${listed}${more > 0 ? `, and ${more} more` : ''}. ${rule}`
}

/**
 * `touch-target`: an element that takes a touch is smaller than 48 dp on
 * an axis (44 pt on iOS). On an axis where it touches the edge of the screen or of the
 * tree, uiautomator may have clipped it, so that axis doesn't count. The
 * same on the axis of a scroll view whose edge it touches. A
 * hitSlop that the probe gives counts in the size. A target in a sentence
 * (`sentenceAround`) is a warning. With no hitSlop, from 40 dp up
 * (`HIT_SLOP_BAND`) it's a warning: a hitSlop can make it whole. When views
 * with different hitSlops match and only the largest makes it whole, it's a
 * warning too: loupe can't tell which view it is. With a finding and no
 * hitSlop from the probe for the screen, a warning says so. In Safari, a
 * link takes the size of its box from the page's probe (`linkBoxOf`):
 * Safari's tree gives it the frame of its text. A finding on a Safari link
 * with no box gives a warning when the probe sent no boxes, or stopped at
 * its limit. A size up to 1 px short is rounding (`sizeRounding`). An
 * element in a turned view (`isTurned`) gives a warning, also when it
 * passes: a turn makes the box larger, never smaller, so a finding stays.
 * On iOS, the tree doesn't show that a tab, a radio button or a `Pressable`
 * with no role takes a press: the probe gives those (`takesHiddenPress`).
 * With none from the probe, a selected element there gives a warning.
 */
export function checkTouchTarget(screen: CheckedScreen): RuleResult {
  const placed = place(screen)
  const takesTouch = (node: UiNode) =>
    Boolean(node.clickable || node.longClickable) ||
    takesHiddenPress(node, screen)
  const checked = placed.filter(
    ({ node, shown }) => shown !== null && takesTouch(node),
  )
  const near = sizeRounding(screen)
  const areas = [screenRect(screen), treeArea(screen)]
  const findings: Finding[] = []
  const slopped = new Map<string, SlopGroup>()
  const min = MIN_TOUCH_TARGET[screen.platform]
  const unit = unitOf(screen.platform)
  const differing: string[] = []
  const inline: InlineTarget[] = []
  const turned: UiNode[] = []
  const missesPresses =
    screen.platform === 'ios' &&
    !screen.area &&
    !screen.pressables &&
    placed.some(
      ({ node, shown }) =>
        shown !== null &&
        node.selected &&
        !takesTouch(node) &&
        namesOf(node).length > 0,
    )
  let unmatched = false
  let boxless = false

  for (const { node, scrollViews } of checked) {
    const clipped = new Set([
      ...areas
        .flatMap((area) => edgesTouched(node.frame, area, screen))
        .map((edge) => AXIS_OF[edge]),
      ...scrollClippedAxes(node.frame, scrollViews, screen),
    ])
    const safariLink = isSafariLink(node, screen)
    const box = safariLink ? linkBoxOf(node, screen.links) : undefined
    const { width, height } = box ?? node.frame
    const match = hitSlopOf(node, screen, clipped)
    const measure = (slop: Insets | undefined) => {
      const touch = {
        width: width + (slop ? slop.left + slop.right : 0),
        height: height + (slop ? slop.top + slop.bottom : 0),
      }
      const trusted = [
        ...(clipped.has('x') ? [] : [touch.width]),
        ...(clipped.has('y') ? [] : [touch.height]),
      ]
      return { touch, smallest: Math.min(...trusted) }
    }
    const { touch, smallest } = measure(match?.least)
    const inTurned = isTurned({ node, scrollViews }, screen)
    if (smallest >= min - near) {
      if (inTurned) turned.push(node)
      continue
    }
    const sentence = sentenceAround(node, placed, near)
    if (sentence) {
      inline.push({ node, sentence })
      continue
    }
    if (inTurned) turned.push(node)
    if (!match) unmatched = true

    if (!match && smallest >= min - HIT_SLOP_BAND - near) {
      const slop = (min - smallest) / 2
      const key = [width, height, slop].map(round2).join(' ')
      const group = slopped.get(key) ?? { width, height, slop, names: [] }
      group.names.push(name(node))
      slopped.set(key, group)
      continue
    }
    if (match?.differ) {
      const largest = measure(match.most)
      if (largest.smallest >= min - near) {
        differing.push(
          `${name(node)} is ${round2(width)} × ${round2(height)} ${unit}. ${match.count} views of the probe match its name, with different hitSlops: they make it ${round2(touch.width)} × ${round2(touch.height)} ${unit} to ${round2(largest.touch.width)} × ${round2(largest.touch.height)} ${unit}. loupe can't tell which view it is, so it gives no finding. Give each view its own testID.`,
        )
        continue
      }
    }
    const withSlop = match
      ? `, ${round2(touch.width)} × ${round2(touch.height)} ${unit} with its hitSlop`
      : ''
    const ofBox = box
      ? ` (its box; Safari gives the frame of its text, ${round2(node.frame.width)} × ${round2(node.frame.height)} ${unit})`
      : ''
    if (safariLink && !box) boxless = true
    findings.push({
      element: toElement(node),
      message: `${name(node)} is ${round2(width)} × ${round2(height)} ${unit}${ofBox}${withSlop}; a touch target needs ${min} × ${min} ${unit}.`,
      details: {
        width,
        height,
        min,
        ...(match
          ? { touchWidth: touch.width, touchHeight: touch.height }
          : {}),
      },
    })
  }
  const warnings = [
    ...(inline.length > 0 ? [inlineWarning(inline, min, unit)] : []),
    ...[...slopped.values()].map((group) => slopWarning(group, unit)),
    ...differing,
    ...(turned.length > 0 ? [turnedWarning(turned, min, unit)] : []),
    ...(screen.turnedCut && checked.length > 0 ? [TURNED_CUT_WARNING] : []),
    ...(screen.pressablesCut ? [PRESSABLES_CUT_WARNING] : []),
    ...(missesPresses ? [NO_PRESSABLES_WARNING] : []),
    ...(screen.hitSlopsCut && unmatched ? [HIT_SLOPS_CUT_WARNING] : []),
    ...(!screen.hitSlops && findings.length > 0 ? [NO_HIT_SLOPS_WARNING] : []),
    ...(boxless && !screen.links ? [NO_LINK_BOXES_WARNING] : []),
    ...(boxless && screen.linksCut ? [LINKS_CUT_WARNING] : []),
  ]
  return {
    rule: 'touch-target',
    passed: findings.length === 0,
    checked: checked.length,
    findings,
    ...(warnings.length > 0 ? { warnings } : {}),
  }
}

/** The elements of one size that a hitSlop can make whole. */
interface SlopGroup {
  width: number
  height: number
  /** The hitSlop on each side that makes the smallest axis whole. */
  slop: number
  names: string[]
}

/** The names that a warning for many elements of one size lists. */
const SLOP_NAMES = 5

/** One warning line for each size, so a row of like buttons is one line. */
function slopWarning({ width, height, slop, names }: SlopGroup, unit: Unit) {
  const size = `${round2(width)} × ${round2(height)} ${unit}`
  const made = `${round2(width + 2 * slop)} × ${round2(height + 2 * slop)} ${unit}`
  const slopSize = `hitSlop of ${round2(slop)} ${unit} on each side`
  if (names.length === 1) {
    return `${names.join('')} is ${size}; a ${slopSize} makes it ${made}, but the tree doesn't show hitSlop.`
  }
  const listed = names.slice(0, SLOP_NAMES).join(', ')
  const more = names.length - SLOP_NAMES
  return `${names.length} elements are ${size}: ${listed}${more > 0 ? `, and ${more} more` : ''}. A ${slopSize} makes each ${made}, but the tree doesn't show hitSlop.`
}

/**
 * True when two frames sit in one row (for a left or right edge) or one
 * column (for a top or bottom edge): the same size across that line, to
 * 1 dp, and overlapping on it.
 */
function inLine(a: Rect, b: Rect, edge: Edge): boolean {
  const across: { start: 'x' | 'y'; size: 'width' | 'height' } =
    AXIS_OF[edge] === 'x'
      ? { start: 'y', size: 'height' }
      : { start: 'x', size: 'width' }
  const { start, size } = across
  return (
    Math.abs(a[size] - b[size]) <= 1 &&
    a[start] < b[start] + b[size] &&
    b[start] < a[start] + a[size]
  )
}

/** The size of a frame along the axis of an edge. */
function sizeAlong(frame: Rect, edge: Edge): number {
  return AXIS_OF[edge] === 'x' ? frame.width : frame.height
}

/**
 * How much shorter than its siblings an element must be, in dp, to count
 * as cut. Chrome gives the frame of a web element with its far edge up to
 * 1 CSS px out (recorder round 13: three buttons of 48 px come as 129, 129
 * and, at the screen edge, 125 px at scale 2.625), so on a web page a
 * sibling can be 1.5 dp longer than an element that isn't cut.
 */
function cutSlack(screen: ScreenTree): number {
  return screen.area ? 2 : 1
}

/**
 * `overflow`: an element is cut at an edge of the screen. uiautomator clips
 * each element to the screen, so loupe can tell only from the siblings: an
 * element that touches a screen edge and is shorter along that axis than
 * two or more siblings in its row (or column) of its type, which agree on
 * one size, is cut. XCUITest gives the whole frame, past the edge, so loupe
 * measures only the part that shows (`shown`): the same rule then holds on
 * iOS. A scroll view that cuts an element isn't an edge of the screen.
 * Inside a scroll view, its axis doesn't count. On API 30 the tree can end
 * before the screen edge; there this rule sees nothing. An element in a
 * turned view gives a warning (`splitTurned`).
 */
export function checkOverflow(screen: CheckedScreen): RuleResult {
  const placed = place(screen)
  const shownOf = new Map(placed.map(({ node, shown }) => [node, shown]))
  const checked = placed.filter(
    (item): item is Placed & { shown: Rect } =>
      matters(item.node) && item.shown !== null,
  )

  const found = checked.flatMap(
    ({ node, siblings, scrollAxes, scrollViews, shown }): Found[] => {
      for (const edge of edgesTouched(shown, screenRect(screen), screen)) {
        if (scrollAxes.has(AXIS_OF[edge])) continue
        const sizes = siblings
          .filter(
            (sibling) =>
              sibling !== node &&
              sibling.type === node.type &&
              matters(sibling) &&
              Boolean(shownOf.get(sibling)) &&
              inLine(node.frame, sibling.frame, edge),
          )
          .map((sibling) => sizeAlong(sibling.frame, edge))
        const full = Math.max(...sizes)
        const same = sizes.filter((size) => full - size <= 1).length
        const visible = sizeAlong(shown, edge)
        if (same >= 2 && visible < full - cutSlack(screen)) {
          return [
            {
              node,
              scrollViews,
              finding: {
                element: toElement(node),
                message: `${name(node)} is cut at the ${edge} edge of the screen: ${round2(visible)} ${unitOf(screen.platform)} shows, and its siblings are ${round2(full)} ${unitOf(screen.platform)}.`,
                details: { visible, siblings: full },
              },
            },
          ]
        }
      }
      return []
    },
  )
  const { findings, warnings } = splitTurned(found, screen)
  return {
    rule: 'overflow',
    passed: findings.length === 0,
    checked: checked.length,
    findings,
    ...(warnings.length > 0 ? { warnings } : {}),
  }
}

function everyNode(nodes: readonly UiNode[]): UiNode[] {
  return nodes.flatMap((node) => [node, ...everyNode(node.children ?? [])])
}

function toPixelRect(frame: Rect, scale: number): PixelRect {
  const x = Math.round(frame.x * scale)
  const y = Math.round(frame.y * scale)
  return {
    x,
    y,
    width: Math.round(rectRight(frame) * scale) - x,
    height: Math.round((frame.y + frame.height) * scale) - y,
  }
}

/**
 * The columns where the element shows, in dp: its ink in the screenshot,
 * with the other elements that draw over or under its frame masked. Its
 * frame when there is no screenshot, or no ink in it.
 */
function inkOf(
  node: UiNode,
  screen: CheckedScreen,
  drawn: readonly UiNode[],
): ColumnSpan {
  const { frame } = node
  const whole = { from: frame.x, to: rectRight(frame) }
  if (!screen.image) return whole
  const { scale } = screen.display
  const own = new Set(everyNode([node]))
  const masks = drawn
    .filter(
      (other) =>
        !own.has(other) &&
        intersection(other.frame, frame) !== null &&
        !containsRect(other.frame, frame, tolerance(screen)),
    )
    .map((other) => toPixelRect(other.frame, scale))
  const span = inkColumns(screen.image, toPixelRect(frame, scale), masks)
  return span ? { from: span.from / scale, to: span.to / scale } : whole
}

/** Where an element shows along x, what is beside it, and what holds it. */
interface Centring {
  ink: ColumnSpan
  /** The nearest element on each side, in its row. */
  left?: UiNode
  right?: UiNode
  /** The smallest element that holds it and those two. */
  container: UiNode
  /** Each element on each side, in its row, inside the container. */
  lefts: UiNode[]
  rights: UiNode[]
}

function centringOf(
  node: UiNode,
  screen: CheckedScreen,
  placed: readonly Placed[],
  drawn: readonly UiNode[],
): Centring | null {
  const near = tolerance(screen)
  const { frame } = node
  const ink = inkOf(node, screen, drawn)
  const own = new Set(everyNode([node]))
  const beside = placed
    .filter((item) => item.shown !== null)
    .map((item) => item.node)
    .filter(
      (other) =>
        !own.has(other) &&
        matters(other) &&
        !containsRect(other.frame, frame, near) &&
        other.frame.y < frame.y + frame.height &&
        frame.y < other.frame.y + other.frame.height,
    )
  const lefts = beside.filter(
    (other) => rectRight(other.frame) <= ink.from + near,
  )
  const rights = beside.filter((other) => other.frame.x >= ink.to - near)
  const left = lefts.reduce<UiNode | undefined>(
    (best, other) =>
      !best || rectRight(other.frame) > rectRight(best.frame) ? other : best,
    undefined,
  )
  const right = rights.reduce<UiNode | undefined>(
    (best, other) => (!best || other.frame.x < best.frame.x ? other : best),
    undefined,
  )

  const held = [frame, left?.frame, right?.frame].filter(
    (rect): rect is Rect => rect !== undefined,
  )
  const area = (rect: Rect) => rect.width * rect.height
  const container = placed
    .map((item) => item.node)
    .filter(
      (other) =>
        !own.has(other) &&
        held.every((rect) => containsRect(other.frame, rect, near)),
    )
    .reduce<UiNode | undefined>(
      (best, other) =>
        !best || area(other.frame) < area(best.frame) ? other : best,
      undefined,
    )
  if (!container) return null

  const inside = (other: UiNode) =>
    containsRect(container.frame, other.frame, near)
  return {
    ink,
    left,
    right,
    container,
    lefts: lefts.filter(inside),
    rights: rights.filter(inside),
  }
}

/**
 * True when the frame ends where the tree ends, short of the screen: on
 * API 30 the tree can stop before the screen edge, and cut the frame there.
 */
function cutByTree(frame: Rect, screen: CheckedScreen): boolean {
  const area = treeArea(screen)
  const whole = screenRect(screen)
  const near = tolerance(screen)
  const shortLeft = area.x > whole.x + near
  const shortRight = rectRight(area) < rectRight(whole) - near
  return (
    (shortLeft && frame.x <= area.x + near) ||
    (shortRight && rectRight(frame) >= rectRight(area) - near)
  )
}

/** From the container's centre to the ink's centre, in dp; negative is left. */
function offCentre({ ink, container }: Centring): number {
  const { x, width } = container.frame
  return (ink.from + ink.to) / 2 - (x + width / 2)
}

function describeOff(off: number, container: UiNode, unit: Unit): string {
  return `${round2(Math.abs(off))} ${unit} ${off < 0 ? 'left' : 'right'} of the centre of its container, ${name(container)}`
}

/**
 * How far `other` is above or below the frame, in dp. None when the two
 * share a row.
 */
function gapAboveOrBelow(
  frame: Rect,
  other: Rect,
  near: number,
): number | undefined {
  if (other.y >= rectBottom(frame) - near) return other.y - rectBottom(frame)
  if (rectBottom(other) <= frame.y + near) return frame.y - rectBottom(other)
  return undefined
}

/**
 * True when the text is the caption of an element right above or below it,
 * within `CLEAR_GAP`: its ink is centred on that element, so it's aligned
 * to it, not to the row. A text is no such element: a title and a subtitle
 * can be off the centre together.
 */
function isCaption(
  node: UiNode,
  ink: ColumnSpan,
  placed: readonly Placed[],
  screen: ScreenTree,
): boolean {
  const near = tolerance(screen)
  const { frame } = node
  const centre = (ink.from + ink.to) / 2
  const own = new Set(everyNode([node]))
  return placed.some(({ node: other, shown }) => {
    if (!shown || own.has(other) || other.text) return false
    if (containsRect(other.frame, frame, near)) return false
    const gap = gapAboveOrBelow(frame, other.frame, near)
    if (gap === undefined || gap > CLEAR_GAP) return false
    const otherCentre = other.frame.x + other.frame.width / 2
    return Math.abs(otherCentre - centre) <= CENTRE_TOLERANCE
  })
}

/** Two lines of one column start, or end, this close to each other, in dp. */
const SAME_EDGE = 2

/**
 * True when the text is a line of a column of texts that start, or end, at
 * one edge: a text right above or below it, within `CLEAR_GAP`, has its ink
 * at the same edge, and its centre somewhere else. Such a text is aligned
 * to that edge, as the title and the supporting text of a card. What sits
 * beside the column can be another part of the layout, such as a
 * navigation rail or the next card, so the rule doesn't expect the text at
 * the centre between them. Two lines with one centre can be centred on
 * each other: they stay in the rule.
 */
function isLineOfColumn(
  node: UiNode,
  ink: ColumnSpan,
  placed: readonly Placed[],
  screen: CheckedScreen,
  drawn: readonly UiNode[],
): boolean {
  const near = tolerance(screen)
  const { frame } = node
  const centre = (ink.from + ink.to) / 2
  const own = new Set(everyNode([node]))
  return placed.some(({ node: other, shown }) => {
    if (!shown || own.has(other) || !other.text) return false
    if (containsRect(other.frame, frame, near)) return false
    const gap = gapAboveOrBelow(frame, other.frame, near)
    if (gap === undefined || gap > CLEAR_GAP) return false
    if (other.frame.x > ink.to || rectRight(other.frame) < ink.from) {
      return false
    }
    const line = inkOf(other, screen, drawn)
    const sameEdge =
      Math.abs(line.from - ink.from) <= SAME_EDGE ||
      Math.abs(line.to - ink.to) <= SAME_EDGE
    return (
      sameEdge &&
      Math.abs((line.from + line.to) / 2 - centre) > CENTRE_TOLERANCE
    )
  })
}

/**
 * True when the text's ink isn't at the centre of its own box: the text is
 * aligned to the start or the end of that box, as the title of a small top
 * app bar. The box is the text's node when that node fills the space between
 * its neighbours, within `CLEAR_GAP`. Safari gives a text the frame of its
 * glyphs, not of its box (recorder round 13: a title 108 pt wide in a box of
 * 210 pt), so in Safari the box is the space between the neighbours. Text at
 * the centre of its box stays in the rule.
 */
function isAlignedInOwnBox(
  node: UiNode,
  { ink, left, right }: Centring,
  screen: ScreenTree,
): boolean {
  if (!left || !right) return false
  const { frame } = node
  const space = { from: rectRight(left.frame), to: right.frame.x }
  const fills =
    frame.x - space.from <= CLEAR_GAP &&
    space.to - rectRight(frame) <= CLEAR_GAP
  const box: ColumnSpan | undefined =
    browserOf(screen.app) === 'safari'
      ? space
      : fills
        ? { from: frame.x, to: rectRight(frame) }
        : undefined
  if (!box) return false
  const inkCentre = (ink.from + ink.to) / 2
  return Math.abs(inkCentre - (box.from + box.to) / 2) > CENTRE_TOLERANCE
}

/**
 * True when the element beside the text is another entry of one list, as
 * the entries of a legend: a text of the same type, on the same line and of
 * the same height, that takes no touch. A list of entries starts at one end;
 * it isn't centred.
 */
function isOtherEntry(node: UiNode, other: UiNode): boolean {
  return (
    Boolean(other.text) &&
    other.type === node.type &&
    !other.clickable &&
    !other.longClickable &&
    Math.abs(other.frame.y - node.frame.y) <= 1 &&
    Math.abs(other.frame.height - node.frame.height) <= 1
  )
}

function centreDetails(
  centring: Centring,
  off: number,
): Record<string, number> {
  const { ink, container } = centring
  return {
    offCentre: off,
    centre: (ink.from + ink.to) / 2,
    containerCentre: container.frame.x + container.frame.width / 2,
  }
}

/**
 * `centred`: a text that sits between an element on its left and one on its
 * right, more than `CLEAR_GAP` from both, is aligned to neither, so it must
 * be at the centre of its container: the smallest element that holds it and
 * those two. Its place is its ink in the screenshot: a wide frame can hold
 * text centred in that frame, off the container's centre. A row of like
 * items (its type on both sides), a text aligned in its own box
 * (`isAlignedInOwnBox`), an entry of a list (`isOtherEntry`), a caption
 * (`isCaption`), a line of a column (`isLineOfColumn`) and a horizontal
 * scroll view are left out.
 * Each element in `options.centred` is checked against its container
 * whatever sits beside it.
 */
export function checkCentred(
  screen: CheckedScreen,
  options: CheckOptions = {},
): RuleResult {
  const placed = place(screen)
  const drawn = everyNode(screen.nodes)
  const findings: Finding[] = []
  const warnings: string[] = []
  let checked = 0

  const named = new Set(
    (options.centred ?? []).map((selector) =>
      findNode(
        screen.nodes,
        selector,
        screen.display.size,
        'Name one by another selector.',
      ),
    ),
  )
  for (const node of named) {
    const centring = centringOf(node, screen, placed, drawn)
    if (!centring) {
      warnings.push(
        `No element holds ${name(node)}, so it has no centre to be at.`,
      )
      continue
    }
    if (cutByTree(centring.container.frame, screen)) {
      warnings.push(
        `loupe can't find the centre of the container of ${name(node)}: the tree ends short of the screen there.`,
      )
      continue
    }
    checked += 1
    const off = offCentre(centring)
    if (Math.abs(off) > CENTRE_TOLERANCE) {
      findings.push({
        element: toElement(node),
        message: `${name(node)} is ${describeOff(off, centring.container, unitOf(screen.platform))}.`,
        details: centreDetails(centring, off),
      })
    }
  }

  for (const { node, scrollAxes, shown } of placed) {
    if (named.has(node) || !node.text || scrollAxes.has('x')) continue
    if (!shown) continue
    const centring = centringOf(node, screen, placed, drawn)
    if (!centring?.left || !centring.right) continue
    const { ink, left, right, lefts, rights, container } = centring
    const likeItems =
      lefts.some((other) => other.type === node.type) &&
      rights.some((other) => other.type === node.type)
    const leftGap = ink.from - rectRight(left.frame)
    const rightGap = right.frame.x - ink.to
    if (likeItems || leftGap <= CLEAR_GAP || rightGap <= CLEAR_GAP) continue
    if (isAlignedInOwnBox(node, centring, screen)) continue
    if (isOtherEntry(node, left) || isOtherEntry(node, right)) continue
    if (isCaption(node, ink, placed, screen)) continue
    if (isLineOfColumn(node, ink, placed, screen, drawn)) continue
    if (cutByTree(container.frame, screen)) continue
    checked += 1
    const off = offCentre(centring)
    if (Math.abs(off) > CENTRE_TOLERANCE) {
      findings.push({
        element: toElement(node),
        message: `${name(node)} sits between ${name(left)} and ${name(right)}, clear of both, but ${describeOff(off, container, unitOf(screen.platform))}.`,
        details: { ...centreDetails(centring, off), leftGap, rightGap },
      })
    }
  }

  return {
    rule: 'centred',
    passed: findings.length === 0,
    checked,
    findings,
    ...(warnings.length > 0 ? { warnings } : {}),
  }
}

/** `mirrored` finds an edge more than this from its mirrored place, in dp. */
export const MIRROR_TOLERANCE = 1

/** The warning of `mirrored` when it had nothing to compare. */
export const NO_PAIR_WARNING =
  "The mirrored rule didn't run: no element has the same id, label or text on both screens, once on each, so there was nothing to compare. When the two directions show two languages, give the elements a testID, and save the other screen again."

const KEYS = ['id', 'label', 'text'] as const

/**
 * Pairs each element here with the same element there: by id, else by
 * label, else by text; the value must be once on each screen.
 */
function pairs(
  here: readonly UiNode[],
  there: readonly UiNode[],
): [UiNode, UiNode][] {
  const counts = (nodes: readonly UiNode[], key: (typeof KEYS)[number]) => {
    const count = new Map<string, UiNode[]>()
    for (const node of nodes) {
      const value = node[key]
      if (value) count.set(value, [...(count.get(value) ?? []), node])
    }
    return count
  }
  const tables = KEYS.map((key) => ({
    key,
    here: counts(here, key),
    there: counts(there, key),
  }))
  return here.flatMap((node): [UiNode, UiNode][] => {
    for (const table of tables) {
      const value = node[table.key]
      if (!value) continue
      const mine = table.here.get(value) ?? []
      const theirs = table.there.get(value) ?? []
      if (mine.length === 1 && theirs.length === 1 && theirs[0]) {
        return [[node, theirs[0]]]
      }
    }
    return []
  })
}

/**
 * The left and right edges of a frame, or null for an edge that touches
 * the screen or the end of the tree: uiautomator clips a frame there, so
 * that edge isn't known.
 */
function knownEdges(
  frame: Rect,
  screen: ScreenTree,
): { left: number | null; right: number | null } {
  const touched = new Set(
    [screenRect(screen), treeArea(screen)].flatMap((area) =>
      edgesTouched(frame, area, screen),
    ),
  )
  return {
    left: touched.has('left') ? null : frame.x,
    right: touched.has('right') ? null : rectRight(frame),
  }
}

function describeSpan(from: number, to: number, unit: Unit): string {
  return `${round2(from)}–${round2(to)} ${unit}`
}

/** A place along x, with the edges that are known. */
interface Span {
  left: number
  right: number
  knownLeft: boolean
  knownRight: boolean
}

/**
 * `mirrored`: each element sits where the other layout direction puts it,
 * mirrored about the centre of the safe area: the cutout stays on its side
 * of the screen in both directions. An element that reaches into a side
 * inset in either direction ignores the safe area, so it can mirror about
 * the centre of the screen too (`inset` reports it). An element that the
 * other direction centres on the screen can stay where it is. Elements
 * pair up by id, label or text (once on each screen); an edge that touches
 * the screen or the end of the tree isn't compared. With no pair, the rule
 * doesn't run: a pass would hide each defect of the screen.
 *
 * The rule can't tell which direction is wrong, so LTR (from the probe) is
 * the reference, and a finding is about the RTL screen; with no probe, the
 * saved screen is the reference.
 */
export function checkMirrored(
  screen: CheckedScreen,
  { mirrorOf }: CheckOptions = {},
): RuleResult {
  if (!mirrorOf) {
    throw new LoupeError(
      'invalid_input',
      'The mirrored rule needs the same screen in the other direction.',
    )
  }
  const near = tolerance(screen)
  const unit = unitOf(screen.platform)
  const { width } = screen.display.size
  const { safeArea } = screen.insets
  const insideSafe = (frame: Rect) =>
    frame.x >= safeArea.left - near &&
    rectRight(frame) <= width - safeArea.right + near
  const elements = (tree: ScreenTree) =>
    place(tree)
      .filter(({ node, shown }) => matters(node) && shown !== null)
      .map(({ node }) => node)

  const liveIsReference =
    screen.direction === 'ltr' && mirrorOf.direction !== 'ltr'
  const [subject, reference] = liveIsReference
    ? [mirrorOf, screen]
    : [screen, mirrorOf]
  const labelOf = (tree: ScreenTree) =>
    tree.direction?.toUpperCase() ??
    (tree === screen ? 'this screen' : 'the saved screen')
  const there = labelOf(reference).replace(/^t/, 'T')
  const live = elements(screen)
  const saved = elements(mirrorOf)

  const paired = liveIsReference ? pairs(saved, live) : pairs(live, saved)
  if (paired.length === 0) {
    return {
      rule: 'mirrored',
      passed: false,
      ran: false,
      checked: 0,
      findings: [],
      warnings: [NO_PAIR_WARNING],
    }
  }

  let checked = 0
  const findings = paired.flatMap(([node, other]): Finding[] => {
    const from = other.frame.x
    const to = rectRight(other.frame)
    const otherEdges = knownEdges(other.frame, reference)
    const mirror = (centre: number): Span => ({
      left: 2 * centre - to,
      right: 2 * centre - from,
      knownLeft: otherEdges.right !== null,
      knownRight: otherEdges.left !== null,
    })
    const expected = mirror((safeArea.left + width - safeArea.right) / 2)
    const onCentre =
      otherEdges.left !== null &&
      otherEdges.right !== null &&
      Math.abs((from + to) / 2 - width / 2) <= MIRROR_TOLERANCE
    const candidates = [
      expected,
      ...(onCentre
        ? [{ left: from, right: to, knownLeft: true, knownRight: true }]
        : []),
      ...(!insideSafe(node.frame) || !insideSafe(other.frame)
        ? [mirror(width / 2)]
        : []),
    ]

    const edges = knownEdges(node.frame, subject)
    const offsets = (span: Span) => [
      ...(span.knownLeft && edges.left !== null
        ? [Math.abs(edges.left - span.left)]
        : []),
      ...(span.knownRight && edges.right !== null
        ? [Math.abs(edges.right - span.right)]
        : []),
    ]
    if (offsets(expected).length === 0) return []
    checked += 1
    const fits = candidates.some((span) =>
      offsets(span).every((off) => off <= MIRROR_TOLERANCE),
    )
    if (fits) return []
    return [
      {
        element: toElement(node),
        message: `${name(node)} sits at ${describeSpan(node.frame.x, rectRight(node.frame), unit)} in ${labelOf(subject)}. ${there} puts it at ${describeSpan(from, to, unit)}, so mirrored it belongs at ${describeSpan(expected.left, expected.right, unit)}.`,
        details: {
          from: node.frame.x,
          to: rectRight(node.frame),
          expectedFrom: expected.left,
          expectedTo: expected.right,
          referenceFrom: from,
          referenceTo: to,
        },
      },
    ]
  })

  return {
    rule: 'mirrored',
    passed: findings.length === 0,
    checked,
    findings,
  }
}

/** A text that itself has the dots, such as "Loading…". */
const OWN_DOTS = /…|⋯|\.\.\./

/** The most cut texts that the warning names. */
const CUT_NAMES = 5

/**
 * The texts that the screen cuts: the tree gives the whole text, and the
 * screenshot shows a "…" in it (`numberOfLines`, or `text-overflow` on the
 * web). A "…" belongs to the smallest element that holds it: the frame of a
 * card shows the "…" of each text in it, and on iOS the tree can have the
 * button of the card beside its texts.
 */
/** A text that the screen cuts at the top or the bottom of a line. */
interface CutLine {
  node: UiNode
  edge: CutEdge
  /** Where the cut is, in dp. */
  y: number
}

/**
 * The part of each text that the views around it leave: its frame inside
 * the frame of each element that holds it in the tree.
 */
function boxesInParents(nodes: readonly UiNode[]): Map<UiNode, Rect | null> {
  const boxes = new Map<UiNode, Rect | null>()
  const walk = (list: readonly UiNode[], clip: Rect | null | undefined) => {
    for (const node of list) {
      const box =
        clip === undefined ? node.frame : clip && intersection(node.frame, clip)
      boxes.set(node, box)
      walk(node.children ?? [], box)
    }
  }
  walk(nodes, undefined)
  return boxes
}

/** A text with no space that the screen shows on more than one line. */
interface BrokenWord {
  node: UiNode
  lines: number
}

/**
 * The texts whose own ink the screenshot shows, each with its box in px.
 * Left out, because the screenshot can't tell: a text that its scroll view
 * shows only in part, a text that an element with a name or a touch covers,
 * and a text of a web page, whose frame is the box of its glyphs. An
 * element that comes before the text in the tree and holds all of it is
 * under the text: the card that Fabric puts beside its own texts. Each
 * other one can cover it, as a sticky header does, which comes before the
 * rows that it covers.
 */
function textsInSight(
  screen: CheckedScreen,
  placed: readonly Placed[],
  texts: readonly { node: UiNode; shown: Rect }[],
): { node: UiNode; box: Rect }[] {
  if (screen.area || browserOf(screen.app)) return []
  const near = tolerance(screen)
  const boxes = boxesInParents(screen.nodes)
  const order = new Map(placed.map(({ node }, index) => [node, index]))
  const drawn = placed
    .map(({ node }) => node)
    .filter((node) => node.clickable || everyNode([node]).some(matters))
  return texts.flatMap(({ node, shown }) => {
    const box = boxes.get(node)
    if (!node.text || !box || !containsRect(shown, node.frame, near)) return []
    const own = new Set(everyNode([node]))
    const at = order.get(node) ?? 0
    const covered = drawn.some((other) => {
      if (own.has(other)) return false
      const isUnder =
        (order.get(other) ?? 0) < at && containsRect(other.frame, box, near)
      if (isUnder) return false
      const part = intersection(other.frame, box)
      return part !== null && part.width > near && part.height > near
    })
    return covered ? [] : [{ node, box }]
  })
}

/**
 * The texts that the screen cuts at the top or the bottom of a line
 * (`cutEdgesIn`).
 */
function cutLines(
  screen: CheckedScreen,
  image: Image,
  texts: readonly { node: UiNode; box: Rect }[],
): CutLine[] {
  const { scale } = screen.display
  return texts.flatMap(({ node, box }) =>
    cutEdgesIn(image, toPixelRect(box, scale)).map((edge) => ({
      node,
      edge,
      y: round2(edge === 'top' ? box.y : rectBottom(box)),
    })),
  )
}

/**
 * The texts with no space in them that the screen shows on two lines or
 * more: a figure such as "1,23,456.70" with its last digit on the next
 * line reads as two numbers. The tree gives the text whole, on one frame.
 */
function brokenWords(
  screen: CheckedScreen,
  image: Image,
  texts: readonly { node: UiNode; box: Rect }[],
): BrokenWord[] {
  const { scale } = screen.display
  return texts.flatMap(({ node, box }) => {
    const words = node.text?.trim() ?? ''
    if (words.length < 2 || /\s/.test(words)) return []
    const lines = inkLinesIn(image, toPixelRect(box, scale))
    return lines > 1 ? [{ node, lines }] : []
  })
}

export function checkTruncated(
  screen: CheckedScreen,
  { failTruncated = false }: CheckOptions = {},
): RuleResult {
  const { image } = screen
  if (!image) {
    return {
      rule: 'truncated',
      passed: false,
      ran: false,
      checked: 0,
      findings: [],
      warnings: [
        "The truncated rule didn't run: it finds a cut text in a screenshot, and there is none.",
      ],
    }
  }
  const { scale } = screen.display
  const wordsOf = (node: UiNode) => node.text || node.label || node.hint
  const placed = place(screen)
  const named = placed.flatMap(({ node, shown }) => {
    const words = wordsOf(node)
    return shown &&
      words &&
      !/image/i.test(node.type) &&
      !everyNode(node.children ?? []).some(wordsOf)
      ? [{ node, shown, hasDots: OWN_DOTS.test(words) }]
      : []
  })
  const checked = named.filter(({ hasDots }) => !hasDots)
  const areaOf = ({ width, height }: Rect) => width * height
  const cut = checked.flatMap(({ node, shown }) => {
    const [dots] = ellipsesIn(image, toPixelRect(shown, scale), scale)
      .map((rect) => ({
        x: rect.x / scale,
        y: rect.y / scale,
        width: rect.width / scale,
        height: rect.height / scale,
      }))
      .filter(
        (rect) =>
          !named.some(
            (other) =>
              areaOf(other.shown) < areaOf(shown) &&
              containsRect(other.shown, rect, tolerance(screen)),
          ),
      )
    return dots ? [{ node, x: round2(dots.x), y: round2(dots.y) }] : []
  })
  const withDots = new Set(cut.map(({ node }) => node))
  const inSight = textsInSight(screen, placed, checked).filter(
    ({ node }) => !withDots.has(node),
  )
  const lines = cutLines(screen, image, inSight)
  const broken = brokenWords(screen, image, inSight)
  const findings = [
    ...cut.map(({ node, x, y }) => ({
      element: toElement(node),
      message: `${name(node)} is cut: the screen shows it with a "…" at (${x}, ${y}).`,
      details: { x, y },
    })),
    ...lines.map(({ node, edge, y }) => ({
      element: toElement(node),
      message: `${name(node)} is cut at the ${edge} of a line, at y ${y}: its own box is lower than the line, or a view around it clips it.`,
      details: { y },
    })),
    ...broken.map(({ node, lines: count }) => ({
      element: toElement(node),
      message: `${name(node)} has no space in it, and the screen breaks it into ${count} lines: it reads as ${count} texts.`,
      details: { lines: count },
    })),
  ]
  const brokenNames = broken
    .slice(0, CUT_NAMES)
    .map(({ node, lines: count }) => `${name(node)} (${count} lines)`)
  const moreBroken =
    broken.length > CUT_NAMES ? `; and ${broken.length - CUT_NAMES} more` : ''
  const lineNames = lines
    .slice(0, CUT_NAMES)
    .map(({ node, edge, y }) => `${name(node)} at the ${edge} (y ${y})`)
  const moreLines =
    lines.length > CUT_NAMES ? `; and ${lines.length - CUT_NAMES} more` : ''
  const names = cut
    .slice(0, CUT_NAMES)
    .map(({ node, x, y }) => `${name(node)} at (${x}, ${y})`)
  const more =
    cut.length > CUT_NAMES ? `; and ${cut.length - CUT_NAMES} more` : ''
  return {
    rule: 'truncated',
    passed: !failTruncated || findings.length === 0,
    checked: checked.length,
    findings: failTruncated ? findings : [],
    ...((cut.length > 0 || lines.length > 0 || broken.length > 0) &&
    !failTruncated
      ? {
          warnings: [
            ...(cut.length > 0
              ? [
                  `The screen cuts ${cut.length === 1 ? 'a text' : `${cut.length} texts`} with a "…": ${names.join('; ')}${more}. An app can do that on purpose, so it's no finding. To make it one, name truncated in rules.`,
                ]
              : []),
            ...(lines.length > 0
              ? [
                  `The screen cuts ${lines.length === 1 ? 'a text' : `${lines.length} texts`} at the top or the bottom of a line: ${lineNames.join('; ')}${moreLines}. The box of the text is lower than its line, or a view around it clips it. It's no finding by default. To make it one, name truncated in rules.`,
                ]
              : []),
            ...(broken.length > 0
              ? [
                  `The screen breaks ${broken.length === 1 ? 'a text' : `${broken.length} texts`} with no space into two lines or more: ${brokenNames.join('; ')}${moreBroken}. A figure or a word then reads as two. A long word can break on purpose, so it's no finding by default. To make it one, name truncated in rules.`,
                ]
              : []),
          ],
        }
      : {}),
  }
}

export const RULE_CHECKS: Record<
  RuleName,
  (screen: CheckedScreen, options?: CheckOptions) => RuleResult
> = {
  inset: checkInset,
  overflow: checkOverflow,
  centred: checkCentred,
  'touch-target': checkTouchTarget,
  mirrored: checkMirrored,
  truncated: checkTruncated,
}

/** The rules of a comma list, such as "inset,overflow". */
export function rulesOf(text: string | undefined): RuleName[] {
  if (text === undefined) return [...RULES]
  const names = text.split(',').map((part) => part.trim())
  const unknown = names.filter(
    (part) => !(RULES as readonly string[]).includes(part),
  )
  if (unknown.length > 0 || names.length === 0) {
    throw new LoupeError(
      'invalid_input',
      `${unknown.map((part) => JSON.stringify(part)).join(', ')} isn't a rule. The rules: ${RULES.join(', ')}.`,
    )
  }
  return [...new Set(names as RuleName[])]
}

/** One line for each rule, and one for each finding, for a person. */
export function describeResults(results: readonly RuleResult[]): string[] {
  return results.flatMap(
    ({ rule, passed, ran, checked, findings, warnings }) => [
      ran === false
        ? `${rule}: fail (it didn't run)`
        : `${rule}: ${passed ? 'pass' : 'fail'} (${checked} elements${passed ? '' : `, ${findings.length} findings`})`,
      ...findings.map((finding) => `  ${finding.message}`),
      ...(warnings ?? []).map((warning) => `  Warning: ${warning}`),
    ],
  )
}
