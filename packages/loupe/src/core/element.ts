import { z } from 'zod'
import { LoupeError } from './errors'
import { rectSchema, type UiNode, uiNodeSchema } from './ui'
import {
  areaRect,
  containsRect,
  intersection,
  type Point,
  type Rect,
  rectCentre,
  round2,
  type Size,
} from './units'

const SUGGESTIONS = 5

export const selectorFields = {
  text: z
    .string()
    .min(1)
    .optional()
    .describe('Touch the element with this text: the whole text, not a part.'),
  label: z
    .string()
    .min(1)
    .optional()
    .describe(
      'Touch the element with this accessibility label (content-desc on Android).',
    ),
  hint: z
    .string()
    .min(1)
    .optional()
    .describe(
      'Touch the field with this hint: the placeholder that an empty field shows, the whole hint. For a field with no text or label, as on a web page.',
    ),
  id: z
    .string()
    .min(1)
    .optional()
    .describe(
      'Touch the element with this id: the resource-id on Android, or the part after ":id/".',
    ),
}

export type Selector =
  | { by: 'text'; value: string }
  | { by: 'label'; value: string }
  | { by: 'hint'; value: string }
  | { by: 'id'; value: string }

export type TouchTarget =
  | { point: Point; selector?: undefined }
  | { point?: undefined; selector: Selector }

interface TargetInput {
  x?: number
  y?: number
  text?: string
  label?: string
  hint?: string
  id?: string
}

/** The elements that the input names, in the order text, label, hint, id. */
export function selectorsOf({
  text,
  label,
  hint,
  id,
}: TargetInput): Selector[] {
  return [
    ...(text === undefined ? [] : [{ by: 'text', value: text } as const]),
    ...(label === undefined ? [] : [{ by: 'label', value: label } as const]),
    ...(hint === undefined ? [] : [{ by: 'hint', value: hint } as const]),
    ...(id === undefined ? [] : [{ by: 'id', value: id } as const]),
  ]
}

/** The element that the input names: one of text, label, hint and id. */
export function selectorOf(input: TargetInput): Selector {
  const [selector, ...more] = selectorsOf(input)
  if (!selector || more.length > 0) {
    throw new LoupeError(
      'invalid_input',
      'Name one element: one of text, label, hint and id.',
    )
  }
  return selector
}

/** The point or the element that the input names. It must name one. */
export function targetOf({
  x,
  y,
  text,
  label,
  hint,
  id,
}: TargetInput): TouchTarget {
  const selectors = selectorsOf({ text, label, hint, id })
  const hasPoint = x !== undefined || y !== undefined
  const [selector] = selectors

  if (hasPoint && selectors.length === 0) {
    if (x === undefined || y === undefined) {
      throw new LoupeError('invalid_input', 'A point needs both x and y.')
    }
    return { point: { x, y } }
  }
  if (!hasPoint && selector && selectors.length === 1) return { selector }
  throw new LoupeError(
    'invalid_input',
    'Name one target: a point (x and y), or one of text, label, hint and id.',
  )
}

export const elementSchema = z.object({
  type: uiNodeSchema.shape.type,
  text: uiNodeSchema.shape.text,
  label: uiNodeSchema.shape.label,
  hint: uiNodeSchema.shape.hint,
  id: uiNodeSchema.shape.id,
  frame: rectSchema.describe('In dp (pt on iOS).'),
})

export type Element = z.infer<typeof elementSchema>

function valueOf(node: UiNode, by: Selector['by']): string | undefined {
  return node[by]
}

/** True for a node that the selector names, on the screen or not. */
export function matches(node: UiNode, { by, value }: Selector): boolean {
  const own = valueOf(node, by)
  if (own === value) return true
  // A native view's resource-id has the package in front: com.example:id/title.
  return by === 'id' && own?.endsWith(`:id/${value}`) === true
}

function everyNode(nodes: readonly UiNode[]): UiNode[] {
  return nodes.flatMap((node) => [node, ...everyNode(node.children ?? [])])
}

/** A frame as text: its corner, then its size. */
export function describeFrame({ x, y, width, height }: Rect): string {
  return `(${round2(x)}, ${round2(y)}) ${round2(width)} × ${round2(height)}`
}

export function describeSelector({ by, value }: Selector): string {
  return `${by} ${JSON.stringify(value)}`
}

/**
 * The kinds of name that a person reads on the screen. A near match of a
 * text can be a label, and the other way round: an app builds a label from
 * the texts that the element shows.
 */
const SHOWN_KINDS: readonly Selector['by'][] = ['text', 'label', 'hint']

interface NearMatch {
  by: Selector['by']
  value: string
  frame: Rect
}

const WORD = /[\p{L}\p{N}]+/gu

function wordsOf(text: string): string[] {
  return text.toLowerCase().match(WORD) ?? []
}

/**
 * The names close to the selector's value: the ones that hold the whole
 * value, in any case. When none does, the ones with a word that starts with
 * the first word of the value (two characters at least): a guess of a label
 * that an app built, such as "Sin City. ★ 7.5 · 2005" for "Sin City, ★ 7.5,
 * 2005", holds no part of the other in full.
 */
function nearMatches(all: readonly UiNode[], selector: Selector): NearMatch[] {
  const kinds: readonly Selector['by'][] =
    selector.by === 'id' ? ['id'] : SHOWN_KINDS
  const names = all.flatMap((node) =>
    kinds.flatMap((by) => {
      const value = valueOf(node, by)
      return value ? [{ by, value, frame: node.frame }] : []
    }),
  )
  const query = selector.value.toLowerCase()
  const holding = names.filter(({ value }) =>
    value.toLowerCase().includes(query),
  )
  const first = wordsOf(selector.value).find((word) => word.length >= 2)
  const near =
    holding.length > 0 || first === undefined
      ? holding
      : names.filter(({ value }) =>
          wordsOf(value).some((word) => word.startsWith(first)),
        )
  const seen = new Set<string>()
  const isSame = ({ value }: NearMatch) => value === selector.value
  return near
    .filter(({ by, value, frame }) => {
      const key = `${by} ${value} ${describeFrame(frame)}`
      if (seen.has(key)) return false
      seen.add(key)
      return true
    })
    .sort((a, b) => Number(isSame(b)) - Number(isSame(a)))
    .slice(0, SUGGESTIONS)
}

/** The end of a message that names the close ones. Empty when there are none. */
export function closeOnes(all: readonly UiNode[], selector: Selector): string {
  const near = nearMatches(all, selector).map(
    ({ by, value, frame }) =>
      `${by} ${JSON.stringify(value)} at ${describeFrame(frame)}`,
  )
  return near.length > 0 ? ` Close ones: ${near.join('; ')}.` : ''
}

/**
 * The selector that finds an element by the same name of another kind: the
 * label "All" for the text "All". On iOS, a button has its text only as a
 * label.
 */
export function otherKindOf(
  all: readonly UiNode[],
  { by, value }: Selector,
): Selector | undefined {
  if (by === 'id') return undefined
  return SHOWN_KINDS.filter((kind) => kind !== by)
    .map((kind): Selector => ({ by: kind, value }))
    .find((other) => all.some((node) => matches(node, other)))
}

function notFound(all: readonly UiNode[], selector: Selector): LoupeError {
  return new LoupeError(
    'element_not_found',
    `No element on the screen has the ${describeSelector(selector)}.${closeOnes(all, selector)}`,
  )
}

/** Where a touch goes: a point, and the element it's on when the input named one. */
export interface Aim {
  /** In dp (pt on iOS). */
  point: Point
  element?: Element
  /** The tree that gave the point, for the wait after the touch (`waitAfter`). */
  tree?: readonly UiNode[]
}

export interface FoundElement {
  element: Element
  /** The part of the element that shows, with no bar over it (`CoverLookup`). */
  part: Rect
  /** The centre of `part`, in dp. */
  point: Point
}

/**
 * A scroll view with bars over its content: each one keeps its place at an
 * edge while the content moves, as a sticky header does (`coverOf`).
 */
export interface Cover {
  view: UiNode
  /** The bars, each a node inside `view`. */
  bars: ReadonlySet<UiNode>
  /** The part of the view on the screen. */
  shown: Rect
  /** The part of `shown` that no bar covers. */
  free: Rect
}

/** What covers the middle of `part`, the part of `target` that shows. */
export type CoverLookup = (target: UiNode, part: Rect) => Cover | undefined

export interface OnScreen {
  node: UiNode
  /** The part of the node that shows. */
  part: Rect
}

/**
 * Each match with a part that shows: on the screen, and inside each scroll
 * view around it. XCUITest gives the whole frame of a view that its scroll
 * view hides, also where a bar beside the scroll view is. uiautomator cuts
 * the frame itself. Neither tells what a bar of `cover` hides.
 */
export function onScreen(
  nodes: readonly UiNode[],
  selector: Selector,
  screen: Size | Rect,
  cover?: Cover,
): OnScreen[] {
  const found: OnScreen[] = []
  // `whole` is the clip with no bar over it: the bars themselves show there.
  const walk = (list: readonly UiNode[], clip: Rect, whole: Rect) => {
    for (const node of list) {
      const shows = cover?.bars.has(node) ? whole : clip
      const part = intersection(node.frame, shows)
      if (part && matches(node, selector)) found.push({ node, part })
      const children = node.children ?? []
      if (!node.scrollable) {
        walk(children, shows, whole)
        continue
      }
      const inner = intersection(node.frame, whole)
      if (!part || !inner) continue
      const free = node === cover?.view ? intersection(part, cover.free) : part
      walk(children, free ?? part, inner)
    }
  }
  const area = areaRect(screen)
  walk(nodes, area, area)
  return found
}

/**
 * The first match with a frame on the screen that its scroll view hides: a
 * bar beside the scroll view can be at that place.
 */
export function hiddenByScrollView(
  nodes: readonly UiNode[],
  selector: Selector,
  screen: Size | Rect,
): Element | undefined {
  if (onScreen(nodes, selector, screen).length > 0) return undefined
  const node = everyNode(nodes).find(
    (each) =>
      matches(each, selector) &&
      intersection(each.frame, areaRect(screen)) !== null,
  )
  return node && toElement(node)
}

function toElement({ type, text, label, hint, id, frame }: UiNode): Element {
  return { type, text, label, hint, id, frame }
}

/**
 * Each element that the selector names and that shows at least in part, in
 * tree order. A rect for `screen` is the part of the screen to
 * look in (`areaRect`). What a bar of `cover` hides doesn't show.
 */
export function elementsOnScreen(
  nodes: readonly UiNode[],
  selector: Selector,
  screen: Size | Rect,
  cover?: Cover,
): Element[] {
  return onScreen(nodes, selector, screen, cover).map(({ node }) =>
    toElement(node),
  )
}

const TOUCH_ANOTHER_WAY = 'Touch one by its point, or by another selector.'

/**
 * Finds the one element that the selector names, and the point to touch:
 * the centre of the part that is on the screen. Exactly one element must be
 * on the screen; else `element_ambiguous` ends with `whenAmbiguous`.
 */
export function findElement(
  nodes: readonly UiNode[],
  selector: Selector,
  screen: Size | Rect,
  whenAmbiguous = TOUCH_ANOTHER_WAY,
  cover?: Cover,
): FoundElement {
  return foundOf(
    findOnScreen(nodes, selector, screen, whenAmbiguous, { cover }),
  )
}

function foundOf({ node, part }: OnScreen): FoundElement {
  return { element: toElement(node), part, point: rectCentre(part) }
}

/** Frames come from whole px, so a frame can pass its holder by rounding. */
const HOLD_TOLERANCE = 0.5

/**
 * For a touch: the match that takes a touch and holds each other match. A
 * touch on any of them reaches it. Chrome can list a button with its text,
 * and on the next read also the text view inside it, with the same text.
 * None when no match or more than one match holds the others.
 */
function holderOf(visible: readonly OnScreen[]): OnScreen | undefined {
  const holders = visible.filter(
    ({ node }) =>
      (node.clickable || node.longClickable) &&
      visible.every((other) =>
        containsRect(node.frame, other.node.frame, HOLD_TOLERANCE),
      ),
  )
  return holders.length === 1 ? holders[0] : undefined
}

/**
 * The least part of an element beside a bar that takes a touch, in dp (pt on
 * iOS): less is too near the bar.
 */
export const MIN_BESIDE = 8

/** The match with only its part beside the bar over it. None when that part is too small. */
function besideBar(match: OnScreen, coverOf: CoverLookup): OnScreen[] {
  const cover = coverOf(match.node, match.part)
  if (!cover) return [match]
  const part = intersection(match.part, cover.free)
  return part &&
    part.width >= Math.min(MIN_BESIDE, match.part.width) &&
    part.height >= Math.min(MIN_BESIDE, match.part.height)
    ? [{ ...match, part }]
    : []
}

/** The id of iOS's bar of suggestions over the keys. */
const INPUT_ASSISTANT = 'SystemInputAssistantView'

/**
 * The part of the screen above the on-screen keyboard, from the top of the
 * screen. iOS gives the keys as a `keyboard` node, and the bar of
 * suggestions over them as `SystemInputAssistantView`: round 11 gave the bar
 * from 538 pt and the keys from 583 pt, on a screen 874 pt tall. Each of
 * them hides the app. Android's tree has no keyboard: its frame comes from
 * the window manager (`keyboard`). The whole screen when no keyboard
 * shows.
 */
export function screenAboveKeyboard(
  nodes: readonly UiNode[],
  screen: Size,
  keyboard?: Rect,
): Size {
  const screenRect = { x: 0, y: 0, ...screen }
  const covers = everyNode(nodes)
    .filter((node) => node.type === 'keyboard' || node.id === INPUT_ASSISTANT)
    .map(({ frame }) => frame)
  if (keyboard) covers.push(keyboard)
  const tops = covers.flatMap((frame) => {
    const part = intersection(frame, screenRect)
    return part ? [part.y] : []
  })
  const top = Math.min(...tops)
  return top > 0 && top < screen.height
    ? { width: screen.width, height: top }
    : screen
}

/**
 * The frame of the on-screen keyboard of an iOS tree, on the screen: its
 * keys and the bar of suggestions over them. None while no keyboard shows.
 */
export function keyboardFrameOf(
  nodes: readonly UiNode[],
  screen: Size,
): Rect | undefined {
  const screenRect = { x: 0, y: 0, ...screen }
  const parts = everyNode(nodes)
    .filter((node) => node.type === 'keyboard' || node.id === INPUT_ASSISTANT)
    .flatMap(({ frame }) => {
      const part = intersection(frame, screenRect)
      return part && part.width > 0 && part.height > 0 ? [part] : []
    })
  if (parts.length === 0) return undefined
  const x = Math.min(...parts.map((part) => part.x))
  const y = Math.min(...parts.map((part) => part.y))
  const right = Math.max(...parts.map((part) => part.x + part.width))
  const bottom = Math.max(...parts.map((part) => part.y + part.height))
  return { x, y, width: right - x, height: bottom - y }
}

/**
 * An iOS tree with no part of the on-screen keyboard, for the rules: its
 * keys, its bar of suggestions, and the Emoji and Dictate keys, which are
 * beside the `keyboard` node, not in it. The keyboard has its own window,
 * and it fills the insets on purpose. What starts above the keyboard in that
 * window stays: a toolbar of the app over the keys is there too.
 */
export function withoutKeyboard(
  nodes: readonly UiNode[],
  screen: Size,
): UiNode[] {
  return nodes.map((window) => {
    const keyboard = keyboardFrameOf([window], screen)
    if (!keyboard) return window
    const above = (node: UiNode): UiNode[] =>
      node.frame.y >= keyboard.y - 0.5
        ? []
        : [
            node.children
              ? { ...node, children: node.children.flatMap(above) }
              : node,
          ]
    return { ...window, children: (window.children ?? []).flatMap(above) }
  })
}

/**
 * `findElement` for a touch by name: the element must show above the
 * keyboard (`free`, from `screenAboveKeyboard`), and the point is the
 * centre of its part there. A touch under the keyboard reaches the keys.
 * The same goes for a bar that `coverOf` finds over the element.
 * When one match takes a touch and holds each other match, it's the one.
 */
export function findAboveKeyboard(
  nodes: readonly UiNode[],
  selector: Selector,
  screen: Size,
  free: Size,
  coverOf?: CoverLookup,
): FoundElement {
  const touch = (area: Size) =>
    foundOf(
      findOnScreen(nodes, selector, area, TOUCH_ANOTHER_WAY, {
        forTouch: true,
        coverOf,
      }),
    )
  if (free.height >= screen.height) return touch(screen)
  try {
    return touch(free)
  } catch (error) {
    if (
      !(error instanceof LoupeError) ||
      error.code !== 'element_not_found' ||
      onScreen(nodes, selector, free).length > 0 ||
      onScreen(nodes, selector, screen).length === 0
    ) {
      throw error
    }
    throw new LoupeError(
      'element_not_found',
      `The element with the ${describeSelector(selector)} is on the screen, but the keyboard covers it, so a touch there reaches the keyboard. Scroll it above the keyboard with scroll-to, then try again.`,
    )
  }
}

/** As `findElement`, but gives the node of the tree itself. */
export function findNode(
  nodes: readonly UiNode[],
  selector: Selector,
  screen: Size | Rect,
  whenAmbiguous: string,
): UiNode {
  return findOnScreen(nodes, selector, screen, whenAmbiguous).node
}

function findOnScreen(
  nodes: readonly UiNode[],
  selector: Selector,
  screen: Size | Rect,
  whenAmbiguous: string,
  {
    forTouch = false,
    cover,
    coverOf,
  }: { forTouch?: boolean; cover?: Cover; coverOf?: CoverLookup } = {},
): OnScreen {
  const all = everyNode(nodes)
  if (!all.some((node) => matches(node, selector))) {
    throw notFound(all, selector)
  }

  const shown = onScreen(nodes, selector, screen, cover)
  const visible = coverOf
    ? shown.flatMap((match) => besideBar(match, coverOf))
    : shown
  const [first] = visible

  if (!first) {
    const [under] = shown
    if (under) {
      const [bar] = coverOf?.(under.node, under.part)?.bars ?? []
      const place = bar ? ` at ${describeFrame(bar.frame)}` : ''
      throw new LoupeError(
        'element_not_found',
        `The element with the ${describeSelector(selector)} is on the screen, but a bar${place}, such as a sticky header, seems to cover it, so a touch there reaches the bar. Scroll it out from under the bar with scroll-to, then try again. When a screenshot shows the element, touch it by its point.`,
      )
    }
    const hidden = hiddenByScrollView(nodes, selector, screen)
    if (hidden) {
      throw new LoupeError(
        'element_not_found',
        `The element with the ${describeSelector(selector)} is in the tree at ${describeFrame(hidden.frame)}, but its scroll view doesn't show that part: another view, such as a bar, can be there. Scroll it into view with scroll-to first.`,
      )
    }
    throw new LoupeError(
      'element_not_found',
      `The element with the ${describeSelector(selector)} is in the tree, but not on the screen. Scroll it into view first.`,
    )
  }
  const holder = forTouch ? holderOf(visible) : undefined
  if (holder) return holder
  if (visible.length > 1) {
    const list = visible
      .slice(0, SUGGESTIONS)
      .map(({ node }) => `${node.type} at ${describeFrame(node.frame)}`)
    throw new LoupeError(
      'element_ambiguous',
      `${visible.length} elements on the screen have the ${describeSelector(selector)}: ${list.join('; ')}. ${whenAmbiguous}`,
    )
  }

  return first
}

/** A short name for an element in a summary line. */
export function describeElement({
  type,
  text,
  label,
  hint,
  id,
}: Element): string {
  if (text) return JSON.stringify(text)
  if (label) return `label ${JSON.stringify(label)}`
  if (hint) return `hint ${JSON.stringify(hint)}`
  if (id) return `#${id}`
  return type.slice(type.lastIndexOf('.') + 1)
}
