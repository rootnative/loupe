import { LoupeError } from '../../core/errors'
import { type UiNode } from '../../core/ui'
import { type Size } from '../../core/units'
import { type IosTarget } from '../select'
import { landscapeOf, SPRINGBOARD } from './display'
import { type RunnerClient } from './runner-client'
import { iosTreeOf } from './ui'

export interface Springboard {
  nodes: UiNode[]
  /**
   * The screen as Springboard has it now. It can differ from the screen of the
   * app in front: iOS shows the passcode sheet in portrait over an app in
   * landscape (iOS 18.6). Undefined for a tree with no frame.
   */
  size?: Size
}

/** The size of the root of a raw tree, or undefined when it has none. */
function rootSize(tree: unknown): Size | undefined {
  const { frame } = (tree ?? {}) as {
    frame?: { width?: unknown; height?: unknown }
  }
  const { width, height } = frame ?? {}
  return typeof width === 'number' && typeof height === 'number'
    ? { width, height }
    : undefined
}

/**
 * The windows of Springboard, which hold what iOS shows over an app, with
 * frames where a touch through Springboard lands.
 *
 * With an alert over an app in landscape, Springboard says that it's in
 * landscape and takes touches there, but its tree gives the alert in portrait
 * (iOS 18.6, both sides). So loupe turns those nodes, as it does with the
 * keyboard's. Only then it also asks for the side that is up.
 */
export async function readSpringboard(
  runner: RunnerClient,
  target: IosTarget,
): Promise<Springboard> {
  const { tree } = await runner.request({ cmd: 'tree', app: SPRINGBOARD })
  const size = rootSize(tree)
  if (!size || size.width <= size.height) {
    return { nodes: iosTreeOf(tree, target).nodes, size }
  }

  const { orientation: device } = await runner.request({
    cmd: 'display',
    app: SPRINGBOARD,
  })
  const orientation = landscapeOf(device)
  if (!orientation) {
    throw new LoupeError(
      'unsupported',
      `iOS shows something in landscape on ${target.name}, but the device orientation is ${String(device)}, so loupe can't tell which side is up. Run "loupe rotate" with landscape-left, landscape-right or portrait, then try again.`,
    )
  }
  return { nodes: iosTreeOf(tree, target, { orientation, size }).nodes, size }
}
