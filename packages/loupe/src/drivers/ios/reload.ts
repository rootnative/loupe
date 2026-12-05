import { setTimeout as sleep } from 'node:timers/promises'
import { type CommandContext } from '../../core/context'
import { LoupeError, throwIfCancelled } from '../../core/errors'
import { appLink, pickScheme, routeOfLink } from '../../core/link'
import { type ProbeReport } from '../../core/probe'
import { type Reloaded, waitForShownApp } from '../../core/reload'
import { DEFAULT_WAIT_INTERVAL, settleScreen } from '../../core/wait'
import { type IosTarget } from '../select'
import { isInFrontIos } from './display'
import { openUrlIos } from './open-url'
import { parseUrlSchemes } from './parse'
import { type RunnerClient } from './runner-client'
import { createSimctl } from './simctl'
import { readIosUi } from './ui'
import { waitStillIos } from './wait'

const FRONT_POLL_MS = 500

export interface ReloadInputIos {
  app: string
  route?: string
  link?: string
  timeout: number
  /** Runs after the stop, before the start: for a change that needs the app stopped. */
  beforeStart?: () => Promise<void>
}

/** The folder of the installed app. One that isn't installed gives `no_handler`. */
async function appBundleIos(
  context: CommandContext,
  target: IosTarget,
  app: string,
): Promise<string> {
  try {
    return (
      await createSimctl(context).text(['get_app_container', target.udid, app])
    ).trim()
  } catch (error) {
    if (error instanceof LoupeError && error.code === 'tool_failed') {
      throw new LoupeError(
        'no_handler',
        `${app} isn't installed on ${target.name}.`,
        { cause: error },
      )
    }
    throw error
  }
}

/** The link schemes of the app in `bundle`, from its Info.plist. */
async function schemesOfBundle(
  context: CommandContext,
  bundle: string,
): Promise<string[]> {
  const result = await context.exec('plutil', [
    '-extract',
    'CFBundleURLTypes',
    'json',
    '-o',
    '-',
    `${bundle}/Info.plist`,
  ])
  // An app with no CFBundleURLTypes makes plutil exit 1.
  return result.code === 0
    ? parseUrlSchemes(result.stdout.toString('utf8'))
    : []
}

/** Stops the app. An app that doesn't run makes simctl fail: nothing to stop. */
async function terminateIos(
  context: CommandContext,
  target: IosTarget,
  app: string,
): Promise<void> {
  try {
    await createSimctl(context).text(['terminate', target.udid, app])
  } catch (error) {
    if (!(error instanceof LoupeError && error.code === 'tool_failed')) {
      throw error
    }
  }
}

/**
 * Starts the app from its icon, and waits until it runs in front. `timeout`
 * covers both: on a busy Mac, `simctl launch` alone can take more than the
 * 30 s that loupe gives a tool by default.
 */
async function launchIos(
  context: CommandContext,
  runner: RunnerClient,
  target: IosTarget,
  app: string,
  timeout: number,
): Promise<void> {
  const deadline = Date.now() + timeout
  try {
    await createSimctl(context).text(['launch', target.udid, app], {
      timeout,
    })
  } catch (error) {
    if (error instanceof LoupeError && error.code === 'timeout') {
      throw new LoupeError(
        'timeout',
        `simctl didn't start ${app} on ${target.name} in ${timeout / 1000} s. The Mac can be busy: try again, or give a longer timeout.`,
        { cause: error },
      )
    }
    throw error
  }
  for (;;) {
    throwIfCancelled(target.signal)
    if (await isInFrontIos(runner, app)) return
    if (Date.now() >= deadline) {
      throw new LoupeError(
        'timeout',
        `${app} didn't come to the front of ${target.name} in ${timeout / 1000} s after loupe started it.`,
      )
    }
    await sleep(FRONT_POLL_MS)
  }
}

/** The probe's report while the app is in front, else undefined. */
async function probeBefore(
  runner: RunnerClient,
  target: IosTarget,
  app: string,
): Promise<ProbeReport | undefined> {
  try {
    return (await readIosUi(runner, target, app)).probe?.report
  } catch (error) {
    if (error instanceof LoupeError) return undefined
    throw error
  }
}

/**
 * The flow of `reloadAndroid` on a simulator: `simctl terminate`, then
 * `link` or a link of the app's own scheme (from its Info.plist), else
 * `simctl launch`. The simulator reaches Metro on the Mac with no port
 * forward.
 */
export async function reloadIos(
  context: CommandContext,
  runner: RunnerClient,
  target: IosTarget,
  { app, route, link, timeout, beforeStart }: ReloadInputIos,
): Promise<Reloaded> {
  const warnings: string[] = []
  const bundle = await appBundleIos(context, target, app)
  const before = await probeBefore(runner, target, app)
  const wanted =
    link === undefined ? (route ?? before?.route) : routeOfLink(link)
  let open = link
  if (open === undefined && wanted !== undefined) {
    const picked = pickScheme(await schemesOfBundle(context, bundle), app)
    if (picked.warning) warnings.push(picked.warning)
    if (picked.scheme) {
      open = appLink(picked.scheme, wanted)
    } else {
      warnings.push(
        `${app} has no link scheme, so loupe started it from its icon, not on ${wanted}. Give link to open a route.`,
      )
    }
  }

  await terminateIos(context, target, app)
  await beforeStart?.()
  const start = Date.now()
  if (open) {
    await openUrlIos(context, runner, target, app, open, { timeout })
  } else {
    await launchIos(context, runner, target, app, timeout)
  }
  const shown = await waitForShownApp(
    {
      probe: async () => (await readIosUi(runner, target, app)).probe?.report,
      still: (ms) =>
        waitStillIos(runner, target, app, {
          timeout: ms,
          interval: DEFAULT_WAIT_INTERVAL,
        }),
    },
    {
      route: open === undefined ? undefined : wanted,
      expectProbe: before !== undefined,
      timeout: Math.max(0, timeout - (Date.now() - start)),
      interval: DEFAULT_WAIT_INTERVAL,
      signal: target.signal,
    },
  )
  warnings.push(
    ...(await settleScreen((options) =>
      waitStillIos(runner, target, app, options),
    )),
  )
  return {
    app,
    link: open,
    ms: Date.now() - start,
    route: shown.report?.route,
    direction: shown.report?.direction,
    probe: shown.report !== undefined,
    warnings,
  }
}
