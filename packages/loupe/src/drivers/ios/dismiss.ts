import { setTimeout as sleep } from 'node:timers/promises'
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
import { LoupeError, throwIfCancelled } from '../../core/errors'
import { type UiNode } from '../../core/ui'
import { type Point, rectCentre, round2 } from '../../core/units'
import { type IosTarget } from '../select'
import { SPRINGBOARD } from './display'
import { type RunnerClient } from './runner-client'
import { iosTreeOf, readIosUi } from './ui'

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

/** XCUITest answers a tap after the app is idle. */
const TAP_TIMEOUT_MS = 60_000

interface Found {
  layer: Layer
  /** Tells one layer from the next of the same kind: two alerts in a row. */
  key: string
  /** The tap that closes it; none when loupe can't choose one. */
  close?: { app: string; point: Point; way: DismissWay; label?: string }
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
  const buttons = flat([alert]).filter(
    (node) => node.type === 'button' && node.label && hasSize(node),
  )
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

const isShareSheet = ({ id }: UiNode): boolean =>
  id === 'ActivityListView' || (id?.startsWith('ShareSheet') ?? false)

/**
 * The top layer over `app`, from the top: an alert of iOS on Springboard,
 * an alert of the app, the share sheet, the keyboard. Undefined when none
 * shows. Reading the app's tree checks that the app is in front.
 */
async function topLayer(
  runner: RunnerClient,
  target: IosTarget,
  app: string,
): Promise<Found | undefined> {
  const { tree } = await runner.request({ cmd: 'tree', app: SPRINGBOARD })
  const system = flat(iosTreeOf(tree, target).nodes).find(
    (node) => node.type === 'alert' && hasSize(node),
  )
  if (system) return alertLayer('system-alert', system, SPRINGBOARD)

  const ui = await readIosUi(runner, target, app)
  const nodes = flat(ui.nodes)
  const alert = nodes.find((node) => node.type === 'alert' && hasSize(node))
  if (alert) return alertLayer('app-dialog', alert, app)
  if (nodes.some(isShareSheet)) {
    return shareSheetLayer(nodes, app, ui.display.size.width)
  }
  if (nodes.some((node) => node.type === 'keyboard' && hasSize(node))) {
    return {
      layer: 'keyboard',
      key: 'keyboard',
      warning:
        'iOS has no key that hides the keyboard, so loupe stops there. Tap outside the field in the app, or end the edit the way the app offers.',
    }
  }
  return undefined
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
      { cmd: 'tap', app: close.app, ...close.point },
      { timeout: TAP_TIMEOUT_MS },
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
