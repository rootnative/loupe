import { setTimeout as sleep } from 'node:timers/promises'
import { z } from 'zod'
import { LoupeError, throwIfCancelled } from './errors'
import { normalRoute, type ProbeReport } from './probe'
import { isNotYet, type StillResult } from './wait'

/** The output of `reload`. */
export const reloadedSchema = z.object({
  app: z
    .string()
    .describe(
      'The package or the bundle id of the app that loupe started again.',
    ),
  link: z
    .string()
    .optional()
    .describe(
      'The link that started the app. With none, loupe started it from its launcher icon.',
    ),
  launchState: z
    .string()
    .optional()
    .describe('cold, warm or hot, as Android measured the start.'),
  ms: z.number().describe('From the start until the app showed, in ms.'),
  route: z
    .string()
    .optional()
    .describe("The route that the app's probe shows."),
  direction: z
    .enum(['ltr', 'rtl'])
    .optional()
    .describe("The layout direction that the app's probe shows."),
  probe: z
    .boolean()
    .describe(
      'True when the app has the probe. With no probe, loupe waited until the screen kept still.',
    ),
  expoGo: z
    .string()
    .optional()
    .describe('In Expo Go, the version of Expo Go on the device.'),
  warnings: z
    .array(z.string())
    .describe(
      "What can make the result wrong, for example an app with no link scheme, which loupe started from its launcher, or a start that wasn't cold. Empty when there is none.",
    ),
})

export type Reloaded = z.infer<typeof reloadedSchema>

/** The text of `reload`. */
export function describeReloaded({
  app,
  link,
  ms,
  route,
  direction,
  probe,
  warnings,
}: Reloaded): string {
  return [
    [
      `Started ${app} again`,
      link ? ` with ${link}` : ' from its launcher',
      ': it shows',
      ...(route ? [` ${route}`] : []),
      ...(direction ? [` in ${direction.toUpperCase()}`] : []),
      ` after ${ms} ms`,
      ...(probe
        ? []
        : [' (no probe: loupe waited until the screen kept still)']),
      '.',
    ].join(''),
    ...warnings.map((warning) => `Warning: ${warning}`),
  ].join('\n')
}

/** How the wait reads the app on one platform. */
export interface ShownReader {
  /**
   * The report of the app's probe, or undefined with no probe. While the
   * app isn't there yet, it throws `app_not_in_front` or `not_idle`.
   */
  probe(): Promise<ProbeReport | undefined>
  /** Takes screenshots until the screen keeps still, for up to `timeout` ms. */
  still(timeout: number): Promise<StillResult>
}

export interface ShownOptions {
  /** Wait until the probe shows this route. */
  route?: string
  /** The app showed the probe before the stop, so wait for the probe. */
  expectProbe: boolean
  timeout: number
  interval: number
  signal?: AbortSignal
}

export interface ShownApp {
  report?: ProbeReport
  ms: number
}

const sameRoute = (a: string, b: string) => normalRoute(a) === normalRoute(b)

/**
 * Reads the app after its start until it shows: until the probe shows
 * `route` (any route with none). With no probe on the screen, and no probe
 * before the stop, until the screen keeps still and a read after that
 * still shows no probe.
 */
export async function waitForShownApp(
  reader: ShownReader,
  { route, expectProbe, timeout, interval, signal }: ShownOptions,
): Promise<ShownApp> {
  const start = Date.now()
  const elapsed = () => Date.now() - start
  const matches = (report: ProbeReport) =>
    route === undefined ||
    (report.route !== undefined && sameRoute(report.route, route))
  let shownRoute: string | undefined
  let lastError: LoupeError | undefined
  for (;;) {
    throwIfCancelled(signal)
    try {
      let report = await reader.probe()
      lastError = undefined
      if (!report && !expectProbe) {
        const still = await reader.still(Math.max(0, timeout - elapsed()))
        if (still.still) {
          // A probe that shows only after the bundle has loaded.
          report = await reader.probe()
          if (!report) return { ms: elapsed() }
        }
      }
      if (report) {
        shownRoute = report.route
        if (matches(report)) return { report, ms: elapsed() }
      }
    } catch (error) {
      if (!isNotYet(error)) throw error
      lastError = error
    }
    if (elapsed() >= timeout) {
      throw new LoupeError(
        'timeout',
        notShown(route, shownRoute, elapsed(), lastError),
      )
    }
    await sleep(interval)
  }
}

function notShown(
  route: string | undefined,
  shownRoute: string | undefined,
  ms: number,
  lastError: LoupeError | undefined,
): string {
  if (route !== undefined && shownRoute !== undefined) {
    return `The app started, but its probe showed ${shownRoute}, not ${route}, for ${ms} ms. When the app's links don't name its routes by their path, give link.`
  }
  return `The app started, but it didn't show in ${ms} ms${lastError ? `: ${lastError.message}` : '.'}`
}
