import path from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import { z } from 'zod'
import { type ScreenCheck, screenCheckSchema } from './check'
import { type CommandContext } from './context'
import { contactSheet, type SheetCell } from './contact-sheet'
import { ORIENTATIONS, type Orientation } from './display'
import { closeOnes, describeSelector, type Selector } from './element'
import { ERROR_CODES, LoupeError, throwIfCancelled } from './errors'
import { isWebLink } from './link'
import { writeOutputFile } from './output-file'
import { decodePng, encodePng, type Image, scaleDown } from './png'
import { normalRoute } from './probe'
import {
  DEFAULT_WAIT_INTERVAL,
  DEFAULT_WAIT_TIMEOUT,
  type ElementResult,
  isNotYet,
  noElement,
  type ScreenBefore,
} from './wait'

/** The themes that a sweep can set. */
export const SWEEP_THEMES = ['light', 'dark'] as const

export type SweepTheme = (typeof SWEEP_THEMES)[number]

/** The layout directions that a sweep can set. */
export const SWEEP_DIRECTIONS = ['ltr', 'rtl'] as const

export type SweepDirection = (typeof SWEEP_DIRECTIONS)[number]

/** Milliseconds for an app that starts again to show its route, as `expo-open` has. */
export const RESTART_TIMEOUT = 120_000

/** The width of each thumbnail of a contact sheet, in px. */
const THUMBNAIL_WIDTH = 240
/** The cell of a screen with no screenshot, in px. */
const NO_SHOT = { width: THUMBNAIL_WIDTH, height: 427 }

export interface DeviceLook {
  orientation: Orientation
  /** The theme setting: light, dark, or what the platform has besides. */
  theme: string
}

/** A scroll view that `scroll` moved down, to bring back to its top. */
export interface Scrolled {
  /** Gives a warning when the top doesn't come back. */
  back(): Promise<string[]>
}

/**
 * The Metro of the app in Expo Go: for a sweep with directions, and for
 * what a cold open needs to know about the app.
 */
export interface SweepMetro {
  context: CommandContext
  port: number
}

/** What a sweep needs from a device. Each call is for the app under test. */
export interface SweepDriver {
  look(): Promise<DeviceLook>
  /**
   * With `cold`, the app is stopped, and the open starts it; with
   * `direction`, a cold open waits until the app shows that direction; with
   * `probe`, the app showed a probe with a route before, so a cold open
   * takes no screen with no probe for the app.
   */
  open(
    url: string,
    options: { cold: boolean; direction?: SweepDirection; probe?: boolean },
  ): Promise<void>
  /** Stops the app, so the next open starts it again. */
  reload(): Promise<void>
  /** Turns the screen when it isn't in this orientation. */
  rotate(orientation: Orientation): Promise<void>
  /** Sets the theme when it isn't this one. Gives its warnings. */
  setTheme(theme: SweepTheme): Promise<string[]>
  /** The text size of the system now, as a scale: 1 is the default. */
  textSize(): Promise<number>
  /**
   * Sets the text size, and gives the scale that the device then has.
   * `restarted` says that the driver stopped the app for it, so the next
   * open starts it: an Android app can show an empty screen after a change
   * of the font scale.
   */
  setTextSize(scale: number): Promise<{ scale: number; restarted: boolean }>
  /**
   * Waits until the element is on the screen, for up to the wait timeout.
   * The result has no element when none came.
   */
  waitForElement(selector: Selector): Promise<ElementResult>
  /** Waits until the screen keeps still; `timeout` when it doesn't. */
  waitStill(): Promise<void>
  /**
   * Takes the screen before a link opens. Its `changed()` waits until the
   * screen differs from it, for up to the wait timeout. Undefined while
   * loupe can't take the screen.
   */
  screenBefore(): Promise<ScreenBefore | undefined>
  /**
   * The route that the app's probe shows now. Undefined when the screen
   * shows no probe with a route. Throws `not_idle` or `app_not_in_front`
   * while loupe can't read the screen. `expected` is the route of the link
   * that the sweep waits for: while the probe shows another route, the
   * driver can clear what holds the link back.
   */
  probeRoute(expected?: string): Promise<string | undefined>
  /**
   * Runs the rules, and takes the screenshot of the checked screen. `route`
   * is the route that the probe shows in the checked tree.
   */
  check(): Promise<{ check: ScreenCheck; png: Buffer; route?: string }>
  /** A screenshot alone, for a screen that loupe couldn't check. */
  capture(): Promise<Buffer>
  /**
   * Scrolls the largest vertical scroll view down once. Gives undefined
   * when the screen has none, or when the view doesn't move.
   */
  scroll(): Promise<Scrolled | undefined>
  /**
   * Sets the layout direction of the app. Gives `restarted` when the app
   * stopped for it, so the next open starts it, and the warnings of the
   * change.
   */
  setDirection(
    direction: SweepDirection,
  ): Promise<{ restarted: boolean; warnings?: string[] }>
  /** Puts back what the sweep changed. Gives a warning for what stays. */
  restore(
    look: DeviceLook,
    changed: { orientation: boolean; theme: boolean; direction: boolean },
  ): Promise<string[]>
}

export interface SweepInput {
  urls: readonly string[]
  /** Left out: only the orientation that the device has. */
  orientations?: readonly Orientation[]
  /** Left out: only the theme that the device has. */
  themes?: readonly SweepTheme[]
  /**
   * The text sizes to check, as scales: 1 is the default of the system.
   * Left out: only the size that the device has, and loupe sets nothing.
   */
  textSizes?: readonly number[]
  /** The folder for the report, the screenshots and the contact sheets. */
  out: string
  /** Also check each screen after one scroll down. */
  scroll?: boolean
  /**
   * Stops the app before each N-th link that the sweep opens, so the link
   * starts it again: stacked screens slow the app down.
   */
  reloadEvery?: number
  /** Left out: only the direction that the app has, and loupe sets nothing. */
  directions?: readonly SweepDirection[]
  /**
   * The route that a link opens, or undefined when loupe can't tell. When
   * the app's probe gives its route, loupe waits for that route after each
   * link, and gives an error for a screen that shows another one.
   */
  routeOf?: (url: string) => string | undefined
  /**
   * The element that the screen of a link must show before its check, by the
   * number of the link: its place in `urls`, from 1.
   */
  waitFor?: ReadonlyMap<number, Selector>
  /** Milliseconds for each screen to show the route of its link. */
  routeTimeout?: number
  /**
   * Milliseconds for the first screen after a restart to show the route of
   * its link: the app starts again. Default: `RESTART_TIMEOUT`.
   */
  restartTimeout?: number
  /**
   * The sweep can stop the app. Then a link whose route doesn't come, while
   * the probe still shows the route from before the link, gets a restart of
   * the app on that link.
   */
  restartLostLinks?: boolean
}

export const sweepScreenSchema = z.object({
  number: z
    .number()
    .describe(
      'The place of the link in the list, from 1: the number of its cell on each contact sheet, and of its screenshot file.',
    ),
  url: z.string().describe('The link of the screen.'),
  route: z
    .string()
    .optional()
    .describe(
      "The route that the app's probe showed on this screen: in the checked tree, or at the last read when loupe couldn't check the screen. Left out when the screen showed no probe with a route.",
    ),
  variant: z
    .string()
    .describe(
      'The orientation and the theme, the direction in a sweep with directions, and the text size in a sweep with text sizes: portrait-dark, portrait-dark-rtl, portrait-dark-text-2.',
    ),
  textScale: z
    .number()
    .optional()
    .describe(
      'The text size that the device had for this screen, as a scale: 1 is the default of the system. Left out in a sweep with no text sizes.',
    ),
  scrolled: z
    .boolean()
    .describe(
      'True for the check after one scroll down. It comes right after the check of its link at the top.',
    ),
  reloaded: z
    .boolean()
    .describe(
      "True when loupe stopped the app, so the link started it again: each N-th link with reloadEvery, a link to the root while the app showed another route (such a link moves no app), and, with app, a link that didn't move the app: its route didn't come while the probe still showed the route from before the link.",
    ),
  passed: z
    .boolean()
    .describe('True when loupe checked the screen and every rule passed.'),
  check: screenCheckSchema
    .optional()
    .describe('The result of each rule, as `check` gives it.'),
  error: z
    .object({
      code: z
        .enum(ERROR_CODES)
        .describe('The error code, as a command gives it.'),
      message: z.string().describe('What went wrong, and what to do.'),
    })
    .optional()
    .describe(
      'Why loupe could not check this screen. The sweep went on with the next one.',
    ),
  screenshot: z
    .string()
    .optional()
    .describe('The file. Left out when loupe could take no screenshot.'),
  warnings: z
    .array(z.string())
    .describe(
      "What can make the check of this screen wrong, for example a screen that didn't change after its link. Empty when there is none.",
    ),
  ms: z
    .number()
    .describe(
      'Milliseconds for this screen, from the open, or from the scroll for a scrolled screen.',
    ),
})

export type SweepScreen = z.infer<typeof sweepScreenSchema>

export const sweepVariantSchema = z.object({
  name: z
    .string()
    .describe(
      'The orientation and the theme, the direction in a sweep with directions, and the text size in a sweep with text sizes: portrait-dark, portrait-dark-rtl, portrait-dark-text-2.',
    ),
  orientation: z.enum(ORIENTATIONS).describe('The orientation of the screens.'),
  theme: z.string().describe('light or dark, or the setting of the device.'),
  direction: z
    .enum(SWEEP_DIRECTIONS)
    .optional()
    .describe('ltr or rtl. Left out in a sweep with no directions.'),
  textScale: z
    .number()
    .optional()
    .describe(
      'The text size that the device had, as a scale: 1 is the default of the system. Left out in a sweep with no text sizes.',
    ),
  sheet: z
    .string()
    .describe(
      'The contact sheet: a thumbnail of each screen with its number, in a red frame when the screen failed.',
    ),
  scrolledSheet: z
    .string()
    .optional()
    .describe(
      'The contact sheet of the scrolled screens, each with the number of its link. Left out when no screen scrolled.',
    ),
  screens: z
    .number()
    .describe('The screens checked: one for each link, and each scrolled one.'),
  failed: z.number().describe('How many screens of this variant failed.'),
})

export type SweepVariant = z.infer<typeof sweepVariantSchema>

export const sweepReportSchema = z.object({
  out: z.string().describe('The folder with each file of the sweep.'),
  passed: z.boolean().describe('True when every screen passed.'),
  variants: z.array(sweepVariantSchema),
  screens: z.array(sweepScreenSchema),
  warnings: z.array(z.string()),
})

export type SweepReport = z.infer<typeof sweepReportSchema>

/** `03`, or `003` from 100 links: the files sort in the order of the list. */
function fileNumber(number: number, count: number): string {
  return String(number).padStart(Math.max(2, String(count).length), '0')
}

/** The thumbnail of a screenshot, or none when loupe can't decode it. */
function thumbnailOf(png: Buffer | undefined): Image | undefined {
  if (!png) return undefined
  try {
    const image = decodePng(png)
    return scaleDown(image, Math.min(1, THUMBNAIL_WIDTH / image.width))
  } catch {
    return undefined
  }
}

/** A dark cell, for a screen with no screenshot. */
function blank({ width, height }: { width: number; height: number }): Image {
  const data = new Uint8Array(width * height * 4)
  for (let at = 3; at < data.length; at += 4) data[at] = 255
  return { width, height, data }
}

type Cell = SheetCell | { number: number; failed: true }

const isLandscape = ({ width, height }: { width: number; height: number }) =>
  width > height

/**
 * One contact sheet: each cell with no screenshot is dark. The cells have
 * the shape of the variant's orientation: a screenshot in the other one (an
 * app that keeps its own orientation) scales down to fit.
 */
async function writeSheet(
  file: string,
  cells: readonly Cell[],
  orientation: Orientation,
) {
  const landscape = orientation.startsWith('landscape')
  const images = cells.flatMap((cell) => ('image' in cell ? [cell.image] : []))
  const own = images.filter((image) => isLandscape(image) === landscape)
  const size = own[0] ?? images[0] ?? NO_SHOT
  const sheet = contactSheet(
    cells.map((cell) =>
      'image' in cell ? cell : { ...cell, image: blank(size) },
    ),
    {
      thumbnailWidth: THUMBNAIL_WIDTH,
      ...(own.length > 0
        ? { thumbnailHeight: Math.max(...own.map(({ height }) => height)) }
        : {}),
    },
  )
  return writeOutputFile(file, encodePng(sheet))
}

/** Keeps a loupe error in the screen, and takes a screenshot if it can. */
async function failedScreen(
  driver: SweepDriver,
  screen: SweepScreen,
  error: unknown,
): Promise<Buffer | undefined> {
  if (!(error instanceof LoupeError) || error.code === 'cancelled') throw error
  screen.error = { code: error.code, message: error.message }
  return driver.capture().catch(() => undefined)
}

const sameRoute = (a: string, b: string) => normalRoute(a) === normalRoute(b)

interface RouteWait {
  signal?: AbortSignal
  /** True once a screen of the sweep has shown a probe with a route. */
  seen: boolean
  /** True when the sweep stops the app each N-th link (`reloadEvery`). */
  reloads: boolean
  /**
   * The route of the last read of `waitForRoute`. Undefined when that read
   * failed or showed no probe route: then the route that the screen keeps
   * can be stale.
   */
  lastRead?: string
}

/**
 * The advice for a link that came late in a sweep with no restarts: each
 * screen stays on the app's stack, and the app gets slower link by link.
 */
const RELOAD_ADVICE =
  " In a long sweep, reloadEvery starts the app again each N links, so the screens of the links before it don't slow it down."

function offRoute(
  route: string,
  shown: string | undefined,
  ms: number,
  lastError: LoupeError | undefined,
  restarted: boolean,
  reloads: boolean,
): string {
  const last =
    shown === undefined
      ? 'no read showed the probe with a route'
      : `the probe showed ${shown}`
  const why = lastError ? ` The last read said: ${lastError.message}` : ''
  return restarted
    ? `The app started again, but it didn't show the route of the link, ${route}, in ${ms} ms: ${last}.${why} A busy device can take longer to start the app.`
    : `The link opened, but the app didn't show its route ${route} in ${ms} ms: ${last}.${why} A busy device can need a longer waitTimeout.${reloads ? '' : RELOAD_ADVICE} When the app sends the link to another route, sweep the link of that route.`
}

/**
 * Reads the screen until the app's probe shows `route`, for up to
 * `timeout` ms, and keeps the last route that the probe showed in the
 * screen. Until a screen of the sweep has shown a probe with a route, a
 * read with none ends the wait: the app can have no probe. After that, a
 * screen with none is "not yet", as a loading screen is. Gives `timeout`
 * when the route doesn't come.
 */
async function waitForRoute(
  driver: SweepDriver,
  screen: SweepScreen,
  route: string,
  wait: RouteWait,
  { timeout, restarted }: { timeout: number; restarted: boolean },
): Promise<void> {
  const start = Date.now()
  let lastError: LoupeError | undefined
  wait.lastRead = undefined
  for (;;) {
    throwIfCancelled(wait.signal)
    try {
      const shown = await driver.probeRoute(route)
      lastError = undefined
      wait.lastRead = shown
      if (shown !== undefined) {
        wait.seen = true
        screen.route = shown
        if (sameRoute(shown, route)) return
      } else if (!wait.seen) {
        return
      }
    } catch (error) {
      if (!isNotYet(error)) throw error
      lastError = error
      wait.lastRead = undefined
    }
    const ms = Date.now() - start
    if (ms >= timeout) {
      throw new LoupeError(
        'timeout',
        offRoute(route, screen.route, ms, lastError, restarted, wait.reloads),
      )
    }
    await sleep(DEFAULT_WAIT_INTERVAL)
  }
}

/**
 * The route that the app's probe shows now. Undefined when the screen
 * shows no probe with a route, or loupe can't read the screen now.
 */
async function routeShownNow(
  driver: SweepDriver,
  wait: RouteWait,
): Promise<string | undefined> {
  let shown: string | undefined
  try {
    shown = await driver.probeRoute()
  } catch (error) {
    if (error instanceof LoupeError) return undefined
    throw error
  }
  if (shown !== undefined) wait.seen = true
  return shown
}

/**
 * True for a link to the root while the app's probe shows another route.
 * Such a link doesn't move an Expo Router app (the root link with and
 * with no `/--/`), so the sweep starts the app again on it, as a restart
 * of `reloadEvery` does. A screen that loupe can't read now gives false.
 */
async function showsAnotherRouteThanRoot(
  driver: SweepDriver,
  route: string,
  wait: RouteWait,
): Promise<boolean> {
  if (!sameRoute(route, '/')) return false
  const shown = await routeShownNow(driver, wait)
  return shown !== undefined && !sameRoute(shown, '/')
}

/**
 * True when the route of a link didn't come and the last read of the wait
 * showed the route from before the link: the link didn't move the app. A
 * wait whose last read failed gives no `shown`: a screen that never keeps
 * still can fail each read after the app moved. The system
 * gives the link to the app, but the app can drop it (on an iOS simulator
 * on a busy Mac, Expo Go got each of 3 sends of a link and stayed). The
 * link after it moves the app, and so does a new start of the app on it.
 */
function isLostLink(
  error: unknown,
  shown: string,
  before: string | undefined,
): boolean {
  return (
    error instanceof LoupeError &&
    error.code === 'timeout' &&
    before !== undefined &&
    sameRoute(shown, before)
  )
}

function lostLinkWarning(shown: string, ms: number): string {
  return `The link didn't move the app in ${ms} ms: its probe still showed ${shown}, the route from before the link. So loupe stopped the app and opened the link again, as a restart of reloadEvery does.`
}

/** A warning when the screen didn't change after the link. */
async function unchangedWarning(before: ScreenBefore): Promise<string[]> {
  const { changed, ms } = await before.changed()
  return changed
    ? []
    : [
        `The screen didn't change in ${ms} ms after loupe opened the link, so this check can be of the screen of the link before: the link didn't move the app, or the app shows the same screen for it.`,
      ]
}

/**
 * Waits until the screen shows the element that its link must show. A
 * screen that waits for its data can keep still, so the still wait alone
 * takes it as ready. Gives `timeout` when the element doesn't come.
 */
async function waitForLinkElement(
  driver: SweepDriver,
  screen: SweepScreen,
  selector: Selector,
): Promise<void> {
  const found = await driver.waitForElement(selector)
  if (!found.element) {
    throw new LoupeError(
      'timeout',
      `The link opened, but ${noElement(describeSelector(selector), found)}${closeOnes(found.tree ?? [], selector)} So loupe didn't check the screen. A slow screen can need a longer waitTimeout.`,
    )
  }
  screen.warnings.push(...(found.warnings ?? []))
}

/** The warning of a screen that loupe checked while it moved. */
const MOVING_WARNING =
  "The screen didn't keep still, but the app's probe showed the route of the link, so loupe checked it: an animation that never stops, such as a loading indicator, can move an element between the reads of the check."

/**
 * Runs `before`, waits until the screen keeps still, and checks it. Gives
 * the screenshot. A screen that doesn't keep still, but whose probe showed
 * `route`, is checked all the same, with a warning: an animation that never
 * stops would keep it out of each sweep. When the probe in the checked tree
 * shows a route other than `route`, the screen gets `timeout` and no
 * check: the check is of another screen.
 */
async function checkScreen(
  driver: SweepDriver,
  screen: SweepScreen,
  route: string | undefined,
  before: () => Promise<void> = async () => {},
): Promise<Buffer | undefined> {
  try {
    await before()
    try {
      await driver.waitStill()
    } catch (error) {
      const proven =
        route !== undefined &&
        screen.route !== undefined &&
        sameRoute(screen.route, route)
      if (!(
        proven &&
        error instanceof LoupeError &&
        error.code === 'timeout'
      )) {
        throw error
      }
      screen.warnings.push(MOVING_WARNING)
    }
    const checked = await driver.check()
    if (checked.route === undefined) delete screen.route
    else screen.route = checked.route
    if (
      route !== undefined &&
      checked.route !== undefined &&
      !sameRoute(checked.route, route)
    ) {
      screen.error = {
        code: 'timeout',
        message: `The app's probe showed ${checked.route} when loupe checked the screen, not ${route}, the route of the link, so loupe gives no check of this screen.`,
      }
      return checked.png
    }
    screen.check = checked.check
    screen.passed = checked.check.passed
    return checked.png
  } catch (error) {
    return failedScreen(driver, screen, error)
  }
}

/**
 * Scrolls once, checks the screen, and scrolls back to the top: the next
 * variant opens the same link, and the app can show the same screen. Gives
 * undefined when the screen didn't scroll.
 */
async function checkScrolled(
  driver: SweepDriver,
  screen: SweepScreen,
  route: string | undefined,
): Promise<{ png?: Buffer } | undefined> {
  let scrolled: Scrolled | undefined
  try {
    scrolled = await driver.scroll()
  } catch (error) {
    return { png: await failedScreen(driver, screen, error) }
  }
  if (!scrolled) return undefined

  const png = await checkScreen(driver, screen, route)
  try {
    screen.warnings.push(...(await scrolled.back()))
  } catch (error) {
    if (!(error instanceof LoupeError)) throw error
    screen.warnings.push(
      `loupe couldn't scroll back to the top, so the next check of this link can start lower down: ${error.message}`,
    )
  }
  return { png }
}

function outcomeOf(screen: SweepScreen): string {
  if (screen.error) return `error ${screen.error.code}`
  return screen.passed ? 'passed' : 'failed'
}

/** `link 3`, or `links 1, 4 and 7`. */
function linksOf(numbers: ReadonlySet<number>): string {
  const list = [...numbers].sort((a, b) => a - b)
  return list.length === 1
    ? `link ${list[0]}`
    : `links ${list.slice(0, -1).join(', ')} and ${list.at(-1)}`
}

/** The warnings for the screens whose route loupe couldn't confirm. */
function routeWarnings(
  noProbe: ReadonlySet<number>,
  unknown: ReadonlySet<number>,
): string[] {
  return [
    ...(noProbe.size > 0
      ? [
          `The screens of ${linksOf(noProbe)} showed no probe with a route. loupe waited only until the screen changed after each link, so it couldn't confirm that each one was the screen of its link, not of the link before. Render <LoupeProbe route={pathname} /> of @rootnative/loupe-probe in the app, with the route that its router gives: then loupe waits for the route of each link.`,
        ]
      : []),
    ...(unknown.size > 0
      ? [
          `loupe can't tell the route that ${linksOf(unknown)} open${unknown.size === 1 ? 's' : ''}. It waited only until the screen changed after each link, so it couldn't confirm that each one was the screen of its link, not of the link before. loupe knows the route of an Expo Go link: exp://…/--/<route>.`,
        ]
      : []),
  ]
}

/**
 * Opens each link in each variant (direction × orientation × theme), waits
 * until the app's probe shows the route of the link (`routeOf`), or with no
 * probe route until the screen changes, then until the screen shows the
 * element of the link (`waitFor`) and keeps still, runs the rules and keeps
 * the screenshot. With
 * `scroll`, it also checks each screen after one scroll down, then
 * scrolls back. With `reloadEvery`, it stops the app before each N-th
 * link that it opens, over all the variants. With `directions`, it sets
 * each direction once, before its variants, and puts it back at the end.
 * A screen that loupe can't open or check gets its error in
 * the report, and the sweep goes on. At the end it writes the contact
 * sheets of each variant and `report.json`, and puts the orientation and
 * the theme back.
 *
 * It gives `progress` after each link of each variant. When `signal`
 * aborts, it stops before the next link, puts the look back, and throws
 * `cancelled`: the screenshots so far stay, with no report.
 */
export async function sweep(
  driver: SweepDriver,
  {
    urls,
    orientations,
    themes,
    textSizes,
    out,
    scroll,
    reloadEvery,
    directions,
    routeOf,
    waitFor,
    routeTimeout = DEFAULT_WAIT_TIMEOUT,
    restartTimeout = RESTART_TIMEOUT,
    restartLostLinks = false,
  }: SweepInput,
  { signal, progress }: Pick<CommandContext, 'signal' | 'progress'> = {},
): Promise<SweepReport> {
  const folder = path.resolve(out)
  const start = await driver.look()
  const screens: SweepScreen[] = []
  const variants: SweepVariant[] = []
  const warnings: string[] = []
  const orientationList = orientations ?? [start.orientation]
  const themeList = themes ?? [start.theme]
  const directionList: (SweepDirection | undefined)[] = directions
    ? [...directions]
    : [undefined]
  const textList: (number | undefined)[] = textSizes
    ? [...textSizes]
    : [undefined]
  /** The text size at the start, in a sweep that sets it. */
  let textBefore: number | undefined
  const total =
    urls.length *
    orientationList.length *
    themeList.length *
    directionList.length *
    textList.length
  let done = 0
  let opens = 0
  let coldNext = false
  let lastUrl: string | undefined
  /** The route that the probe showed before the next link opens. */
  let routeBefore: string | undefined
  const routeWait: RouteWait = {
    signal,
    seen: false,
    reloads: reloadEvery !== undefined,
  }
  const noProbeLinks = new Set<number>()
  const unknownRouteLinks = new Set<number>()

  try {
    if (textSizes) textBefore = await driver.textSize()
    for (const direction of directionList) {
      if (direction) {
        const set = await driver.setDirection(direction)
        if (set.restarted) coldNext = true
        warnings.push(
          ...(set.warnings ?? []).map(
            (warning) => `${direction.toUpperCase()}: ${warning}`,
          ),
        )
      }
      for (const textSize of textList) {
        // The device can take another size than the one asked: iOS has 12.
        const sizeSet =
          textSize === undefined
            ? undefined
            : await driver.setTextSize(textSize)
        if (sizeSet?.restarted) coldNext = true
        const textScale = sizeSet?.scale
        const sized = textScale === undefined ? {} : { textScale }
        for (const orientation of orientationList) {
          for (const theme of themeList) {
            const name = `${orientation}-${theme}${direction ? `-${direction}` : ''}${textSize === undefined ? '' : `-text-${textSize}`}`
            const topCells: Cell[] = []
            const scrolledCells: Cell[] = []
            let count = 0
            let failed = 0
            // The app doesn't show the theme of this variant: no screen of it
            // can be checked.
            let themeError: LoupeError | undefined

            const keep = async (
              screen: SweepScreen,
              png: Buffer | undefined,
              began: number,
            ) => {
              if (png) {
                const file = `${fileNumber(screen.number, urls.length)}${screen.scrolled ? '-scrolled' : ''}.png`
                screen.screenshot = await writeOutputFile(
                  path.join(folder, name, file),
                  png,
                )
              }
              screen.ms = Date.now() - began
              screens.push(screen)
              count += 1
              if (!screen.passed) failed += 1

              const image = thumbnailOf(png)
              const { number } = screen
              const cells = screen.scrolled ? scrolledCells : topCells
              cells.push(
                image
                  ? { number, image, failed: !screen.passed }
                  : { number, failed: true },
              )
            }

            for (const [index, url] of urls.entries()) {
              if (signal?.aborted) {
                throw new LoupeError(
                  'cancelled',
                  `The call was cancelled, so loupe stopped the sweep after ${done} of ${total} screens. The screenshots so far are in ${folder}; it wrote no report.`,
                )
              }
              if (themeError) {
                const skipped: SweepScreen = {
                  number: index + 1,
                  url,
                  variant: name,
                  ...sized,
                  scrolled: false,
                  reloaded: false,
                  passed: false,
                  error: {
                    code: themeError.code,
                    message: `loupe checked no screen of ${name}: ${themeError.message}`,
                  },
                  warnings: [],
                  ms: 0,
                }
                await keep(skipped, undefined, Date.now())
                done += 1
                progress?.({
                  progress: done,
                  total,
                  message: `${name}, link ${index + 1} of ${urls.length}: ${outcomeOf(skipped)}`,
                })
                continue
              }
              const route = routeOf?.(url)
              const reload =
                (reloadEvery !== undefined &&
                  opens > 0 &&
                  opens % reloadEvery === 0) ||
                // A browser opens each link, the root too: no restart.
                (route !== undefined &&
                  !isWebLink(url) &&
                  (await showsAnotherRouteThanRoot(driver, route, routeWait)))
              const first = opens === 0
              opens += 1
              const cold = reload || coldNext
              coldNext = false
              const restartIfLost =
                restartLostLinks &&
                !cold &&
                route !== undefined &&
                !isWebLink(url)
              if (first && restartIfLost) {
                routeBefore = await routeShownNow(driver, routeWait)
              }
              const screenOf = (scrolled: boolean): SweepScreen => ({
                number: index + 1,
                url,
                variant: name,
                ...sized,
                scrolled,
                reloaded: reload && !scrolled,
                passed: false,
                warnings: [],
                ms: 0,
              })

              // With no probe route to wait for, loupe waits until the screen
              // changes. A cold open shows no screen of the link before, and
              // the same link again can show the same screen.
              const watch =
                !cold &&
                url !== lastUrl &&
                !(route !== undefined && routeWait.seen)
              lastUrl = url
              const opened = Date.now()
              const top = screenOf(false)
              const png = await checkScreen(driver, top, route, async () => {
                if (reload) await driver.reload()
                const before = watch ? await driver.screenBefore() : undefined
                // A link that fails still turns the screen: its screenshot and
                // the links after it then have the variant's orientation.
                let failure: unknown
                try {
                  await driver.open(url, {
                    cold,
                    direction,
                    probe: routeWait.seen,
                  })
                  if (route !== undefined) {
                    try {
                      await waitForRoute(driver, top, route, routeWait, {
                        timeout: cold ? restartTimeout : routeTimeout,
                        restarted: cold,
                      })
                    } catch (error) {
                      const shown = routeWait.lastRead
                      if (
                        !restartIfLost ||
                        shown === undefined ||
                        !isLostLink(error, shown, routeBefore)
                      ) {
                        throw error
                      }
                      top.warnings.push(lostLinkWarning(shown, routeTimeout))
                      await driver.reload()
                      top.reloaded = true
                      await driver.open(url, {
                        cold: true,
                        direction,
                        probe: routeWait.seen,
                      })
                      await waitForRoute(driver, top, route, routeWait, {
                        timeout: restartTimeout,
                        restarted: true,
                      })
                    }
                  }
                  const confirmed =
                    route !== undefined &&
                    top.route !== undefined &&
                    sameRoute(top.route, route)
                  if (before && !confirmed) {
                    top.warnings.push(...(await unchangedWarning(before)))
                  }
                } catch (error) {
                  if (
                    error instanceof LoupeError &&
                    error.code === 'cancelled'
                  ) {
                    throw error
                  }
                  failure = error
                }
                if (orientations) {
                  try {
                    await driver.rotate(orientation)
                  } catch (error) {
                    if (failure === undefined) throw error
                  }
                }
                if (failure !== undefined) throw failure
                if (themes) {
                  try {
                    top.warnings.push(
                      ...(await driver.setTheme(theme as SweepTheme)),
                    )
                  } catch (error) {
                    // The app keeps the other theme: setTheme gives timeout
                    // only for that.
                    if (
                      error instanceof LoupeError &&
                      error.code === 'timeout'
                    ) {
                      themeError = error
                    }
                    throw error
                  }
                }
                const awaited = waitFor?.get(index + 1)
                if (awaited) await waitForLinkElement(driver, top, awaited)
              })
              await keep(top, png, opened)
              routeBefore = top.route
              if (top.route !== undefined) routeWait.seen = true
              if (routeOf && !top.error) {
                if (route === undefined) unknownRouteLinks.add(index + 1)
                else if (top.route === undefined) noProbeLinks.add(index + 1)
              }

              let below: SweepScreen | undefined
              if (scroll && !top.error) {
                const began = Date.now()
                const screen = screenOf(true)
                // The same screen as the top one: its route stays proven.
                if (top.route !== undefined) screen.route = top.route
                const shown = await checkScrolled(driver, screen, route)
                if (shown) {
                  await keep(screen, shown.png, began)
                  below = screen
                }
              }

              done += 1
              progress?.({
                progress: done,
                total,
                message: `${name}, link ${index + 1} of ${urls.length}${reload ? ', after a restart' : ''}: ${outcomeOf(top)}${below ? `; scrolled: ${outcomeOf(below)}` : ''}`,
              })
            }

            variants.push({
              name,
              orientation,
              theme,
              ...(direction ? { direction } : {}),
              ...sized,
              sheet: await writeSheet(
                path.join(folder, `${name}.png`),
                topCells,
                orientation,
              ),
              ...(scrolledCells.length > 0
                ? {
                    scrolledSheet: await writeSheet(
                      path.join(folder, `${name}-scrolled.png`),
                      scrolledCells,
                      orientation,
                    ),
                  }
                : {}),
              screens: count,
              failed,
            })
          }
        }
      }
    }
  } finally {
    if (textBefore !== undefined) {
      try {
        await driver.setTextSize(textBefore)
      } catch (error) {
        warnings.push(
          `loupe couldn't put the text size back to the scale ${textBefore}: ${error instanceof Error ? error.message : String(error)} Set it with text-size.`,
        )
      }
    }
    warnings.push(
      ...(await driver.restore(start, {
        orientation: orientations !== undefined,
        theme: themes !== undefined,
        direction: directions !== undefined,
      })),
    )
  }
  warnings.push(...routeWarnings(noProbeLinks, unknownRouteLinks))

  const report: SweepReport = {
    out: folder,
    passed: screens.every((screen) => screen.passed),
    variants,
    screens,
    warnings,
  }
  await writeOutputFile(
    path.join(folder, 'report.json'),
    Buffer.from(`${JSON.stringify(report, null, 2)}\n`),
  )
  return report
}
