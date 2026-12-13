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

function matches(node: UiNode, { by, value }: Selector): boolean {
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

function describeSelector({ by, value }: Selector): string {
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
  return near
    .filter(({ by, value, frame }) => {
      const key = `${by} ${value} ${describeFrame(frame)}`
      if (seen.has(key)) return false
      seen.add(key)
      return true
    })
    .slice(0, SUGGESTIONS)
}

function notFound(all: readonly UiNode[], selector: Selector): LoupeError {
  const near = nearMatches(all, selector)
  const nearby =
    near.length > 0
      ? ` Close ones: ${near
          .map(
            ({ by, value, frame }) =>
              `${by} ${JSON.stringify(value)} at ${describeFrame(frame)}`,
          )
          .join('; ')}.`
      : ''
  return new LoupeError(
    'element_not_found',
    `No element on the screen has the ${describeSelector(selector)}.${nearby}`,
  )
}

/** Where a touch goes: a point, and the element it's on when the input named one. */
export interface Aim {
  /** In dp (pt on iOS). */
  point: Point
  element?: Element
}

export interface FoundElement {
  element: Element
  /** The centre of the part of the element that is on the screen, in dp. */
  point: Point
}

interface OnScreen {
  node: UiNode
  /** The part of the node on the screen. */
  part: Rect
}

function onScreen(
  nodes: readonly UiNode[],
  selector: Selector,
  screen: Size | Rect,
): OnScreen[] {
  const screenRect = areaRect(screen)
  return nodes.flatMap((node) => {
    const part = matches(node, selector)
      ? intersection(node.frame, screenRect)
      : null
    return part ? [{ node, part }] : []
  })
}

function toElement({ type, text, label, hint, id, frame }: UiNode): Element {
  return { type, text, label, hint, id, frame }
}

/**
 * Each element that the selector names and that is at least partly on the
 * screen, in tree order. A rect for `screen` is the part of the screen to
 * look in (`areaRect`).
 */
export function elementsOnScreen(
  nodes: readonly UiNode[],
  selector: Selector,
  screen: Size | Rect,
): Element[] {
  return onScreen(everyNode(nodes), selector, screen).map(({ node }) =>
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
): FoundElement {
  return foundOf(findOnScreen(nodes, selector, screen, whenAmbiguous))
}

function foundOf({ node, part }: OnScreen): FoundElement {
  return { element: toElement(node), point: rectCentre(part) }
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
 * `findElement` for a touch by name: the element must show above the
 * keyboard (`free`, from `screenAboveKeyboard`), and the point is the
 * centre of its part there. A touch under the keyboard reaches the keys.
 * When one match takes a touch and holds each other match, it's the one.
 */
export function findAboveKeyboard(
  nodes: readonly UiNode[],
  selector: Selector,
  screen: Size,
  free: Size,
): FoundElement {
  const touch = (area: Size) =>
    foundOf(findOnScreen(nodes, selector, area, TOUCH_ANOTHER_WAY, true))
  if (free.height >= screen.height) return touch(screen)
  try {
    return touch(free)
  } catch (error) {
    if (
      !(error instanceof LoupeError) ||
      error.code !== 'element_not_found' ||
      onScreen(everyNode(nodes), selector, screen).length === 0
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
  forTouch = false,
): OnScreen {
  const all = everyNode(nodes)
  if (!all.some((node) => matches(node, selector))) {
    throw notFound(all, selector)
  }

  const visible = onScreen(all, selector, screen)
  const [first] = visible

  if (!first) {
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
