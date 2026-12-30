import { setTimeout as sleep } from 'node:timers/promises'
import { labelledOverlays } from '../../core/check'
import {
  type Closed,
  type Dismissed,
  type DismissOptions,
  type DismissWay,
  type Layer,
  LAYER_NAMES,
  MAX_LAYERS,
  WAY_NAMES,
} from '../../core/dismiss'
import { screenAboveKeyboard } from '../../core/element'
import { LoupeError, throwIfCancelled } from '../../core/errors'
import { type UiNode } from '../../core/ui'
import {
  containsRect,
  type Point,
  type Rect,
  rectCentre,
  round2,
  type Size,
} from '../../core/units'
import { type IosTarget } from '../select'
import { SPRINGBOARD } from './display'
import { focusValue } from './keys'
import { EVENT_TIMEOUT_MS, type RunnerClient } from './runner-client'
import { buttonsOf, readSystemCover } from './system-cover'
import { readIosUi } from './ui'

/**
 * The labels of a button that closes an alert and answers nothing that
 * matters, in this order. "Don’t Allow" answers a permission alert: a
 * person who closes it says no.
 */
const CLOSERS = [
  'Cancel',
  'Close',
  'Not Now',
  'Dismiss',
  'Don’t Allow',
  "Don't Allow",
  'No',
]

interface Found {
  layer: Layer
  /** Tells one layer from the next of the same kind: two alerts in a row. */
  key: string
  /**
   * The tap that closes it, or the cancel key of its keyboard when there's no
   * `point`; none when loupe can't choose one.
   */
  close?: { app: string; way: DismissWay; point?: Point; label?: string }
  /** Why loupe stops at this layer. */
  warning?: string
}

/** `the share sheet` → `The share sheet`. */
const sentence = (name: string): string =>
  `${name[0]?.toUpperCase() ?? ''}${name.slice(1)}`

function flat(nodes: readonly UiNode[]): UiNode[] {
  return nodes.flatMap((node) => [node, ...flat(node.children ?? [])])
}

const hasSize = ({ frame }: UiNode): boolean =>
  frame.width > 0 && frame.height > 0

/** The button that closes an alert: a known closer, or the only button. */
function closerOf(buttons: readonly UiNode[]): UiNode | undefined {
  for (const label of CLOSERS) {
    const button = buttons.find((node) => node.label === label)
    if (button) return button
  }
  return buttons.length === 1 ? buttons[0] : undefined
}

function alertLayer(layer: Layer, alert: UiNode, app: string): Found {
  const key = `${layer}:${alert.label ?? ''}`
  const buttons = buttonsOf(alert)
  const button = closerOf(buttons)
  if (button) {
    return {
      layer,
      key,
      close: {
        app,
        point: rectCentre(button.frame),
        way: 'tap-button',
        label: button.label,
      },
    }
  }
  const list = buttons
    .map(({ label, frame }) => {
      const { x, y } = rectCentre(frame)
      return `"${label}" at (${round2(x)}, ${round2(y)})`
    })
    .join(', ')
  return {
    layer,
    key,
    warning: `${sentence(LAYER_NAMES[layer])} "${alert.label ?? ''}" has no button that closes it with no answer, so loupe taps none: ${list || 'no button'}. Choose one, and tap it by its point.`,
  }
}

/**
 * The share sheet: its Close button, else a tap above it, where the
 * popover's dismiss region is. iOS 26's sheet has no Close button.
 */
function shareSheetLayer(
  nodes: readonly UiNode[],
  app: string,
  width: number,
): Found {
  const key = 'share-sheet'
  const button = nodes.find(
    (node) =>
      node.type === 'button' &&
      (node.id === 'header.closeButton' || node.label === 'Close') &&
      hasSize(node),
  )
  if (button) {
    return {
      layer: 'share-sheet',
      key,
      close: {
        app,
        point: rectCentre(button.frame),
        way: 'tap-button',
        label: button.label,
      },
    }
  }
  const content = nodes.find(
    (node) =>
      node.id === 'UIActivityContentView' ||
      node.id === 'activityCollectionView',
  )
  const top = content?.frame.y ?? 0
  return {
    layer: 'share-sheet',
    key,
    close: {
      app,
      point: { x: width / 2, y: top > 80 ? top / 2 : 40 },
      way: 'tap-outside',
    },
  }
}

/** Where loupe tries a tap on an overlay, as shares of its frame. */
const OVERLAY_SPOTS = [0.5, 0.3, 0.7, 0.15, 0.85]

const isInside = (point: Point, { x, y, width, height }: Rect): boolean =>
  point.x >= x && point.x <= x + width && point.y >= y && point.y <= y + height

/**
 * Each list of siblings from `node` up to `nodes`, with the node of the
 * path in it: first `node` among its siblings, then its parent among its
 * own, and so on. Undefined when `node` isn't in the tree.
 */
function levelsOf(
  node: UiNode,
  nodes: readonly UiNode[],
): { siblings: readonly UiNode[]; at: UiNode }[] | undefined {
  if (nodes.includes(node)) return [{ siblings: nodes, at: node }]
  for (const each of nodes) {
    const below = levelsOf(node, each.children ?? [])
    if (below) return [...below, { siblings: nodes, at: each }]
  }
  return undefined
}

/**
 * The siblings after `node` in the tree, with what they hold: the surface of
 * a menu or a sheet sits beside its scrim in one container, and is drawn
 * over it. A scrim with no sibling after it can sit alone in a wrapper of
 * its own frame, with the sheet in the next wrapper (a side sheet), so
 * loupe goes up through such wrappers to the first that has a sibling
 * after it. The page lies in another branch of the tree, under the scrim,
 * and its place in the tree says nothing about what is drawn on top (a
 * menu's page branch can come after the scrim's container), so loupe goes
 * no higher.
 */
function laterSiblings(node: UiNode, nodes: readonly UiNode[]): UiNode[] {
  for (const { siblings, at } of levelsOf(node, nodes) ?? []) {
    const sameFrame =
      containsRect(at.frame, node.frame) && containsRect(node.frame, at.frame)
    if (!sameFrame) return []
    const after = siblings.slice(siblings.indexOf(at) + 1)
    if (after.length > 0) return flat(after)
  }
  return []
}

/**
 * A point of `overlay` that no element over it covers, so a tap there
 * reaches the overlay's scrim, not an item of its menu or sheet. An element
 * whose frame holds the whole overlay, such as a full-screen wrapper, takes
 * no touch of its own, and doesn't count. `windows` are the frames of other
 * windows over the overlay, such as the keyboard.
 */
function freePoint(
  overlay: UiNode,
  tree: readonly UiNode[],
  windows: readonly Rect[] = [],
): Point | undefined {
  const { x, y, width, height } = overlay.frame
  const over = [
    ...laterSiblings(overlay, tree)
      .filter(
        (node) => hasSize(node) && !containsRect(node.frame, overlay.frame),
      )
      .map(({ frame }) => frame),
    ...windows,
  ]
  for (const down of OVERLAY_SPOTS) {
    for (const across of OVERLAY_SPOTS) {
      const point = { x: x + width * across, y: y + height * down }
      if (!over.some((frame) => isInside(point, frame))) return point
    }
  }
  return undefined
}

/**
 * The app's own overlay, such as the menu or the sheet of a component
 * library: its scrim, or its outside-press region, is a full-screen
 * element with a label and a touch (`labelledOverlays`). iOS has no Back,
 * so loupe taps the scrim where nothing else is.
 */
function overlayLayer(
  overlay: UiNode,
  tree: readonly UiNode[],
  app: string,
): Found {
  const label = overlay.label ?? ''
  const key = `app-overlay:${label}`
  const point = freePoint(overlay, tree)
  if (point) {
    return {
      layer: 'app-overlay',
      key,
      close: { app, point, way: 'tap-outside', label },
    }
  }
  return {
    layer: 'app-overlay',
    key,
    warning: `Other elements cover each point of the app's overlay "${label}" that loupe tries, so loupe taps none. Tap "${label}" by its point, or close the overlay the way the app offers.`,
  }
}

const isShareSheet = ({ id }: UiNode): boolean =>
  id === 'ActivityListView' || (id?.startsWith('ShareSheet') ?? false)

/**
 * The scroll view of Safari's search intro ("Safari search now shows
 * personalized suggestions…"), which comes over the address field at its
 * first edit (iOS 18).
 */
const SEARCH_INTRO = 'UniversalSearchFirstTimeExperienceView'

/** The region around a popover that closes it with a tap. */
const POPOVER_DISMISS_REGION = 'PopoverDismissRegion'

/** The nodes from the root of `tree` down to `node`, `node` last. */
function pathTo(node: UiNode, tree: readonly UiNode[]): UiNode[] {
  for (const each of tree) {
    if (each === node) return [each]
    const below = pathTo(node, each.children ?? [])
    if (below.length > 0) return [each, ...below]
  }
  return []
}

/**
 * The nodes after `node` and what it holds, in the order of the tree. A
 * later node is drawn over an earlier one: Safari's address bar comes after
 * its page.
 */
function nodesAfter(node: UiNode, tree: readonly UiNode[]): UiNode[] {
  const all = flat(tree)
  const index = all.indexOf(node)
  return index === -1 ? [] : all.slice(index + flat([node]).length)
}

/**
 * Safari's search intro. In landscape it's a popover with a dismiss region
 * around it; in portrait it fills the screen (iOS 18.6). The keyboard and
 * its bar of suggestions cover the lower part, and in portrait Safari's
 * address bar covers Continue, and the close button at the top right isn't
 * in the tree. So loupe taps a button of the intro only where nothing
 * covers it: a tap on a covered Continue reached the address field. Else it
 * taps a point of the dismiss region above the keyboard that nothing
 * covers. Else it taps nothing, and says what it found.
 */
function searchIntroLayer(
  intro: UiNode,
  tree: readonly UiNode[],
  size: Size,
  app: string,
): Found {
  const layer = 'app-dialog'
  const key = 'app-dialog:search-intro'
  const screen = { x: 0, y: 0, ...size }
  // The popover: the outermost node above the intro that doesn't fill the
  // screen. In portrait, the intro itself.
  const sheet =
    pathTo(intro, tree).find(
      (node) => !containsRect(node.frame, screen, 0.5),
    ) ?? intro
  const nodes = flat(tree)
  const keyboardTop = screenAboveKeyboard(tree, size).height
  const underKeyboard = (node: UiNode): boolean =>
    rectCentre(node.frame).y >= keyboardTop
  // A node over the whole screen is a wrapper, and takes no touch.
  const underAnother = (node: UiNode): boolean =>
    nodesAfter(node, tree).some(
      (later) =>
        hasSize(later) &&
        !containsRect(later.frame, screen, 0.5) &&
        isInside(rectCentre(node.frame), later.frame),
    )
  const buttons = flat([sheet]).filter(
    (node) => node.type === 'button' && hasSize(node),
  )
  const free = buttons.filter(
    (node) => !underKeyboard(node) && !underAnother(node),
  )
  const button = [...CLOSERS, 'Continue']
    .map((label) => free.find((node) => node.label === label))
    .find((found) => found !== undefined)
  if (button) {
    return {
      layer,
      key,
      close: {
        app,
        point: rectCentre(button.frame),
        way: 'tap-button',
        label: button.label,
      },
    }
  }
  const region = nodes.find(
    (node) => node.id === POPOVER_DISMISS_REGION && hasSize(node),
  )
  const keyboard = {
    x: 0,
    y: keyboardTop,
    width: size.width,
    height: size.height - keyboardTop,
  }
  const point = region && freePoint(region, tree, [keyboard])
  if (point) return { layer, key, close: { app, point, way: 'tap-outside' } }
  const list = buttons
    .map((node) => {
      const { x, y } = rectCentre(node.frame)
      const name = node.label ? `"${node.label}"` : 'a button with no label'
      const covered = underKeyboard(node)
        ? ', under the keyboard'
        : underAnother(node)
          ? ', under another element'
          : ''
      return `${name} at (${round2(x)}, ${round2(y)})${covered}`
    })
    .join('; ')
  return {
    layer,
    key,
    warning: `Safari's search intro shows, and loupe found no button of it that it can tap: ${list || 'no button'}. Its close button can be out of the tree. Take a screenshot, then tap the close button at the top of the intro, or the dimmed area around it, by its point.`,
  }
}

const PASSCODE_LAYER: Found = {
  layer: 'passcode-sheet',
  key: 'passcode-sheet',
  close: { app: SPRINGBOARD, way: 'cancel-key' },
}

/**
 * The keys that cancel the passcode sheet. Its keyboard has a cancel key while
 * the field is empty, and enter presses it. That key isn't in the tree (iOS
 * 18.6).
 */
async function cancelKeys(runner: RunnerClient, app: string): Promise<string> {
  const field = await focusValue(runner, app)
  return `${'\b'.repeat([...(field?.value ?? '')].length)}\n`
}

/**
 * The top layer over `app`, from the top: an alert or the passcode sheet of
 * iOS on Springboard, an alert of the app, the share sheet, Safari's search
 * intro (an `app-dialog`), the keyboard, the app's own overlay. Undefined when
 * none shows. Reading the app's tree checks that the app is in front.
 */
async function topLayer(
  runner: RunnerClient,
  target: IosTarget,
  app: string,
): Promise<Found | undefined> {
  const cover = await readSystemCover(runner, target)
  if (cover?.kind === 'alert') {
    return alertLayer('system-alert', cover.node, SPRINGBOARD)
  }
  if (cover) return PASSCODE_LAYER

  const ui = await readIosUi(runner, target, app)
  const nodes = flat(ui.nodes)
  const alert = nodes.find((node) => node.type === 'alert' && hasSize(node))
  if (alert) return alertLayer('app-dialog', alert, app)
  if (nodes.some(isShareSheet)) {
    return shareSheetLayer(nodes, app, ui.display.size.width)
  }
  const intro = nodes.find((node) => node.id === SEARCH_INTRO && hasSize(node))
  if (intro) return searchIntroLayer(intro, ui.nodes, ui.display.size, app)
  if (nodes.some((node) => node.type === 'keyboard' && hasSize(node))) {
    return {
      layer: 'keyboard',
      key: 'keyboard',
      warning:
        'iOS has no key that hides the keyboard, so loupe stops there. Tap outside the field in the app, or end the edit the way the app offers.',
    }
  }
  const overlay = labelledOverlays({ ...ui, platform: 'ios', app }).at(-1)
  return overlay ? overlayLayer(overlay, ui.nodes, app) : undefined
}

/**
 * Closes the top layer over `app` with a tap, then reads until it's gone.
 * With `all`, each layer from the top, up to `MAX_LAYERS`. A layer that
 * loupe can't close (the keyboard, an alert with no button that cancels)
 * ends the call: it's `next`, with the reason in `warnings`.
 */
export async function dismissIos(
  runner: RunnerClient,
  target: IosTarget,
  app: string,
  { all = false, limit = 5000, interval = 250 }: DismissOptions = {},
): Promise<Dismissed> {
  const closed: Closed[] = []
  for (;;) {
    throwIfCancelled(target.signal)
    const found = await topLayer(runner, target, app)
    if (!found) return { app, closed }
    if (!found.close || closed.length >= (all ? MAX_LAYERS : 1)) {
      return {
        app,
        closed,
        next: found.layer,
        ...(found.warning && !found.close ? { warnings: [found.warning] } : {}),
      }
    }

    const { close } = found
    const start = Date.now()
    await runner.request(
      close.point
        ? { cmd: 'tap', app: close.app, ...close.point }
        : {
            cmd: 'type',
            app: close.app,
            text: await cancelKeys(runner, close.app),
          },
      { timeout: EVENT_TIMEOUT_MS },
    )
    for (;;) {
      const now = await topLayer(runner, target, app)
      if (now?.key !== found.key) break
      if (Date.now() - start >= limit) {
        throw new LoupeError(
          'timeout',
          `${sentence(LAYER_NAMES[found.layer])} still shows ${limit} ms after loupe tried to close it ${WAY_NAMES[close.way]}.`,
        )
      }
      await sleep(interval)
    }
    closed.push({
      layer: found.layer,
      ...(close.label === undefined ? {} : { label: close.label }),
      way: close.way,
      ms: Date.now() - start,
    })
  }
}
