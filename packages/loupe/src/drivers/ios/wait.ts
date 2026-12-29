import { elementsOnScreen, type Selector } from '../../core/element'
import { decodeCapture } from '../../core/screenshot'
import { type UiNode } from '../../core/ui'
import {
  type ElementResult,
  type ScreenBefore,
  screenBeforeAction,
  type StillResult,
  type StillSource,
  waitAfter,
  type WaitInput,
  type Waited,
  waitForElement,
  waitForStill,
  type WaitOptions,
} from '../../core/wait'
import { type Browser, selectorNodes, withBrowserWarning } from '../../core/web'
import { type IosTarget } from '../select'
import { whileIosInFront } from './display'
import { type RunnerClient } from './runner-client'
import { requestScreenshot } from './screenshot'
import { readIosUi } from './ui'

/**
 * The screenshots to compare, only while `app` is in front. A compare takes
 * the whole screen: the status bar changes only when the clock ticks, once
 * a minute, and that costs one more screenshot. The pixels stay in the
 * runner's order, as nothing turns them for a compare.
 */
export function stillSourceIos(
  runner: RunnerClient,
  target: IosTarget,
  app: string,
): StillSource {
  return {
    take: async () =>
      (
        await whileIosInFront(runner, target, app, () =>
          requestScreenshot(runner),
        )
      ).value,
    decode: decodeCapture,
    regionOf: async ({ width, height }) => ({ x: 0, y: 0, width, height }),
  }
}

/** Takes screenshots until two in a row are the same (see `stillSourceIos`). */
export function waitStillIos(
  runner: RunnerClient,
  target: IosTarget,
  app: string,
  options: WaitOptions,
): Promise<StillResult> {
  return waitForStill(stillSourceIos(runner, target, app), {
    ...options,
    signal: target.signal,
  })
}

/** Reads the tree until an element that `selector` names is on the screen. */
export async function waitForElementIos(
  runner: RunnerClient,
  target: IosTarget,
  app: string,
  selector: Selector,
  options: WaitOptions,
): Promise<ElementResult> {
  let browser: Browser | undefined
  let tree: readonly UiNode[] | undefined
  const result = await waitForElement(
    async () => {
      const ui = await readIosUi(runner, target, app)
      tree = ui.nodes
      const found = selectorNodes(ui, selector)
      browser = found.browser
      return elementsOnScreen(found.nodes, selector, ui.display.size)[0]
    },
    { ...options, signal: target.signal },
  )
  return withBrowserWarning({ ...result, tree }, browser)
}

/** The wait after an action on a simulator (see `waitAfter`). */
export function waitAfterActionIos(
  runner: RunnerClient,
  target: IosTarget,
  app: string,
  input: WaitInput,
  action: string,
  before?: ScreenBefore,
  treeBefore?: readonly UiNode[],
): Promise<Waited | undefined> {
  return waitAfter(
    {
      element: (selector, options) =>
        waitForElementIos(runner, target, app, selector, options),
      still: (options) => waitStillIos(runner, target, app, options),
      before,
      treeBefore,
    },
    input,
    action,
  )
}

/** The screen before an action on a simulator (see `screenBeforeAction`). */
export function screenBeforeActionIos(
  runner: RunnerClient,
  target: IosTarget,
  app: string,
  input: WaitInput,
): Promise<ScreenBefore | undefined> {
  return screenBeforeAction(
    stillSourceIos(runner, target, app),
    input,
    target.signal,
  )
}
