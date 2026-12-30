import {
  PROBE_PREFIX,
  type ProbeFrame,
  type ProbeHitSlop,
  type ProbeInsets,
  type ProbeLastView,
  type ProbeScroll,
  type ProbeView,
} from './report'

/** The fields of a React fiber that the walk reads. */
interface Fiber {
  tag: number
  /** For a host view, its native name, such as `RCTView`. */
  type?: unknown
  memoizedProps: unknown
  /**
   * For a host view: on the web, its DOM element; in the New Architecture,
   * an object whose `node` is the view's node in Fabric's tree.
   */
  stateNode?: unknown
  child: Fiber | null
  sibling: Fiber | null
}

/** The part of Fabric's native module, a global in the New Architecture, that the probe uses. */
export interface FabricUIManager {
  measureInWindow(
    node: unknown,
    callback: (x: number, y: number, width: number, height: number) => void,
  ): void
}

interface DomElement {
  getBoundingClientRect(): {
    left: number
    top: number
    width: number
    height: number
  }
}

function isDomElement(node: object): node is DomElement {
  return (
    typeof (node as Partial<DomElement>).getBoundingClientRect === 'function'
  )
}

const round2 = (value: number) => Math.round(value * 100) / 100

/**
 * A host view's frame in the window, in pt or dp; on the web, in CSS px of
 * the browser's view. Only where a read gives it in the same call: on the
 * web, and in the New Architecture, where Fabric measures the newest
 * layout of the node and calls back at once. The old architecture calls
 * back later, so there the frame is undefined, as for a view of no size.
 */
export function frameOf(
  fiber: Fiber,
  manager: FabricUIManager | undefined,
): ProbeFrame | undefined {
  const node = fiber.stateNode
  if (typeof node !== 'object' || node === null) return undefined
  let frame: ProbeFrame | undefined
  if (isDomElement(node)) {
    const { left, top, width, height } = node.getBoundingClientRect()
    frame = { x: left, y: top, width, height }
  } else if (manager && 'node' in node) {
    manager.measureInWindow(node.node, (x, y, width, height) => {
      frame = { x, y, width, height }
    })
  }
  if (!frame || !(frame.width > 0 && frame.height > 0)) return undefined
  return {
    x: round2(frame.x),
    y: round2(frame.y),
    width: round2(frame.width),
    height: round2(frame.height),
  }
}

/** True for a frame with no part in a window of `size`. */
function isOutside(
  frame: ProbeFrame,
  size: { width: number; height: number },
): boolean {
  return (
    frame.x + frame.width <= 0 ||
    frame.y + frame.height <= 0 ||
    frame.x >= size.width ||
    frame.y >= size.height
  )
}

/**
 * How far a view is outside a window of `size`. Below 0 for a view that
 * shows a part, and for one with no frame.
 */
function distanceOutside(
  frame: ProbeFrame | undefined,
  size: { width: number; height: number } | undefined,
): number {
  if (!frame || !size || !isOutside(frame, size)) return -1
  return Math.max(
    -(frame.x + frame.width),
    frame.x - size.width,
    -(frame.y + frame.height),
    frame.y - size.height,
  )
}

/**
 * Each view once, `limit` at most: the ones in the window first, then the
 * nearest to it. A scroll brings those into the window with no commit of
 * React, so the probe doesn't read the views again, and a report of only
 * the window would miss them.
 */
function nearest<View extends { frame?: ProbeFrame }>(
  views: readonly View[],
  limit: number,
  window: { width: number; height: number } | undefined,
): {
  views: View[]
  /** True when a view is left out. */
  cut: boolean
  /** True when a view in the window is left out. */
  windowCut: boolean
} {
  const once = new Map(views.map((view) => [JSON.stringify(view), view]))
  const sorted = [...once.values()]
    .map((view) => ({ view, distance: distanceOutside(view.frame, window) }))
    .sort((a, b) => a.distance - b.distance)
  const next = sorted[limit]
  return {
    views: sorted.slice(0, limit).map(({ view }) => view),
    cut: next !== undefined,
    windowCut: next !== undefined && next.distance < 0,
  }
}

/** The React DevTools hook that React Native installs in development. */
interface DevToolsHook {
  renderers?: Map<number, unknown>
  getFiberRoots?: (rendererId: number) => Set<{ current: Fiber | null }>
}

// React's numbers for a host view and for a run of raw text.
const HOST_COMPONENT = 5
const HOST_TEXT = 6

/** The most views that the report holds, so the label stays small. */
export const MAX_HIT_SLOPS = 200

/** The most views in turned views that the report holds. */
export const MAX_TURNED = 50

/** The most views that take a press that the report holds. */
export const MAX_PRESSABLES = 100

/** The most scroll views that the report holds. */
export const MAX_SCROLLS = 10

/** The most views at the end of a scroll view that the report holds. */
const MAX_LAST = 3

/** The most views at the end of a scroll view that the probe measures. */
const MAX_LAST_MEASURED = 20

/**
 * The roles that iOS shows as a button. React Native gives no trait to a tab,
 * a radio button, a checkbox or a menu item, so XCUITest gives them the type
 * `other`, as it does a `Pressable` with no role.
 */
const BUTTON_ROLES = new Set<unknown>(['button', 'togglebutton'])

/** A text input: its native names on iOS and Android, and its DOM elements. */
const TEXT_INPUTS = new Set([
  'RCTSinglelineTextInputView',
  'RCTMultilineTextInputView',
  'AndroidTextInput',
  'input',
  'textarea',
])

/**
 * The tallest box of a one-line text field, in dp (pt on iOS): two touch
 * targets of 48 dp. A taller press around an input can be the one around a
 * whole screen that closes the keyboard.
 */
const MAX_FIELD_HEIGHT = 96

/** The native button of react-native-gesture-handler. */
const GESTURE_BUTTON = 'RNGestureHandlerButton'

// The native views of react-native-screens. A stack keeps each screen of its
// history mounted, in order, and gives each one `activityState: 2`, so only
// the order tells the screen in front: the last one. A container (tabs, the
// JS stack) gives `activityState: 0` to a screen that doesn't show; a stack
// gives 0 only to a preloaded screen.
const STACK = 'RNSScreenStack'
const CONTAINER = 'RNSScreenContainer'
const SCREENS = new Set(['RNSScreen', 'RNSModalScreen'])
/** A scroll view along y, on Android and on iOS. */
const SCROLL_VIEW = 'RCTScrollView'
const SCROLL_VIEWS = new Set([SCROLL_VIEW, 'AndroidHorizontalScrollView'])
/** The native name of a `Text`. */
const TEXT = 'RCTText'

/** Presentations that let the screen below show. */
const SEE_THROUGH = new Set(['transparentModal', 'containedTransparentModal'])

type Props = Record<string, unknown>

const propsOf = (fiber: Fiber): Props =>
  typeof fiber.memoizedProps === 'object' && fiber.memoizedProps !== null
    ? (fiber.memoizedProps as Props)
    : {}

const stringOf = (value: unknown): string | undefined =>
  typeof value === 'string' && value.trim() !== '' ? value : undefined

/** `hitSlop` as React Native takes it: a number, or a part of each side. */
export function slopOf(value: unknown): ProbeInsets | undefined {
  let slop: ProbeInsets | undefined
  if (typeof value === 'number') {
    slop = { top: value, right: value, bottom: value, left: value }
  } else if (typeof value === 'object' && value !== null) {
    const side = (key: string) => {
      const part = (value as Props)[key]
      return typeof part === 'number' ? part : 0
    }
    slop = {
      top: side('top'),
      right: side('right'),
      bottom: side('bottom'),
      left: side('left'),
    }
  }
  return slop && Object.values(slop).some((part) => part > 0) ? slop : undefined
}

const hostName = (fiber: Fiber): string | undefined =>
  fiber.tag === HOST_COMPONENT && typeof fiber.type === 'string'
    ? fiber.type
    : undefined

const isScreen = (fiber: Fiber) => SCREENS.has(hostName(fiber) ?? '')

function childrenOf(fiber: Fiber): Fiber[] {
  const children: Fiber[] = []
  for (let child = fiber.child; child; child = child.sibling) {
    children.push(child)
  }
  return children
}

/**
 * `root` and each fiber below it, depth first in render order, with no
 * recursion. `next` gives the children of a fiber that the walk goes into.
 */
function* walk(
  root: Fiber | null,
  next: (fiber: Fiber) => Fiber[] = childrenOf,
): Generator<Fiber> {
  const stack: Fiber[] = root ? [root] : []
  for (let fiber = stack.pop(); fiber; fiber = stack.pop()) {
    yield fiber
    stack.push(...next(fiber).reverse())
  }
}

/**
 * The screens below a stack or a container that show. In a stack: the last
 * one that isn't preloaded, and the one below each see-through screen.
 * Undefined when the walk finds no such screen, so the caller walks all.
 */
function shownScreens(navigator: Fiber): Fiber[] | undefined {
  const screens = [
    ...walk(navigator, (fiber) => (isScreen(fiber) ? [] : childrenOf(fiber))),
  ].filter((fiber) => isScreen(fiber) && propsOf(fiber).activityState !== 0)
  if (screens.length === 0) return undefined
  if (hostName(navigator) === CONTAINER) return screens
  let first = screens.length - 1
  while (
    first > 0 &&
    SEE_THROUGH.has(String(propsOf(screens[first]!).stackPresentation))
  ) {
    first -= 1
  }
  return screens.slice(first)
}

/**
 * True when the screen in front of a stack is see-through: the screen below
 * it stays in the app's tree, and on Android in the UI tree too.
 */
function isSeeThroughInFront(navigator: Fiber): boolean {
  if (hostName(navigator) !== STACK) return false
  const front = shownScreens(navigator)?.at(-1)
  return (
    front !== undefined &&
    SEE_THROUGH.has(String(propsOf(front).stackPresentation))
  )
}

/** The children to walk: below a stack or a container, the screens that show. */
function shownChildren(fiber: Fiber): Fiber[] {
  const name = hostName(fiber)
  const screens =
    name === STACK || name === CONTAINER ? shownScreens(fiber) : undefined
  return screens ?? childrenOf(fiber)
}

/** The raw text inside a view, joined with a space, as iOS joins it. */
function textIn(view: Fiber): string | undefined {
  const parts: string[] = []
  for (const fiber of walk(view)) {
    if (fiber.tag === HOST_TEXT && typeof fiber.memoizedProps === 'string') {
      parts.push(fiber.memoizedProps)
    }
  }
  return stringOf(parts.join(' ').replace(/\s+/g, ' ').trim())
}

/** The names of a host view that loupe matches. Undefined when it has none. */
function namesOf(view: Fiber): Omit<ProbeView, 'frame'> | undefined {
  const props = propsOf(view)
  const id = stringOf(props.testID) ?? stringOf(props.nativeID)
  const label =
    stringOf(props.accessibilityLabel) ?? stringOf(props['aria-label'])
  const text = textIn(view)
  if (!id && !label && !text) return undefined
  return { id, label, text }
}

/**
 * True for a view that takes a press but isn't an element of its own, so the
 * press is there for a view inside it: `accessible={false}` on native, and
 * no stop for the keyboard on the web.
 */
function pressesForInside(view: Fiber): boolean {
  const { onClick, accessible, tabIndex } = propsOf(view)
  if (typeof onClick !== 'function') return false
  const node = view.stateNode
  return typeof node === 'object' && node !== null && isDomElement(node)
    ? Number(tabIndex ?? -1) < 0
    : accessible === false
}

/**
 * The text input inside a view that takes the press for it, and how far that
 * view reaches past the input on each side. Undefined with more than one
 * input inside, because the press can focus only one of them.
 */
function fieldReach(
  view: Fiber,
  manager: FabricUIManager | undefined,
): { input: Fiber; reach: ProbeInsets } | undefined {
  if (!pressesForInside(view)) return undefined
  const box = frameOf(view, manager)
  if (!box || box.height > MAX_FIELD_HEIGHT) return undefined
  const [input, ...others] = [...walk(view, shownChildren)].filter((fiber) =>
    TEXT_INPUTS.has(hostName(fiber) ?? ''),
  )
  if (!input || others.length > 0) return undefined
  const frame = frameOf(input, manager)
  if (!frame) return undefined
  const past = (distance: number) => Math.max(0, round2(distance))
  const reach = slopOf({
    top: past(frame.y - box.y),
    right: past(box.x + box.width - frame.x - frame.width),
    bottom: past(box.y + box.height - frame.y - frame.height),
    left: past(frame.x - box.x),
  })
  return reach && { input, reach }
}

/** The larger of two hitSlops on each side. */
function widest(a: ProbeInsets, b: ProbeInsets): ProbeInsets {
  return {
    top: Math.max(a.top, b.top),
    right: Math.max(a.right, b.right),
    bottom: Math.max(a.bottom, b.bottom),
    left: Math.max(a.left, b.left),
  }
}

/**
 * The hitSlop of one host view, with the names that loupe matches, and its
 * frame when the probe can measure it. `reach` is what `fieldReach` gives
 * for a text input. An input with no name counts too, because loupe can
 * match it by its frame.
 */
function hitSlopOf(
  view: Fiber,
  manager: FabricUIManager | undefined,
  reach: ProbeInsets | undefined,
): ProbeHitSlop | undefined {
  const own = slopOf(propsOf(view).hitSlop)
  const slop = own && reach ? widest(own, reach) : (own ?? reach)
  if (!slop) return undefined
  const names = namesOf(view)
  if (!names && !reach) return undefined
  const frame = frameOf(view, manager)
  return { ...names, slop, ...(frame && { frame }) }
}

/** The probe's own view, by the prefix of its label. */
function isProbe(view: Fiber): boolean {
  return (
    stringOf(propsOf(view).accessibilityLabel)?.startsWith(PROBE_PREFIX) ===
    true
  )
}

const ANGLE = /^(?:rotate[XYZ]?|skew[XY]?)$/
const PART_IN_TEXT = /(\w+)\(([^)]*)\)/g

/**
 * True for one part of a `transform` that turns a view: a `matrix`, or a
 * `rotate` or a `skew` of an angle that isn't 0. An angle that the probe
 * can't read, such as an animated value, counts as a turn.
 */
function turns(name: string, value: unknown): boolean {
  if (name === 'matrix') return true
  if (!ANGLE.test(name)) return false
  if (typeof value === 'number') return value !== 0
  if (typeof value === 'string') return parseFloat(value) !== 0
  return value !== undefined && value !== null
}

/** The `transform` of a style. In an array of styles, the last one wins. */
function transformOf(style: unknown): unknown {
  if (Array.isArray(style)) {
    for (let index = style.length - 1; index >= 0; index -= 1) {
      const transform = transformOf(style[index])
      if (transform !== undefined) return transform
    }
    return undefined
  }
  return typeof style === 'object' && style !== null
    ? (style as Props).transform
    : undefined
}

/**
 * True for a host view that its style turns: a `rotate`, a `skew` or a
 * `matrix` in its `transform`, as an array or as a text.
 */
function isTurned(view: Fiber): boolean {
  const transform = transformOf(propsOf(view).style)
  if (typeof transform === 'string') {
    return [...transform.matchAll(PART_IN_TEXT)].some(([, name = '', value]) =>
      turns(name, value),
    )
  }
  return (
    Array.isArray(transform) &&
    transform.some(
      (part) =>
        typeof part === 'object' &&
        part !== null &&
        Object.entries(part as Props).some(([name, value]) =>
          turns(name, value),
        ),
    )
  )
}

type LastName = Pick<ProbeLastView, 'id' | 'label' | 'text'>

/** Each name by which the Android tree shows a view itself. */
function shownNames(view: Fiber): LastName[] {
  const props = propsOf(view)
  const id = stringOf(props.testID)
  const label =
    stringOf(props.accessibilityLabel) ?? stringOf(props['aria-label'])
  const text = hostName(view) === TEXT ? textIn(view) : undefined
  return [
    ...(id ? [{ id }] : []),
    ...(label ? [{ label }] : []),
    ...(text ? [{ text }] : []),
  ]
}

/**
 * A scroll view along y whose content is higher than it, with the lowest
 * views in the content. Each has a name that no other view in the content
 * has: the rows of a list share names, and loupe must not take one row for
 * another. The views in a scroll view inside it don't count, because that
 * one moves them too. Undefined for a scroll view with a `transform`: a list
 * that is upside down (`inverted`) ends at its top.
 */
function scrollOf(
  view: Fiber,
  manager: FabricUIManager | undefined,
): ProbeScroll | undefined {
  if (transformOf(propsOf(view).style) !== undefined) return undefined
  const [, ...inside] = [
    ...walk(view, (fiber) =>
      fiber !== view && SCROLL_VIEWS.has(hostName(fiber) ?? '')
        ? []
        : shownChildren(fiber),
    ),
  ].filter(({ tag }) => tag === HOST_COMPONENT)
  const content = inside.shift()
  const frame = frameOf(view, manager)
  const whole = content && frameOf(content, manager)
  if (!frame || !whole || whole.height <= frame.height) return undefined

  const named = inside
    .map((fiber) => ({ fiber, names: shownNames(fiber) }))
    .filter(({ names }) => names.length > 0)
  const counts = new Map<string, number>()
  for (const name of named.flatMap(({ names }) => names)) {
    const key = JSON.stringify(name)
    counts.set(key, (counts.get(key) ?? 0) + 1)
  }
  const last = named
    .flatMap(({ fiber, names }) => {
      const name = names.find((each) => counts.get(JSON.stringify(each)) === 1)
      return name ? [{ fiber, name }] : []
    })
    .slice(-MAX_LAST_MEASURED)
    .flatMap(({ fiber, name }) => {
      const own = frameOf(fiber, manager)
      return own
        ? [
            {
              ...name,
              height: own.height,
              below: round2(whole.y + whole.height - own.y - own.height),
            },
          ]
        : []
    })
    .sort((a, b) => a.below - b.below)
    .slice(0, MAX_LAST)
  return last.length > 0 ? { frame, last } : undefined
}

/** One host view with a name, other than the probe, and its frame when the probe can measure it. */
function viewOf(
  fiber: Fiber,
  manager: FabricUIManager | undefined,
): ProbeView | undefined {
  if (fiber.tag !== HOST_COMPONENT || isProbe(fiber)) return undefined
  const names = namesOf(fiber)
  if (!names) return undefined
  const frame = frameOf(fiber, manager)
  return { ...names, ...(frame && { frame }) }
}

/**
 * True for a host view that takes a press which the iOS tree doesn't show.
 * React Native gives `onClick` to the view of each `Pressable`, touchable
 * and `Text` with a press.
 */
function takesHiddenPress(view: Fiber): boolean {
  const { onClick, role, accessibilityRole } = propsOf(view)
  return (
    (typeof onClick === 'function' || hostName(view) === GESTURE_BUTTON) &&
    !BUTTON_ROLES.has(role ?? accessibilityRole)
  )
}

export interface HitSlopReading {
  hitSlops: ProbeHitSlop[]
  /** True when the app has more than `MAX_HIT_SLOPS` views to give. */
  cut: boolean
  /**
   * True when a stack shows a see-through modal in front, such as
   * `transparentModal`. Left out otherwise.
   */
  seeThrough?: true
  /**
   * The probe's own place in the window, in the unit of the frames. Left
   * out when the probe can't measure itself.
   */
  origin?: { x: number; y: number }
  /**
   * Each view with a name in a turned view, the turned view too. Left out
   * when there is none.
   */
  turned?: ProbeView[]
  /** True when `turned` stopped at `MAX_TURNED` with more views to give. */
  turnedCut?: true
  /**
   * Each view with a name and a frame that takes a press which the iOS tree
   * doesn't show. Left out when the options don't ask for it.
   */
  pressables?: ProbeView[]
  /** True when the window has more than `MAX_PRESSABLES` views to give. */
  pressablesCut?: true
  /**
   * The scroll views along y in the window, `MAX_SCROLLS` at most. Left out
   * when there is none, or when the options don't ask for it.
   */
  scrolls?: ProbeScroll[]
}

export interface HitSlopOptions {
  /**
   * The app's window: its views come first, then the nearest ones outside
   * it. A view of `turned` with no part in it is left out.
   */
  window?: { width: number; height: number }
  /** Default: the global `nativeFabricUIManager` of the New Architecture. */
  manager?: FabricUIManager
  /** Read `pressables` too: the Android tree shows each press by itself. */
  pressables?: boolean
  /** Read `scrolls` too: the iOS tree shows a scroll position by itself. */
  scrolls?: boolean
}

/**
 * The hitSlop of each host view in the app's React tree that loupe can
 * match to an element of the UI tree: by its testID, its label, or the text
 * inside it, and by its frame where the probe can measure it, so two views
 * with one name at two places both count. Undefined when React Native has
 * no DevTools hook (not in development) or the walk fails: a development
 * helper must never crash the app. A stack keeps the screens of its history
 * mounted, and their views can have the names of the views in front, so the
 * walk skips each screen of react-native-screens that doesn't show. A view
 * outside the window, such as a row that a scroll brings in, comes after
 * the views in it (`nearest`). A text input in a pressable that takes the
 * press for it (`fieldReach`) gets the reach of that pressable as its
 * hitSlop. The same walk gives each view with a name in a turned view (`isTurned`), with a
 * hitSlop or not: the UI tree gives such a view the box around it. With
 * `pressables`, it also gives each view that takes a press which the iOS
 * tree doesn't show (`takesHiddenPress`). With `scrolls`, it also gives
 * where the content of each scroll view ends (`scrollOf`).
 */
export function readHitSlops(
  hook: DevToolsHook | undefined = (
    globalThis as { __REACT_DEVTOOLS_GLOBAL_HOOK__?: DevToolsHook }
  ).__REACT_DEVTOOLS_GLOBAL_HOOK__,
  {
    window,
    manager = (globalThis as { nativeFabricUIManager?: FabricUIManager })
      .nativeFabricUIManager,
    pressables: withPressables = false,
    scrolls: withScrolls = false,
  }: HitSlopOptions = {},
): HitSlopReading | undefined {
  try {
    if (!hook?.renderers || !hook.getFiberRoots) return undefined
    const found: ProbeHitSlop[] = []
    const turned = new Map<string, ProbeView>()
    const inTurned = new Set<Fiber>()
    const pressed: ProbeView[] = []
    const scrolls: ProbeScroll[] = []
    const reaches = new Map<Fiber, ProbeInsets>()
    let turnedCut = false
    let seeThrough: true | undefined
    let origin: { x: number; y: number } | undefined
    const shown = (frame: ProbeFrame | undefined) =>
      !frame || !window || !isOutside(frame, window)
    const readTurned = (view: Fiber) => {
      for (const fiber of walk(view, shownChildren)) {
        inTurned.add(fiber)
        const each = viewOf(fiber, manager)
        if (!each || !shown(each.frame)) continue
        const key = JSON.stringify(each)
        if (turned.has(key)) continue
        if (turned.size >= MAX_TURNED) {
          turnedCut = true
          return
        }
        turned.set(key, each)
      }
    }
    const readPressable = (view: Fiber) => {
      if (!takesHiddenPress(view)) return
      const each = viewOf(view, manager)
      if (each?.frame) pressed.push(each)
    }
    for (const rendererId of hook.renderers.keys()) {
      for (const root of hook.getFiberRoots(rendererId)) {
        for (const fiber of walk(root.current, shownChildren)) {
          if (fiber.tag !== HOST_COMPONENT) continue
          if (isSeeThroughInFront(fiber)) seeThrough = true
          if (!origin && isProbe(fiber)) {
            const frame = frameOf(fiber, manager)
            if (frame) origin = { x: frame.x, y: frame.y }
          }
          if (!inTurned.has(fiber) && isTurned(fiber)) readTurned(fiber)
          if (withPressables) readPressable(fiber)
          if (
            withScrolls &&
            scrolls.length < MAX_SCROLLS &&
            hostName(fiber) === SCROLL_VIEW
          ) {
            const scroll = scrollOf(fiber, manager)
            if (scroll && shown(scroll.frame)) scrolls.push(scroll)
          }
          const field = fieldReach(fiber, manager)
          // The walk comes to the outer pressable first: the larger one.
          if (field && !reaches.has(field.input)) {
            reaches.set(field.input, field.reach)
          }
          const hitSlop = hitSlopOf(fiber, manager, reaches.get(fiber))
          if (hitSlop) found.push(hitSlop)
        }
      }
    }
    const hitSlops = nearest(found, MAX_HIT_SLOPS, window)
    const pressables = nearest(pressed, MAX_PRESSABLES, window)
    return {
      hitSlops: hitSlops.views,
      cut: hitSlops.cut,
      ...(seeThrough && { seeThrough }),
      ...(origin && { origin }),
      ...(turned.size > 0 ? { turned: [...turned.values()] } : {}),
      ...(turnedCut ? { turnedCut: true as const } : {}),
      ...(withPressables ? { pressables: pressables.views } : {}),
      ...(pressables.windowCut ? { pressablesCut: true as const } : {}),
      ...(scrolls.length > 0 ? { scrolls } : {}),
    }
  } catch {
    return undefined
  }
}
