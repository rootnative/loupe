import { LoupeError } from '../../core/errors'
import { appLink, pickScheme, routeOfLink } from '../../core/link'
import { type ProbeReport } from '../../core/probe'
import { type Reloaded, waitForShownApp } from '../../core/reload'
import { DEFAULT_WAIT_INTERVAL, settleScreen } from '../../core/wait'
import { forceStopAndroid } from './app-switch'
import { type AndroidTarget } from './devices'
import { reverseAndroid } from './expo'
import { checkAmStart, openUrlAndroid } from './open-url'
import {
  parseActivitySchemes,
  parseAmStart,
  parseResolvedActivity,
} from './parse'
import { readAndroidUi } from './ui'
import { waitStillAndroid } from './wait'
import { startingUser } from './user'

export interface ReloadInput {
  app: string
  route?: string
  link?: string
  port: number
  timeout: number
  /** Runs after the stop, before the start: for a change that needs the app stopped. */
  beforeStart?: () => Promise<void>
}

/** The schemes of the app's activity links, from `dumpsys package`. */
export async function readSchemesAndroid(
  target: AndroidTarget,
  app: string,
): Promise<string[]> {
  return parseActivitySchemes(
    await target.adb.text(['shell', 'dumpsys', 'package', app]),
  )
}

export interface Launched {
  activity?: string
  launchState?: string
}

/** Starts the app from its launcher activity with `am start -W -n`. */
export async function launchAndroid(
  target: AndroidTarget,
  app: string,
): Promise<Launched> {
  const resolved = await target.adb.result([
    'shell',
    'cmd',
    'package',
    'resolve-activity',
    '--brief',
    app,
  ])
  const component = parseResolvedActivity(resolved.stdout.toString('utf8'))
  if (!component) {
    throw (
      (await startingUser(target)) ??
      new LoupeError(
        'no_handler',
        `${app} has no launcher activity on ${target.serial}. Check that the app is installed.`,
      )
    )
  }
  const result = await target.adb.result([
    'shell',
    'am',
    'start',
    '-W',
    '-n',
    component,
  ])
  const text = `${result.stdout.toString('utf8')}\n${result.stderr.toString('utf8')}`
  const start = parseAmStart(text)
  // A start that ran past Android's wait gives no warning here: the caller
  // waits until the app shows.
  const late = checkAmStart(target, start, text, result.code)
  return {
    activity: start.activity,
    launchState: late ? undefined : start.launchState?.toLowerCase(),
  }
}

/** The probe's report while the app is in front, else undefined. */
async function probeBefore(
  target: AndroidTarget,
  app: string,
): Promise<ProbeReport | undefined> {
  try {
    return (await readAndroidUi(target, app)).probe?.report
  } catch (error) {
    if (error instanceof LoupeError) return undefined
    throw error
  }
}

/**
 * Stops the app and starts it again, then waits until it shows. It opens
 * `link`, else a link of the app's own scheme to `route`, or to the route
 * that the probe showed before the stop. With no route, or no scheme, it
 * starts the app from its launcher. `adb reverse` gives Metro's port to the
 * device first: a debug build loads its JavaScript there.
 */
export async function reloadAndroid(
  target: AndroidTarget,
  { app, route, link, port, timeout, beforeStart }: ReloadInput,
): Promise<Reloaded> {
  const warnings: string[] = []
  const before = await probeBefore(target, app)
  const wanted =
    link === undefined ? (route ?? before?.route) : routeOfLink(link)
  let open = link
  if (open === undefined && wanted !== undefined) {
    const picked = pickScheme(await readSchemesAndroid(target, app), app)
    if (picked.warning) warnings.push(picked.warning)
    if (picked.scheme) {
      open = appLink(picked.scheme, wanted)
    } else {
      warnings.push(
        `${app} has no link scheme, so loupe started it from its launcher, not on ${wanted}. Give link to open a route.`,
      )
    }
  }

  await reverseAndroid(target, port)
  await forceStopAndroid(target, app)
  await beforeStart?.()
  const start = Date.now()
  const started = open
    ? await openUrlAndroid(target, open, app)
    : await launchAndroid(target, app)
  if (started.launchState !== undefined && started.launchState !== 'cold') {
    warnings.push(
      `Android gave the launch state ${started.launchState} after the force-stop, not cold, so the app can still have run. Check that the app shows your change.`,
    )
  }
  const shown = await waitForShownApp(
    {
      probe: async () => (await readAndroidUi(target, app)).probe?.report,
      still: (ms) =>
        waitStillAndroid(target, app, {
          timeout: ms,
          interval: DEFAULT_WAIT_INTERVAL,
        }),
    },
    {
      route: open === undefined ? undefined : wanted,
      expectProbe: before !== undefined,
      timeout,
      interval: DEFAULT_WAIT_INTERVAL,
      signal: target.signal,
    },
  )
  warnings.push(
    ...(await settleScreen((options) =>
      waitStillAndroid(target, app, options),
    )),
  )
  return {
    app,
    link: open,
    launchState: started.launchState,
    ms: Date.now() - start,
    route: shown.report?.route,
    direction: shown.report?.direction,
    probe: shown.report !== undefined,
    warnings,
  }
}
