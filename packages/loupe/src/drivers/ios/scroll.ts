import { setTimeout as sleep } from 'node:timers/promises'
import { type CommandContext } from '../../core/context'
import { type Selector } from '../../core/element'
import { viewContent } from '../../core/scroll'
import {
  type ScrollOptions,
  scrollTo,
  type ScrollTo,
} from '../../core/scroll-to'
import { type Rect } from '../../core/units'
import { type IosTarget } from '../select'
import { requireIosApp } from './display'
import { withRunner } from './runner'
import { type RunnerClient } from './runner-client'
import { dragIos } from './touch'
import { readIosUi } from './ui'

/**
 * One stroke on iOS. A list keeps the finger's speed through a still hold
 * and flings at the lift (round 11: a drag of 349 pt with a 250 ms hold
 * moved the list 579 pt), so the stroke is slow, and loupe reads until the
 * list keeps still.
 */
const STROKE = { duration: 800, holdStart: 0, holdEnd: 300 }
const SETTLE_MS = 3000
const SETTLE_POLL_MS = 250

/** Reads until the scroll view shows the same twice, or the time is up. */
async function settle(
  runner: RunnerClient,
  target: IosTarget,
  app: string,
  view: Rect,
): Promise<void> {
  const deadline = Date.now() + SETTLE_MS
  let last: string | undefined
  for (;;) {
    const { nodes } = await readIosUi(runner, target, app)
    const now = viewContent(nodes, view, 'ios', app)
    if (now === last || Date.now() >= deadline) return
    last = now
    await sleep(SETTLE_POLL_MS)
  }
}

/** Drags the scroll view until the element shows (see `scrollTo`). */
export function scrollToIosWith(
  runner: RunnerClient,
  target: IosTarget,
  app: string,
  selector: Selector,
  options: ScrollOptions,
): Promise<ScrollTo> {
  return scrollTo(
    {
      platform: 'ios',
      app,
      signal: target.signal,
      read: () => readIosUi(runner, target, app),
      drag: async (from, to, view) => {
        await dragIos(runner, target, app, from, to, STROKE)
        await settle(runner, target, app, view)
      },
    },
    selector,
    options,
  )
}

/** `scroll-to` on a simulator: `app` first, then the runner. */
export function scrollToIos(
  context: CommandContext,
  target: IosTarget,
  app: string | undefined,
  selector: Selector,
  options: ScrollOptions,
): Promise<ScrollTo> {
  const inFront = requireIosApp(target, app)
  return withRunner(context, target, (runner) =>
    scrollToIosWith(runner, target, inFront, selector, options),
  )
}
