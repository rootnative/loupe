import { setTimeout as sleep } from 'node:timers/promises'
import { type DisplayState } from '../../core/display'
import { LoupeError, throwIfCancelled } from '../../core/errors'
import {
  isProbeLabel,
  type ProbeNode,
  type ProbeReading,
  readProbe,
  scrollsOnScreen,
} from '../../core/probe'
import { withScrollEnds } from '../../core/scroll-end'
import { type UiNode } from '../../core/ui'
import { type Rect, rectFromPixels } from '../../core/units'
import { isTransient } from '../../core/wait'
import { browserOf, hasPageNodes } from '../../core/web'
import { keepChromePage } from './chrome'
import { type AndroidTarget } from './devices'
import { toDisplayState, windowDisplayOf } from './display'
import { whileInFront } from './foreground'
import {
  notRespondingPackage,
  parseUiautomatorDump,
  parseUiautomatorWindows,
  type UiautomatorDump,
  type WindowDisplay,
} from './parse'
import { type XmlElement } from './xml'

const BOUNDS = /^\[(-?\d+),(-?\d+)\]\[(-?\d+),(-?\d+)\]$/
const MESSAGE_LIMIT = 200

export interface AndroidUi {
  /** Read just before the dump. */
  display: DisplayState
  /** The package of the window in the tree. */
  app?: string
  /** With no probe node: the probe is loupe's, not part of the app. */
  nodes: UiNode[]
  /** Left out when the screen has no probe. */
  probe?: ProbeReading
  /**
   * Why Chrome's tree can have no web page, when loupe could turn no
   * accessibility service on. Left out for each other screen.
   */
  pageWarning?: string
  /**
   * The on-screen keyboard, in dp, read just before the dump. The tree has
   * only the app's window, so the keyboard comes from the window manager.
   * Left out while it's hidden.
   */
  keyboard?: Rect
  /** A keyboard shows, also one with no `keyboard` frame (see `WindowDisplay`). */
  imeVisible?: boolean
}

function frameOf(element: XmlElement, scale: number): Rect {
  const match = BOUNDS.exec(element.attributes.bounds ?? '')
  if (!match) {
    throw new LoupeError(
      'tool_failed',
      `uiautomator gave a node with no bounds: "${element.attributes.bounds ?? ''}".`,
    )
  }
  const [, left = 0, top = 0, right = 0, bottom = 0] = match.map(Number)
  return rectFromPixels(
    { x: left, y: top, width: right - left, height: bottom - top },
    scale,
  )
}

/**
 * The probe's label of a node. A native app gives it as the content
 * description; Chrome gives the label of a web page's probe as its text.
 */
function probeLabelOf(element: XmlElement): string | undefined {
  const { text, 'content-desc': label } = element.attributes
  if (isProbeLabel(label)) return label
  return isProbeLabel(text) ? text : undefined
}

/**
 * The `node` elements as `UiNode`s, with no probe node. Each probe node goes
 * into `probes`, in tree order.
 */
function toNodes(
  elements: readonly XmlElement[],
  scale: number,
  probes: ProbeNode[],
): UiNode[] {
  const nodes: UiNode[] = []
  for (const element of elements) {
    if (element.name !== 'node') continue
    const label = probeLabelOf(element)
    if (label === undefined) {
      nodes.push(toNode(element, scale, probes))
    } else {
      probes.push({ label, frame: frameOf(element, scale) })
    }
  }
  return nodes
}

function toNode(
  element: XmlElement,
  scale: number,
  probes: ProbeNode[],
): UiNode {
  const attributes = element.attributes
  const state = (name: string): true | undefined =>
    attributes[name] === 'true' ? true : undefined
  const children = toNodes(element.children, scale, probes)

  return {
    type: attributes.class ?? '',
    text: attributes.text || undefined,
    label: attributes['content-desc'] || undefined,
    id: attributes['resource-id'] || undefined,
    hint: attributes.hint || undefined,
    frame: frameOf(element, scale),
    clickable: state('clickable'),
    longClickable: state('long-clickable'),
    checkable: state('checkable'),
    checked: state('checked'),
    focusable: state('focusable'),
    focused: state('focused'),
    scrollable: state('scrollable'),
    selected: state('selected'),
    password: state('password'),
    disabled: attributes.enabled === 'false' ? true : undefined,
    children: children.length > 0 ? children : undefined,
  }
}

function readDump<T>(
  target: AndroidTarget,
  output: string,
  parse: (text: string) => T | undefined,
): T {
  let dump: T | undefined
  try {
    dump = parse(output)
  } catch (error) {
    throw new LoupeError(
      'tool_failed',
      `loupe can't read the tree that uiautomator gave on ${target.serial}. ${error instanceof Error ? error.message : String(error)}`,
    )
  }
  if (dump) return dump

  if (output.includes('could not get idle state')) {
    throw new LoupeError(
      'not_idle',
      `The screen of ${target.serial} didn't keep still, so uiautomator can't read the tree. An animation that never stops can cause this. Take a screenshot instead, or stop the animation.`,
    )
  }
  const line = output
    .split(/\r?\n/)
    .map((text) => text.trim())
    .find(Boolean)
  throw new LoupeError(
    'tool_failed',
    line
      ? `uiautomator on ${target.serial} gave no tree: ${line.slice(0, MESSAGE_LIMIT)}`
      : `uiautomator on ${target.serial} gave no tree.`,
    // "null root node" comes while a window changes, often on a busy device.
    { transient: true },
  )
}

/** The reads for the page after loupe turns the service on, about 2 s each. */
export const CHROME_PAGE_READS = 4

/** Chrome's windows that can show a web page: not its first-run screens. */
const CHROME_PAGE_WINDOW = /ChromeTabbedActivity|CustomTabActivity/

/** The reads after one that a busy device failed to give. */
export const TRANSIENT_RETRIES = 2

/** The time between those reads, in ms. */
const TRANSIENT_RETRY_MS = 500

/**
 * A busy device fails some reads for a moment: uiautomator gives "null root
 * node" while a window changes (one read in three to six after a cold boot),
 * and `dumpsys` can come back unreadable. So a command that reads the screen
 * once reads again, and one such read doesn't end it. An adb call over its
 * time limit isn't read again here: each try costs that limit, and the waits
 * read past it.
 */
function isQuickRetry(error: unknown): boolean {
  return isTransient(error) && error.code !== 'timeout'
}

async function readOnce(
  target: AndroidTarget,
  app?: string,
): Promise<{ ui: AndroidUi; focus?: string }> {
  for (let retry = 0; ; retry++) {
    try {
      const { value: output, display } = await whileInFront(target, app, () =>
        dumpTree(target),
      )
      return { ui: treeOf(target, output, display), focus: display.focus }
    } catch (error) {
      if (retry >= TRANSIENT_RETRIES || !isQuickRetry(error)) throw error
      throwIfCancelled(target.signal)
      await sleep(TRANSIENT_RETRY_MS)
    }
  }
}

/**
 * Reads the tree of the window in front with `uiautomator dump`, only while
 * `app` is in front (see `whileInFront`). uiautomator waits until the screen
 * keeps still, so an animation that never stops gives `not_idle`. The
 * probe's node isn't in the tree; its report is in `probe`. A read that a
 * busy device fails to give is read again (`TRANSIENT_RETRIES`).
 *
 * With a tab of Chrome in front and no node of the page in the tree, it
 * turns an accessibility service on (`keepChromePage`), reads again until
 * the page is there, up to `CHROME_PAGE_READS` reads, and puts the settings
 * back. When it can't turn one on, `pageWarning` says why.
 */
export async function readAndroidUi(
  target: AndroidTarget,
  app?: string,
): Promise<AndroidUi> {
  const first = await readOnce(target, app)
  let { ui } = first
  if (
    browserOf(ui.app) !== 'chrome' ||
    hasPageNodes(ui.nodes, 'chrome') ||
    !CHROME_PAGE_WINDOW.test(first.focus ?? '')
  ) {
    return ui
  }
  const kept = await keepChromePage(target)
  if (!kept.on) return { ...ui, pageWarning: kept.why }
  try {
    for (let read = 0; read < CHROME_PAGE_READS; read++) {
      ui = (await readOnce(target, app)).ui
      if (browserOf(ui.app) !== 'chrome' || hasPageNodes(ui.nodes, 'chrome')) {
        break
      }
    }
  } finally {
    await kept.restore()
  }
  return ui
}

/** As `readAndroidUi`: the name of the read of a screen that can be a web page. */
export const readAndroidPageUi = readAndroidUi

/**
 * Reads the tree with no foreground check. Use it only for a window that
 * loupe knows by its focus, such as a system dialog, which has no app to
 * check.
 */
export async function readWindowTree(
  target: AndroidTarget,
  display: WindowDisplay,
): Promise<AndroidUi> {
  return treeOf(target, await dumpTree(target, display.focus), display)
}

export interface UiWindow {
  /** As uiautomator names it, for example `TYPE_INPUT_METHOD`. */
  type: string
  title: string
  nodes: UiNode[]
}

/**
 * Reads the tree of each window on the screen, from the top, with
 * `uiautomator dump --windows` and no foreground check. Use it only for a
 * window that the plain dump leaves out, such as a sheet of the keyboard.
 */
export async function readEachWindow(
  target: AndroidTarget,
  display: WindowDisplay,
): Promise<{ display: DisplayState; windows: UiWindow[] }> {
  const output = await dumpWith(
    target,
    ['exec-out', 'uiautomator', 'dump', '--windows', '/dev/tty'],
    display.focus,
  )
  const dumps = readDump(target, output, parseUiautomatorWindows)
  for (const dump of dumps) checkRotation(dump, display)

  const state = toDisplayState(display)
  return {
    display: state,
    windows: dumps.map(({ type, title, nodes }) => ({
      type,
      title,
      nodes: toNodes(nodes, state.scale, []),
    })),
  }
}

function dumpTree(target: AndroidTarget, focus?: string): Promise<string> {
  return dumpWith(
    target,
    ['exec-out', 'uiautomator', 'dump', '/dev/tty'],
    focus,
  )
}

/** The limit of the focus read after a tree read that ran out, in ms. */
const FOCUS_READ_MS = 10_000

/**
 * The app of the "isn't responding" dialog that has the focus now.
 * Undefined with no such dialog, and when the read fails.
 */
async function notRespondingInFocus(
  target: AndroidTarget,
): Promise<string | undefined> {
  try {
    const dump = await target.adb.text(
      ['shell', 'dumpsys', 'window', 'displays'],
      { timeout: FOCUS_READ_MS },
    )
    return notRespondingPackage(windowDisplayOf(target, dump).focus)
  } catch {
    return undefined
  }
}

/**
 * A tree read over its time limit gets a message with its cause.
 * uiautomator waits for a still screen. An app that doesn't respond never
 * gives one: System UI after a cold boot did this on API 37. Then
 * `dismiss` can't read the dialog to tap Wait either. A caller that read
 * the focus just before gives it (`focus`), and loupe reads it again only
 * when it isn't such a dialog: on a busy device the second read failed
 * too, and the cause stayed unsaid. With no such dialog, the message adds
 * that a screen that never keeps still also keeps uiautomator waiting
 * (a loading indicator did this on API 36). Any other failure keeps its
 * own message.
 */
async function dumpWith(
  target: AndroidTarget,
  args: readonly string[],
  focus?: string,
): Promise<string> {
  try {
    return await target.adb.text(args)
  } catch (error) {
    if (!(error instanceof LoupeError) || error.code !== 'timeout') throw error
    const hung =
      notRespondingPackage(focus) ?? (await notRespondingInFocus(target))
    if (hung === undefined) {
      throw new LoupeError(
        'timeout',
        `${error.message} uiautomator also waits for a still screen, so on a screen with an animation that never stops, such as a loading indicator, a second try fails the same way. Then take a screenshot to see the screen, and touch by point.`,
        { cause: error, transient: error.transient },
      )
    }
    // On a real device, the name of another app is the user's data.
    const whose = target.kind === 'device' ? '' : ` for ${hung}`
    throw new LoupeError(
      'timeout',
      `uiautomator can't read the screen of ${target.serial}: an "isn't responding" dialog${whose} has the focus, and uiautomator waits for a still screen that the app doesn't give. So "loupe dismiss" can't tap Wait either. After a cold boot, System UI does this for a minute or two: wait until Android closes the dialog, then try again.`,
      { cause: error, transient: true },
    )
  }
}

function checkRotation(dump: UiautomatorDump, display: WindowDisplay): void {
  if (dump.rotation !== undefined && dump.rotation !== display.rotation) {
    throw new LoupeError(
      'tool_failed',
      `The screen turned during the dump. Wait until it's still, then try again.`,
    )
  }
}

function treeOf(
  target: AndroidTarget,
  output: string,
  display: WindowDisplay,
): AndroidUi {
  const dump = readDump(target, output, parseUiautomatorDump)
  checkRotation(dump, display)

  const state = toDisplayState(display)
  const probes: ProbeNode[] = []
  const nodes = toNodes(dump.nodes, state.scale, probes)
  const probe = readProbe(probes)
  return {
    display: state,
    app: dump.nodes[0]?.attributes.package || undefined,
    nodes: withScrollEnds(nodes, scrollsOnScreen(probe), state.size),
    probe,
    ...(display.keyboard
      ? { keyboard: rectFromPixels(display.keyboard, state.scale) }
      : {}),
    ...(display.imeVisible ? { imeVisible: true } : {}),
  }
}
