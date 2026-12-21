import { setTimeout as sleep } from 'node:timers/promises'
import { type DisplayState } from '../../core/display'
import { throwIfCancelled } from '../../core/errors'
import { isNotYet } from '../../core/wait'
import { type IosTarget } from '../select'
import { type RunnerClient } from './runner-client'
import { readIosUi } from './ui'

/** How long loupe waits after a turn for the app's layout to follow. */
export const LAYOUT_WAIT_MS = 5000

export interface LayoutWaitOptions {
  timeout?: number
  interval?: number
}

/**
 * After a turn, iOS turns the screen at once, but React Native lays the app
 * out again a moment later, so a read right after the turn can give frames
 * of the old layout. With the probe, this waits until the probe's window
 * has the orientation of `display`: React gives the other views their new
 * frames in the same render. With no probe, there is nothing to wait for.
 * It gives a warning, never an error, when the layout doesn't follow.
 */
export async function waitForLayoutIos(
  runner: RunnerClient,
  target: IosTarget,
  app: string,
  display: DisplayState,
  { timeout = LAYOUT_WAIT_MS, interval = 250 }: LayoutWaitOptions = {},
): Promise<string[]> {
  const landscape = display.size.width > display.size.height
  const deadline = Date.now() + timeout
  let old: { width: number; height: number } | undefined
  for (;;) {
    throwIfCancelled(target.signal)
    try {
      const window = (await readIosUi(runner, target, app)).probe?.report
        ?.window
      if (!window || window.width > window.height === landscape) return []
      old = window
    } catch (error) {
      if (!isNotYet(error)) throw error
    }
    if (Date.now() >= deadline) {
      const seconds = timeout / 1000
      return [
        old
          ? `The app's probe still gave the window of the old orientation, ${old.width} × ${old.height} pt, ${seconds} s after the turn, so the app can still show its old layout. Read the screen again before you measure.`
          : `loupe couldn't read the app's screen in ${seconds} s after the turn, so it can't tell that the app has its new layout. Read the screen again before you measure.`,
      ]
    }
    await sleep(interval)
  }
}
