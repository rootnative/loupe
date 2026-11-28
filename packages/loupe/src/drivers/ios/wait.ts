import { elementsOnScreen, type Selector } from '../../core/element'
import { decodeCapture } from '../../core/screenshot'
import {
  type ElementResult,
  type StillResult,
  waitForElement,
  waitForStill,
  type WaitOptions,
} from '../../core/wait'
import { type IosTarget } from '../select'
import { whileIosInFront } from './display'
import { type RunnerClient } from './runner-client'
import { requestScreenshot } from './screenshot'
import { readIosUi } from './ui'

/**
 * Takes screenshots until two in a row are the same, only while `app` is
 * in front. It compares the whole screen: the status bar changes only when
 * the clock ticks, once a minute, and that costs one more screenshot. The
 * pixels stay in the runner's order, as nothing turns them for a compare.
 */
export function waitStillIos(
  runner: RunnerClient,
  target: IosTarget,
  app: string,
  options: WaitOptions,
): Promise<StillResult> {
  return waitForStill(
    {
      take: async () =>
        (
          await whileIosInFront(runner, target, app, () =>
            requestScreenshot(runner),
          )
        ).value,
      decode: decodeCapture,
      regionOf: async ({ width, height }) => ({ x: 0, y: 0, width, height }),
    },
    { ...options, signal: target.signal },
  )
}

/** Reads the tree until an element that `selector` names is on the screen. */
export function waitForElementIos(
  runner: RunnerClient,
  target: IosTarget,
  app: string,
  selector: Selector,
  options: WaitOptions,
): Promise<ElementResult> {
  return waitForElement(
    async () => {
      const ui = await readIosUi(runner, target, app)
      return elementsOnScreen(ui.nodes, selector, ui.display.size)[0]
    },
    { ...options, signal: target.signal },
  )
}
