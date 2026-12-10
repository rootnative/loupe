import { LoupeError } from '../../core/errors'
import { type UiNode } from '../../core/ui'
import { intersection } from '../../core/units'
import { type Waited } from '../../core/wait'
import { type IosTarget } from '../select'
import { focusValue } from './keys'
import { type RunnerClient } from './runner-client'
import { readIosUi } from './ui'

function flat(nodes: readonly UiNode[]): UiNode[] {
  return nodes.flatMap((node) => [node, ...flat(node.children ?? [])])
}

/**
 * The warning when a field has the keyboard focus but no keyboard shows on
 * the screen (LT72). With "Connect Hardware Keyboard" on, the simulator
 * keeps its keyboard below the screen: iOS 18.6 gave a `keyboard` node at
 * (0, 946, 402, 233) on a screen 874 pt tall. loupe reads the tree only
 * when a field has the focus. A read that fails gives no warning.
 */
export async function hiddenKeyboardWarningIos(
  runner: RunnerClient,
  target: IosTarget,
  app: string,
): Promise<string | undefined> {
  try {
    if (!(await focusValue(runner, app))) return undefined
    const ui = await readIosUi(runner, target, app)
    const screen = { x: 0, y: 0, ...ui.display.size }
    const shows = flat(ui.nodes).some(
      (node) =>
        node.type === 'keyboard' && intersection(node.frame, screen) !== null,
    )
    if (shows) return undefined
  } catch (error) {
    if (!(error instanceof LoupeError) || error.code === 'cancelled') {
      throw error
    }
    return undefined
  }
  return 'A field has the keyboard focus, but no keyboard shows on the screen, so a check now sees the screen with no keyboard. The simulator does this when "Connect Hardware Keyboard" is on. Ask the user to turn it off in the Simulator app (I/O > Keyboard > Connect Hardware Keyboard, or Shift-Command-K), then tap the field again.'
}

/**
 * `waited` with the warning of a hidden keyboard, when one is. Only after a
 * wait: right after a touch, the keyboard can still be on its way.
 */
export async function withKeyboardWarningIos(
  runner: RunnerClient,
  target: IosTarget,
  app: string,
  waited: Waited | undefined,
): Promise<Waited | undefined> {
  if (!waited) return undefined
  const warning = await hiddenKeyboardWarningIos(runner, target, app)
  if (!warning) return waited
  return { ...waited, warnings: [...(waited.warnings ?? []), warning] }
}
