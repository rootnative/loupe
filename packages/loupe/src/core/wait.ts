import { setTimeout as sleep } from 'node:timers/promises'
import { z } from 'zod'
import {
  describeElement,
  type Element,
  elementSchema,
  type Selector,
  selectorsOf,
} from './element'
import { LoupeError, throwIfCancelled } from './errors'
import { type Image, type PixelRect } from './png'
import { type UiNode } from './ui'
import { round2 } from './units'

export const DEFAULT_WAIT_TIMEOUT = 10_000
export const DEFAULT_WAIT_INTERVAL = 250

/**
 * How long a screen that a link opened must stay the same before loupe
 * checks it, in ms: an entry animation can stop for a moment between its
 * steps, and a check then sees half of the screen.
 */
export const SCREEN_STILL_MS = 1000

/**
 * `SCREEN_STILL_MS`, or half of `timeout` when that is shorter: a short
 * wait must still be able to end with a still screen.
 */
export function screenStillFor(timeout: number): number {
  return Math.min(SCREEN_STILL_MS, timeout / 2)
}

/**
 * After an app shows a screen: waits until the screen stays the same for
 * `SCREEN_STILL_MS`, for up to `DEFAULT_WAIT_TIMEOUT`, so a check right
 * after it doesn't see half of an entry animation. It never fails the
 * command: it gives a warning when the screen doesn't keep still, or when
 * loupe can't take a screenshot. A cancel still stops it.
 */
export async function settleScreen(
  still: (options: WaitOptions) => Promise<StillResult>,
): Promise<string[]> {
  try {
    const result = await still({
      timeout: DEFAULT_WAIT_TIMEOUT,
      interval: DEFAULT_WAIT_INTERVAL,
      stillFor: SCREEN_STILL_MS,
    })
    if (result.still) return []
    return [
      `The app showed the screen, but it didn't stay the same for ${SCREEN_STILL_MS / 1000} s in ${round2(result.ms / 1000)} s: an animation or a loading indicator can still run. Run "wait" with "still" before a check, or take a screenshot to see the screen.`,
    ]
  } catch (error) {
    if (!(error instanceof LoupeError) || error.code === 'cancelled') {
      throw error
    }
    return [
      `The app showed the screen, but loupe couldn't see whether it keeps still: ${error.message}`,
    ]
  }
}

export const timeoutField = z
  .number()
  .int()
  .min(0)
  .max(600_000)
  .optional()
  .describe(
    `How long to wait at most, in ms. ${DEFAULT_WAIT_TIMEOUT} by default.`,
  )

/** The wait options of each action: the wait runs after the action. */
export const waitFields = {
  waitStill: z
    .boolean()
    .optional()
    .describe(
      "Then wait until the screen keeps still: two equal screenshots in a row, with the system bars left out. After a tap, double-tap or hold, it first waits up to 2 s for the screen to change, and gives a warning in waited when it didn't.",
    ),
  waitText: z
    .string()
    .min(1)
    .optional()
    .describe(
      "Then wait until an element with this text (the whole text) is on the screen. A text doesn't match a label: for an icon button, give waitLabel. With waitStill too, this wait comes first.",
    ),
  waitLabel: z
    .string()
    .min(1)
    .optional()
    .describe(
      'Then wait until an element with this accessibility label (content-desc on Android) is on the screen. With waitStill too, this wait comes first.',
    ),
  waitId: z
    .string()
    .min(1)
    .optional()
    .describe(
      'Then wait until an element with this id (the resource-id on Android, or the part after ":id/") is on the screen. With waitStill too, this wait comes first.',
    ),
  waitTimeout: timeoutField,
}

export interface WaitInput {
  waitStill?: boolean
  waitText?: string
  waitLabel?: string
  waitId?: string
  waitTimeout?: number
}

/** The element that the wait fields name: one of text, label and id, or none. */
export function waitSelectorOf({
  waitText,
  waitLabel,
  waitId,
}: WaitInput): Selector | undefined {
  const [selector, ...more] = selectorsOf({
    text: waitText,
    label: waitLabel,
    id: waitId,
  })
  if (more.length > 0) {
    throw new LoupeError(
      'invalid_input',
      'Name one element to wait for: one of waitText, waitLabel and waitId.',
    )
  }
  return selector
}

/**
 * The wait fields of an action's input. Call it before the action, so that
 * a wrong wait stops the call before the action runs.
 */
export function waitInputOf(input: WaitInput): WaitInput {
  waitSelectorOf(input)
  const { waitStill, waitText, waitLabel, waitId, waitTimeout } = input
  return { waitStill, waitText, waitLabel, waitId, waitTimeout }
}

export const waitedSchema = z.object({
  ms: z.number().describe('How long the wait took, in ms.'),
  frames: z
    .number()
    .optional()
    .describe('The screenshots taken until the screen kept still.'),
  reads: z
    .number()
    .optional()
    .describe('The reads of the tree until the element was on the screen.'),
  element: elementSchema
    .optional()
    .describe(
      'The first element on the screen with the text, label, hint or id.',
    ),
  warnings: z
    .array(z.string())
    .optional()
    .describe(
      "What can make the screen after the wait wrong, such as a touch that didn't change the screen.",
    ),
})

export type Waited = z.infer<typeof waitedSchema>

/** The `waited` field of an action's result. */
export const waitedField = waitedSchema
  .optional()
  .describe(
    'The wait after the action, from the wait options. Left out with no wait option.',
  )

export interface WaitOptions {
  timeout: number
  interval: number
  /**
   * For `waitForStill`: how long the screen must stay the same, in ms. With
   * none, two screenshots in a row that are the same are enough.
   */
  stillFor?: number
  /** Stops the wait with `cancelled`, before its next read. */
  signal?: AbortSignal
}

/**
 * True when the two images have the same size and the same pixels inside
 * `region`.
 */
export function sameRegion(a: Image, b: Image, region: PixelRect): boolean {
  if (a.width !== b.width || a.height !== b.height) return false
  const bytes = (image: Image, y: number) => {
    const start = (y * image.width + region.x) * 4
    return Buffer.from(
      image.data.buffer,
      image.data.byteOffset + start,
      region.width * 4,
    )
  }
  for (let y = region.y; y < region.y + region.height; y += 1) {
    if (!bytes(a, y).equals(bytes(b, y))) return false
  }
  return true
}

/** One screenshot: the PNG, and its pixels once something needs them. */
interface Frame {
  png: Buffer
  image?: Image
}

export interface StillSource {
  /** Takes one PNG of the screen. */
  take(): Promise<Buffer>
  decode(png: Buffer): Image
  /** The part of the image to compare: the screen with no system bars. */
  regionOf(image: Image): Promise<PixelRect>
}

export interface StillResult {
  still: boolean
  frames: number
  ms: number
}

/**
 * Takes screenshots until the screen stays the same inside the region for
 * `stillFor` ms, or with no `stillFor` until two in a row are the same, for
 * up to `timeout` ms. It takes two at least. Equal PNG bytes need no
 * decode. A screen can stop for a moment between the steps of its entry
 * animation, so a screen that must be whole asks for a longer `stillFor`.
 */
export async function waitForStill(
  source: StillSource,
  { timeout, interval, stillFor = 0, signal }: WaitOptions,
): Promise<StillResult> {
  const start = Date.now()
  const pixels = (frame: Frame) => (frame.image ??= source.decode(frame.png))

  let previous: Frame = { png: await source.take() }
  let previousAt = Date.now()
  let sameSince: number | undefined
  let frames = 1
  for (;;) {
    await sleep(interval)
    throwIfCancelled(signal)
    const current: Frame = { png: await source.take() }
    const now = Date.now()
    frames += 1
    let same = current.png.equals(previous.png)
    if (!same) {
      const image = pixels(current)
      same = sameRegion(pixels(previous), image, await source.regionOf(image))
    }
    sameSince = same ? (sameSince ?? previousAt) : undefined
    const still = sameSince !== undefined && now - sameSince >= stillFor
    const ms = now - start
    if (still || ms >= timeout) return { still, frames, ms }
    previous = current
    previousAt = now
  }
}

export interface ChangeResult {
  changed: boolean
  frames: number
  ms: number
}

/**
 * Takes screenshots until one differs from `from` inside the region, for up
 * to `timeout` ms. It takes one at least. Equal PNG bytes need no decode.
 */
export async function waitForChange(
  source: StillSource,
  from: Buffer,
  { timeout, interval, signal }: WaitOptions,
): Promise<ChangeResult> {
  const start = Date.now()
  let fromImage: Image | undefined
  let frames = 0
  for (;;) {
    throwIfCancelled(signal)
    const png = await source.take()
    frames += 1
    let changed = !png.equals(from)
    if (changed) {
      const image = source.decode(png)
      fromImage ??= source.decode(from)
      changed = !sameRegion(fromImage, image, await source.regionOf(image))
    }
    const ms = Date.now() - start
    if (changed || ms >= timeout) return { changed, frames, ms }
    await sleep(interval)
  }
}

/** The screen before an action, to see whether the action changed it. */
export interface ScreenBefore {
  /** Waits until the screen differs from the one before. */
  changed(): Promise<ChangeResult>
}

/**
 * Takes the screen now, for a `waitForChange` with these options later.
 * Undefined while loupe can't take it: another app in front.
 */
export async function takeScreenBefore(
  source: StillSource,
  options: WaitOptions,
): Promise<ScreenBefore | undefined> {
  let from: Buffer
  try {
    from = await source.take()
  } catch (error) {
    if (isNotYet(error)) return undefined
    throw error
  }
  return { changed: () => waitForChange(source, from, options) }
}

export interface ElementResult {
  /** Left out when no element came in time. */
  element?: Element
  reads: number
  ms: number
  /** The error of the last read, when that read failed: for the message. */
  lastError?: LoupeError
  /** What can make the element wrong, such as a button of the browser. */
  warnings?: string[]
  /** The tree of the last read that worked. */
  tree?: readonly UiNode[]
}

/** The errors that mean "not there yet": the wait goes on past them. */
const PASSING = new Set(['not_idle', 'app_not_in_front'])

/**
 * True for an error of a read that means "not there yet": the screen
 * doesn't keep still, another app is in front, or a read of a busy device
 * failed (`transient`).
 */
export function isNotYet(error: unknown): error is LoupeError {
  return (
    error instanceof LoupeError && (PASSING.has(error.code) || error.transient)
  )
}

/** True for a read error that a second try can pass (`LoupeError.transient`). */
export function isTransient(error: unknown): error is LoupeError {
  return error instanceof LoupeError && error.transient
}

/**
 * Reads the screen until `find` gives an element, for up to `timeout` ms.
 * A screen that doesn't keep still, or another app in front, counts as
 * "not yet". An app that stopped (`LoupeError.stopped`) after a read of
 * its screen ends the wait at once.
 */
export async function waitForElement(
  find: () => Promise<Element | undefined>,
  { timeout, interval, signal }: WaitOptions,
): Promise<ElementResult> {
  const start = Date.now()
  let reads = 0
  let lastError: LoupeError | undefined
  // A read of the app's screen worked: an app that stops after it doesn't
  // come back by itself. Before it, a link can still start the app.
  let seen = false
  for (;;) {
    throwIfCancelled(signal)
    reads += 1
    try {
      const element = await find()
      seen = true
      // The message quotes the last read: an error that a later read
      // passed says nothing of the screen now.
      lastError = undefined
      if (element) return { element, reads, ms: Date.now() - start }
    } catch (error) {
      if (seen && error instanceof LoupeError && error.stopped) {
        throw new LoupeError(
          error.code,
          `The app stopped during the wait, after loupe read its screen, so the wait ends: the app can have crashed. ${error.message}`,
          { cause: error },
        )
      }
      if (!isNotYet(error)) throw error
      lastError = error
    }
    const ms = Date.now() - start
    if (ms >= timeout) return { reads, ms, lastError }
    await sleep(interval)
  }
}

/** The two waits of one platform, for `waitAfter`. */
export interface Waiters {
  element(selector: Selector, options: WaitOptions): Promise<ElementResult>
  still(options: WaitOptions): Promise<StillResult>
  /** The screen before the action, from `screenBeforeAction`. */
  before?: ScreenBefore
  /** The tree before a touch by name, from its aim. */
  treeBefore?: readonly UiNode[]
}

/**
 * How long `waitStill` waits for the screen to differ from the screen
 * before the action, in ms: a busy app can act on a touch late, and the
 * screen keeps still until then.
 */
export const ACTION_CHANGE_MS = 2000

/**
 * The screen before an action, for `waitAfter`: only for `waitStill` with no
 * element to wait for. Undefined otherwise, or while loupe can't take it.
 */
export function screenBeforeAction(
  source: StillSource,
  input: WaitInput,
  signal?: AbortSignal,
): Promise<ScreenBefore | undefined> {
  if (!input.waitStill || waitSelectorOf(input)) {
    return Promise.resolve(undefined)
  }
  return takeScreenBefore(source, {
    timeout: Math.min(
      ACTION_CHANGE_MS,
      input.waitTimeout ?? DEFAULT_WAIT_TIMEOUT,
    ),
    interval: DEFAULT_WAIT_INTERVAL,
    signal,
  })
}

/**
 * The wait after an action: for the element first, then for a still screen,
 * both inside one timeout. A wait that runs out gives `timeout`, and its
 * message says that the action ran. With the screen before the action, the
 * still wait first waits for the screen to change: two equal screenshots
 * before the app acts on the touch prove nothing. A screen that doesn't
 * change gives a warning, not an error: a touch can change nothing.
 */
export async function waitAfter(
  waiters: Waiters,
  input: WaitInput,
  action: string,
): Promise<Waited | undefined> {
  const { waitStill, waitTimeout = DEFAULT_WAIT_TIMEOUT } = input
  const selector = waitSelectorOf(input)
  if (!waitStill && !selector) return undefined

  const start = Date.now()
  const interval = DEFAULT_WAIT_INTERVAL
  const waited: Waited = { ms: 0 }
  if (selector) {
    const found = await waiters.element(selector, {
      timeout: waitTimeout,
      interval,
    })
    if (!found.element) {
      const what = `${selector.by} ${JSON.stringify(selector.value)}`
      throw new LoupeError(
        'timeout',
        `The ${action} ran, but ${noElement(what, found)}${sameTree(action, waiters.treeBefore, found)}`,
      )
    }
    waited.element = found.element
    waited.reads = found.reads
    if (found.warnings?.length) waited.warnings = [...found.warnings]
  }
  if (waitStill) {
    const change = await waiters.before?.changed()
    if (change && !change.changed) {
      waited.warnings = [
        ...(waited.warnings ?? []),
        `The screen didn't change in ${change.ms} ms after the ${action}. A busy app can act on it later, and a check now can see the screen before it. When the ${action} must change the screen, wait with waitText, waitLabel or waitId for what it shows.`,
      ]
    }
    const timeout = Math.max(0, waitTimeout - (Date.now() - start))
    const still = await waiters.still({ timeout, interval })
    if (!still.still) {
      throw new LoupeError(
        'timeout',
        `The ${action} ran, but ${notStill(still)}`,
      )
    }
    waited.frames = still.frames
  }
  waited.ms = Date.now() - start
  return waited
}

/**
 * What to do when the last read gave the tree from before the touch. An
 * element can have a part that takes no touch: in the file picker of iOS,
 * the icon of a file picks it.
 */
function sameTree(
  action: string,
  before: readonly UiNode[] | undefined,
  { tree, lastError }: ElementResult,
): string {
  const isSame =
    before !== undefined &&
    lastError === undefined &&
    JSON.stringify(tree) === JSON.stringify(before)
  return isSame
    ? ` The tree is the same as before the ${action}, so the ${action} may have done nothing. Take a screenshot: when the element has more than one part, such as an icon and a name, touch another part by its point.`
    : ''
}

export function notStill({ frames, ms }: StillResult): string {
  return `the screen didn't keep still in ${ms} ms (${frames} screenshots). An animation that never stops can cause this; take a screenshot instead.`
}

export function noElement(what: string, result: ElementResult): string {
  const why = result.lastError
    ? ` The last read said: ${result.lastError.message}`
    : ''
  return `no element with the ${what} came on the screen in ${result.ms} ms (${result.reads} reads).${why}`
}

/** The summary of an action, and a "Then waited …" line when it waited. */
export function withWaited(summary: string, waited?: Waited): string {
  if (!waited) return summary
  return [
    `${summary}\nThen ${describeWaited(waited)}.`,
    ...(waited.warnings ?? []).map((warning) => `Warning: ${warning}`),
  ].join('\n')
}

/**
 * For a person, with no capital and no full stop: `waited 2.1 s for
 * "Title" (3 reads), then until still (2 screenshots)`.
 */
export function describeWaited({ ms, frames, reads, element }: Waited): string {
  const parts: string[] = []
  if (element) {
    parts.push(`for ${describeElement(element)} (${reads ?? 1} reads)`)
  }
  if (frames !== undefined) parts.push(`until still (${frames} screenshots)`)
  return `waited ${round2(ms / 1000)} s ${parts.join(', then ')}`
}

/**
 * Waits until `ms` have passed since `start`, a time from `Date.now()`. A
 * timer can end up to 1 ms early on that clock, so it reads the clock again.
 */
export async function untilElapsed(start: number, ms: number): Promise<void> {
  for (let left = ms - (Date.now() - start); left > 0;) {
    await sleep(left)
    left = ms - (Date.now() - start)
  }
}
