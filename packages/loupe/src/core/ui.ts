import { z } from 'zod'
import { type Platform, type Rect, round2 } from './units'

export const rectSchema = z.object({
  x: z.number().describe('The left edge, from the left edge of the screen.'),
  y: z.number().describe('The top edge, from the top edge of the screen.'),
  width: z.number().describe('From the left edge to the right edge.'),
  height: z.number().describe('From the top edge to the bottom edge.'),
})

/** A state shows only when it's true, to keep the tree short. */
const state = z.literal(true).optional()

export const uiNodeSchema = z.object({
  type: z
    .string()
    .describe(
      'The class of the view, for example android.widget.TextView. On iOS, the XCUITest element type, for example staticText or button.',
    ),
  text: z
    .string()
    .optional()
    .describe(
      'The text of a text view or a field. On iOS, the words of a static text, or what a field holds.',
    ),
  label: z
    .string()
    .optional()
    .describe(
      'The accessibility label: content-desc on Android. On iOS, the label of an element that is not a static text.',
    ),
  id: z
    .string()
    .optional()
    .describe(
      'The resource-id on Android, the accessibility identifier on iOS: testID in React Native.',
    ),
  hint: z.string().optional().describe('The hint or placeholder of a field.'),
  frame: rectSchema.describe(
    'In dp (pt on iOS), from the top-left corner of the screen.',
  ),
  clickable: state.describe('True when the view takes a tap.'),
  longClickable: state.describe('True when the view takes a long press.'),
  checkable: state.describe(
    'True when the view can be checked, as a checkbox or a switch can.',
  ),
  checked: state.describe('True when the view is checked.'),
  focusable: state.describe('True when the view can take the focus.'),
  focused: state.describe('True when the view has the focus.'),
  scrollable: state.describe('True when the view scrolls.'),
  scrolledToEnd: state.describe(
    'True for a scroll view that shows the end of its content: it can scroll no further down. On iOS it comes from the vertical scroll bar. The Android tree gives no scroll position, so there it comes from the probe, and is left out with none.',
  ),
  selected: state.describe('True when the view is selected, as a tab can be.'),
  password: state.describe('True for a password field.'),
  disabled: state.describe('True when the view is disabled.'),
  get children(): z.ZodOptional<z.ZodArray<typeof uiNodeSchema>> {
    return z
      .array(uiNodeSchema)
      .optional()
      .describe('The views inside this one, each in the same form.')
  },
})

export type UiNode = z.infer<typeof uiNodeSchema>

export type Axis = 'x' | 'y'

const EXPO_GO_ANDROID = 'host.exp.exponent'
const EXPO_GO_IOS = 'host.exp.Exponent'

/** The gear of Expo Go's "Tools" button on iOS, in a window of its own. */
const EXPO_GO_GEAR = 'gearshape.fill'

/**
 * True for a view of the app itself in an Android tree: its class is
 * `android.*`. A node of another class in Expo Go is Expo Go's own.
 */
function isAndroidView(node: UiNode): boolean {
  return node.type.startsWith('android.')
}

/**
 * True for the root of Expo Go's own overlay (the "Tools" button and its
 * label) when the app is Expo Go. A fresh Expo Go shows the label for a few
 * seconds, so the overlay can change while the app keeps still. On Android
 * it's a node whose class isn't `android.*`: the app's views are all
 * `android.*`. On iOS it's the gear image, in a window of its own: the only
 * node there with a label.
 */
export function isExpoGoOverlay(
  node: UiNode,
  app: string | undefined,
  platform: Platform,
): boolean {
  return platform === 'android'
    ? app === EXPO_GO_ANDROID && !isAndroidView(node)
    : app === EXPO_GO_IOS && node.id === EXPO_GO_GEAR
}

/**
 * The shape of XCUITest's scroll bar in its scroll view, in pt (iOS 18.5
 * and 18.6, each bar of the recorded trees): 30 across, 3 from the edge.
 */
const BAR_SIZE = 30
const BAR_GAP = 3
const BAR_SLACK = 1

/**
 * True when `frame` has the shape and place of a scroll bar in `view`. A
 * vertical bar sits at the right edge, or at the left in a right-to-left
 * layout (not in a recorded tree yet); a horizontal one at the bottom.
 */
function hasBarShape(frame: Rect, view: Rect): boolean {
  const near = (value: number, wanted: number) =>
    Math.abs(value - wanted) <= BAR_SLACK
  const left = frame.x - view.x
  const right = view.x + view.width - (frame.x + frame.width)
  const bottom = view.y + view.height - (frame.y + frame.height)
  const vertical =
    near(frame.width, BAR_SIZE) && (near(right, BAR_GAP) || near(left, BAR_GAP))
  const horizontal =
    frame.height <= BAR_SIZE + BAR_SLACK &&
    frame.width > frame.height &&
    near(bottom, BAR_GAP)
  return vertical || horizontal
}

/**
 * True for a scroll indicator that XCUITest adds to the iOS tree, for
 * example "Vertical scroll bar, 1 page": it isn't part of the layout. Its
 * label is in the language of the simulator, so loupe reads the English
 * name, else the shape and place in its scroll view (`parent`).
 */
export function isScrollIndicator(
  node: UiNode,
  platform: Platform,
  parent?: UiNode,
): boolean {
  if (platform !== 'ios' || node.type !== 'other') return false
  if (/^(Vertical|Horizontal) scroll bar, \d+ pages?$/.test(node.label ?? '')) {
    return true
  }
  return (
    parent?.type === 'scrollView' &&
    Boolean(node.label) &&
    hasBarShape(node.frame, parent.frame)
  )
}

/**
 * The axis of a scroll view. On Android it scrolls along x when its class
 * says so, else along y. The iOS tree doesn't name the axis, but XCUITest
 * gives the whole frame of each element, past the view too: a view whose
 * content goes further past its left or right side than past its top or
 * bottom scrolls along x (the carousel of the probe app's overflow
 * pattern, CI run 46291294494), else along y. So one wide text in a long
 * list doesn't make the list horizontal. Content inside a scroll view in
 * it doesn't count.
 */
export function scrollAxisOf(node: UiNode, platform: Platform): Axis {
  if (platform === 'android') {
    if (node.type === WEB_VIEW_NODE) return isOneRow(node) ? 'x' : 'y'
    return /HorizontalScrollView|ViewPager/.test(node.type) ? 'x' : 'y'
  }
  const reach = contentReach(node)
  return reach.x > reach.y + SIDE_TOLERANCE ? 'x' : 'y'
}

/** Half a point: closer than that is rounding. */
const SIDE_TOLERANCE = 0.5

/**
 * The axis that a scroll view can scroll along now, or undefined for an
 * iOS view whose content reaches past it on neither axis: the iOS tree
 * names no axis, and such a view, as a row of buttons that fits, doesn't
 * move. Android gives the axis by class.
 */
export function scrollsAlong(
  node: UiNode,
  platform: Platform,
): Axis | undefined {
  if (platform === 'ios') {
    const reach = contentReach(node)
    if (reach.x <= SIDE_TOLERANCE && reach.y <= SIDE_TOLERANCE) return undefined
  }
  return scrollAxisOf(node, platform)
}

/**
 * The class that Chrome gives to an element of a web page that isn't a
 * text or a control: a scroll view of a page has it too, along either axis.
 */
const WEB_VIEW_NODE = 'android.view.View'

/**
 * True when the content of a scroll view on the screen is one row: two or
 * more elements beside each other, each on the line of the first. Chrome
 * names no axis for a scroll view of a web page, cuts each frame at the
 * view, and gives no size to the content past it, so the row is what shows
 * that the view scrolls along x (the carousel of the probe app's overflow
 * pattern, recorder round 14). Content inside a scroll view in it doesn't
 * count.
 */
function isOneRow(view: UiNode): boolean {
  const leaves: Rect[] = []
  const visit = ({ frame, scrollable, children }: UiNode): void => {
    if (scrollable) return
    if (!children?.length) {
      if (frame.width > 0 && frame.height > 0) leaves.push(frame)
      return
    }
    children.forEach(visit)
  }
  view.children?.forEach(visit)
  const [first] = leaves
  if (!first || leaves.length < 2) return false
  const onLine = leaves.every(
    (frame) =>
      frame.y < first.y + first.height && frame.y + frame.height > first.y,
  )
  return onLine && leaves.some((frame) => frame.x !== first.x)
}

/** How far the content of a view goes past it along each axis, in pt. */
function contentReach(view: UiNode): Record<Axis, number> {
  const { x, y, width, height } = view.frame
  const reach = { x: 0, y: 0 }
  const visit = ({ frame, scrollable, children }: UiNode): void => {
    if (frame.width > 0 && frame.height > 0) {
      reach.x = Math.max(
        reach.x,
        x - frame.x,
        frame.x + frame.width - (x + width),
      )
      reach.y = Math.max(
        reach.y,
        y - frame.y,
        frame.y + frame.height - (y + height),
      )
    }
    if (!scrollable) for (const child of children ?? []) visit(child)
  }
  for (const child of view.children ?? []) visit(child)
  return reach
}

function describeNode(node: UiNode): string {
  const { x, y, width, height } = node.frame
  const parts = [node.type.slice(node.type.lastIndexOf('.') + 1)]
  if (node.id) parts.push(`#${node.id}`)
  if (node.text) parts.push(JSON.stringify(node.text))
  if (node.label) parts.push(`label ${JSON.stringify(node.label)}`)
  parts.push(
    `(${round2(x)}, ${round2(y)}) ${round2(width)} × ${round2(height)}`,
  )
  return parts.join(' ')
}

/** How many nodes a tree has, with the ones inside others. */
export function countNodes(nodes: readonly UiNode[]): number {
  return nodes.reduce(
    (count, { children = [] }) => count + 1 + countNodes(children),
    0,
  )
}

/** An outline for a person: one line for each node, indented by depth. */
export function describeUiTree(nodes: readonly UiNode[]): string[] {
  const lines: string[] = []
  const walk = (node: UiNode, depth: number): void => {
    lines.push(`${'  '.repeat(depth)}${describeNode(node)}`)
    for (const child of node.children ?? []) walk(child, depth + 1)
  }
  for (const node of nodes) walk(node, 0)
  return lines
}
