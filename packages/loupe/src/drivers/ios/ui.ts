import { type CommandContext } from '../../core/context'
import { type DisplayState } from '../../core/display'
import { LoupeError } from '../../core/errors'
import {
  isProbeLabel,
  type ProbeNode,
  type ProbeReading,
  readProbe,
} from '../../core/probe'
import { isScrollIndicator, type UiNode } from '../../core/ui'
import { type Rect } from '../../core/units'
import { type IosTarget } from '../select'
import { requireIosApp, whileIosInFront } from './display'
import { withRunner } from './runner'
import { type RunnerClient } from './runner-client'

export interface IosUi {
  /** Read just before the tree. */
  display: DisplayState
  /** The bundle id of the app in the tree. */
  app: string
  /** The windows of the app, with no probe node. */
  nodes: UiNode[]
  /** Left out when the screen has no probe. */
  probe?: ProbeReading
}

/** XCUITest element types that a person touches or types in. */
const TOUCHABLE = new Set([
  'button',
  'link',
  'cell',
  'key',
  'menuItem',
  'switch',
  'toggle',
  'slider',
  'segmentedControl',
  'picker',
  'textField',
  'secureTextField',
  'searchField',
  'textView',
])
const EDITABLE = new Set([
  'textField',
  'secureTextField',
  'searchField',
  'textView',
])
const SCROLLING = new Set(['scrollView', 'table', 'collectionView', 'webView'])
const SWITCHES = new Set(['switch', 'toggle'])

/** Half a point: closer than that is the same frame. */
const SAME_FRAME = 0.5

const text = (value: unknown): string | undefined =>
  typeof value === 'string' && value !== '' ? value : undefined

const flag = (value: boolean): true | undefined => (value ? true : undefined)

/** Turns a frame of the runner's tree into the screen's coordinates. */
type Turn = (frame: Rect) => Rect

const UPRIGHT: Turn = (frame) => frame

/** The screen when loupe read the tree. */
type Screen = Pick<DisplayState, 'orientation' | 'size'>

/**
 * Where the frames of one part of the tree come from. With `screen`, a
 * child of a window can start a subtree in portrait (`portraitTurn`).
 */
interface Space {
  turn: Turn
  screen?: Screen
}

/**
 * In landscape, XCUITest gives the nodes of the keyboard's window in
 * portrait, though the window itself has the frame of the screen (iOS
 * 18.5, CI run 47558397195). The first child of that window has the
 * portrait screen as its frame. Gives the turn of such a node and its
 * subtree, or undefined for any other node.
 */
function portraitTurn(
  frame: Rect,
  { orientation, size }: Screen,
): Turn | undefined {
  if (orientation !== 'landscape-left' && orientation !== 'landscape-right') {
    return undefined
  }
  const portrait = { x: 0, y: 0, width: size.height, height: size.width }
  if (!sameFrame(frame, portrait)) return undefined
  // landscape-left has the top edge of the device on the left: its left
  // edge comes to the bottom. landscape-right is the same, turned half a
  // turn.
  return orientation === 'landscape-left'
    ? ({ x, y, width, height }) => ({
        x: y,
        y: size.height - x - width,
        width: height,
        height: width,
      })
    : ({ x, y, width, height }) => ({
        x: size.width - y - height,
        y: x,
        width: height,
        height: width,
      })
}

function frameOf(
  raw: Record<string, unknown>,
  target: IosTarget,
  turn: Turn = UPRIGHT,
): Rect {
  const frame = raw.frame as Record<string, unknown> | undefined
  const { x, y, width, height } = frame ?? {}
  if (
    typeof x !== 'number' ||
    typeof y !== 'number' ||
    typeof width !== 'number' ||
    typeof height !== 'number'
  ) {
    throw new LoupeError(
      'tool_failed',
      `The iOS runner on ${target.name} gave a node with no frame.`,
    )
  }
  return turn({ x, y, width, height })
}

function sameFrame(a: Rect, b: Rect): boolean {
  return (
    Math.abs(a.x - b.x) <= SAME_FRAME &&
    Math.abs(a.y - b.y) <= SAME_FRAME &&
    Math.abs(a.width - b.width) <= SAME_FRAME &&
    Math.abs(a.height - b.height) <= SAME_FRAME
  )
}

/**
 * React Native's text view shows its words twice in the XCUITest tree: as
 * its own label, and as a child static text with the same frame. The child
 * is left out, so one text names one element.
 */
function isEcho(child: UiNode, parent: UiNode): boolean {
  return (
    parent.type === 'staticText' &&
    child.type === 'staticText' &&
    child.text === parent.text &&
    child.children === undefined &&
    sameFrame(child.frame, parent.frame)
  )
}

/**
 * One node of the runner's tree, in loupe's form. XCUITest gives the words
 * of a static text as its label, so they go to `text`, as on Android. A
 * text field gives what it holds as its value, and its placeholder as the
 * value when it's empty.
 */
function toNode(
  raw: Record<string, unknown>,
  target: IosTarget,
  probes: ProbeNode[],
  space: Space,
): UiNode {
  const type = typeof raw.type === 'string' ? raw.type : ''
  const label = text(raw.label) ?? text(raw.title)
  const placeholder = text(raw.placeholder)
  const value = text(raw.value)
  const editable = EDITABLE.has(type)
  const node: UiNode = {
    type,
    text:
      type === 'staticText'
        ? label
        : editable && value !== placeholder
          ? value
          : undefined,
    label: type === 'staticText' ? undefined : label,
    id: text(raw.identifier),
    hint: placeholder,
    frame: frameOf(raw, target, space.turn),
    clickable: flag(TOUCHABLE.has(type)),
    checkable: flag(SWITCHES.has(type)),
    checked: flag(SWITCHES.has(type) && value === '1'),
    scrollable: flag(SCROLLING.has(type)),
    selected: flag(raw.selected === true),
    password: flag(type === 'secureTextField'),
    disabled: flag(raw.disabled === true),
  }
  if (node.scrollable && atVerticalEnd(raw, node, target, space.turn)) {
    node.scrolledToEnd = true
  }
  const children = toNodes(
    raw.children,
    target,
    probes,
    space,
    type === 'window',
  ).filter((child) => !isEcho(child, node))
  return children.length > 0 ? { ...node, children } : node
}

/** A scroll bar's value at the end: "100%", or "100 %" as French writes it. */
const AT_END = /^100\s*%$/u

/**
 * True when the vertical scroll bar of the scroll view `view` (from `raw`)
 * says 100 %: the view shows the end of its content. XCUITest gives the
 * bar's position as its value, from "0%" at the top (iOS 18.6).
 */
function atVerticalEnd(
  raw: Record<string, unknown>,
  view: UiNode,
  target: IosTarget,
  turn: Turn,
): boolean {
  const children = Array.isArray(raw.children) ? raw.children : []
  return children.some((child: Record<string, unknown>) => {
    if (!AT_END.test(text(child.value) ?? '')) return false
    const bar: UiNode = {
      type: typeof child.type === 'string' ? child.type : '',
      label: text(child.label),
      frame: frameOf(child, target, turn),
    }
    return (
      bar.frame.height > bar.frame.width && isScrollIndicator(bar, 'ios', view)
    )
  })
}

/**
 * The nodes, with no probe node: each probe node goes into `probes`.
 * `inWindow`: the nodes are children of a window, so one of them can start
 * a subtree in portrait.
 */
function toNodes(
  raws: unknown,
  target: IosTarget,
  probes: ProbeNode[],
  space: Space,
  inWindow = false,
): UiNode[] {
  if (!Array.isArray(raws)) return []
  const nodes: UiNode[] = []
  for (const raw of raws as Record<string, unknown>[]) {
    const turned =
      inWindow && space.screen
        ? portraitTurn(frameOf(raw, target, space.turn), space.screen)
        : undefined
    const own = turned ? { turn: turned } : space
    const label = typeof raw.label === 'string' ? raw.label : undefined
    if (isProbeLabel(label)) {
      probes.push({ label, frame: frameOf(raw, target, own.turn) })
    } else nodes.push(toNode(raw, target, probes, own))
  }
  return nodes
}

/**
 * The windows of the app in the runner's `tree` answer. The root is the
 * application; an alert and the share sheet are in windows of the app.
 * `screen` is the screen when loupe read the tree: with it, the nodes that
 * XCUITest gives in portrait on a screen in landscape get the screen's
 * coordinates.
 */
export function iosTreeOf(
  tree: unknown,
  target: IosTarget,
  screen?: Screen,
): { nodes: UiNode[]; probe?: ProbeReading } {
  if (typeof tree !== 'object' || tree === null) {
    throw new LoupeError(
      'tool_failed',
      `The iOS runner on ${target.name} gave no tree.`,
    )
  }
  const probes: ProbeNode[] = []
  const nodes = toNodes(
    (tree as Record<string, unknown>).children,
    target,
    probes,
    {
      turn: UPRIGHT,
      screen,
    },
  )
  return { nodes, probe: readProbe(probes) }
}

/**
 * Reads the tree of `app` through the runner, while the app is in front
 * (see `whileIosInFront`), with frames in pt. The probe's node isn't in the
 * tree; its report is in `probe`.
 */
export async function readIosUi(
  runner: RunnerClient,
  target: IosTarget,
  app: string,
): Promise<IosUi> {
  const { value: answer, display } = await whileIosInFront(
    runner,
    target,
    app,
    () => runner.request({ cmd: 'tree', app }),
  )
  return { display, app, ...iosTreeOf(answer.tree, target, display) }
}

/** `ui` on a simulator: `app` first, then the runner. */
export async function uiIos(
  context: CommandContext,
  target: IosTarget,
  app: string | undefined,
): Promise<IosUi> {
  const inFront = requireIosApp(target, app)
  return withRunner(context, target, (runner) =>
    readIosUi(runner, target, inFront),
  )
}
