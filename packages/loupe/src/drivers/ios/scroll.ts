import { setTimeout as sleep } from 'node:timers/promises'
import { type CommandContext } from '../../core/context'
import { type Selector } from '../../core/element'
import {
  scrollStroke,
  scrollViewFor,
  shownFrame,
  viewContent,
} from '../../core/scroll'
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
import { requireNoCover } from './system-cover'
import { dragIos, swipeIos } from './touch'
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

/** A swipe this fast lets the list fling on after the lift. */
const FLING_MS = 100

/** The most fast swipes that bring a scroll view back to its top. */
const MAX_FLINGS = 3

export interface ScrolledOnceIos {
  /** The frame of the scroll view. */
  frame: Rect
  /** What the view showed before the scroll, from `viewContent`. */
  top: string
}

/**
 * Drags the largest vertical scroll view down by one stroke, as
 * `scroll-to` does. Gives undefined when the screen has none, or when the
 * view shows the same after the drag.
 */
export async function scrollOnceIos(
  runner: RunnerClient,
  target: IosTarget,
  app: string,
): Promise<ScrolledOnceIos | undefined> {
  const ui = await readIosUi(runner, target, app)
  const view = scrollViewFor(ui.nodes, 'down', ui.display.size, 'ios')
  if (!view) return undefined

  const top = viewContent(ui.nodes, view.frame, 'ios', app)
  const { from, to } = scrollStroke(
    shownFrame(view.frame, ui.display.size),
    'down',
  )
  await dragIos(runner, target, app, from, to, STROKE)
  await settle(runner, target, app, view.frame)
  const after = await readIosUi(runner, target, app)
  return viewContent(after.nodes, view.frame, 'ios', app) === top
    ? undefined
    : { frame: view.frame, top }
}

/**
 * Swipes fast toward the top until the view shows what it showed before
 * the scroll, `MAX_FLINGS` times at most, and less when the view stops
 * moving. Gives a warning when the top doesn't come back.
 */
export async function flingToTopIos(
  runner: RunnerClient,
  target: IosTarget,
  app: string,
  { frame, top }: ScrolledOnceIos,
): Promise<string[]> {
  const { from, to } = scrollStroke(frame, 'up')
  let shown: string | undefined
  let flings = 0
  while (flings < MAX_FLINGS) {
    await swipeIos(runner, target, app, from, to, FLING_MS)
    await settle(runner, target, app, frame)
    flings += 1
    const { nodes } = await readIosUi(runner, target, app)
    const now = viewContent(nodes, frame, 'ios', app)
    if (now === top) return []
    if (now === shown) break
    shown = now
  }
  return [
    `The scroll view didn't show its top again after ${flings} fast ${flings === 1 ? 'swipe' : 'swipes'} up, so the next check of this link can start lower down.`,
  ]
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
  return withRunner(context, target, async (runner) => {
    await requireNoCover(runner, target, inFront, 'a scroll moves nothing')
    return scrollToIosWith(runner, target, inFront, selector, options)
  })
}
