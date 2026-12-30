import { setTimeout as sleep } from 'node:timers/promises'
import { type CommandContext } from '../../core/context'
import { LoupeError, throwIfCancelled } from '../../core/errors'
import { type IosTarget } from '../select'
import { isInFrontIos, SPRINGBOARD } from './display'
import { type RunnerClient } from './runner-client'
import { createSimctl } from './simctl'
import { readSpringboard } from './springboard'

/**
 * `simctl openurl` of an `exp://` link can hang while the link opens all
 * the same, so loupe stops it.
 */
const OPENURL_TIMEOUT_MS = 10_000

/** A cold start of the app, Expo Go with a bundle among them. */
const OPEN_TIMEOUT_MS = 30_000
const POLL_MS = 500

/** iOS's question before a link opens an app: `Open in “Expo Go”?` */
const LINK_ALERT = /^Open in “(.+)”\?$/

/**
 * How long loupe looks for the link alert after a link to an app that runs
 * in front: the app's state doesn't change while the alert shows.
 */
const LINK_ALERT_WAIT_MS = 3000

/**
 * The schemes of each runner whose first link loupe already opened. iOS
 * asks only for the first link of a scheme, so a sweep looks for the alert
 * once.
 */
const openedSchemes = new WeakMap<RunnerClient, Set<string>>()

const schemeOf = (url: string) => url.slice(0, url.indexOf(':')).toLowerCase()

/** LSApplicationNotFound: no installed app opens the link. */
const NO_HANDLER = /-10814\b/

export interface OpenedUrlIos {
  url: string
  /** The link alert of iOS that loupe answered with Open. */
  alert?: string
}

interface RawNode {
  type?: unknown
  label?: unknown
  frame?: { x: number; y: number; width: number; height: number }
  children?: RawNode[]
}

interface LinkAlert {
  label: string
  /** The app that iOS names in the alert. */
  name: string
  /** The centre of its Open button, in the pt of the tree. */
  open: { x: number; y: number }
}

function everyNode(node: RawNode): RawNode[] {
  return [node, ...(node.children ?? []).flatMap(everyNode)]
}

/** The link alert in Springboard's tree, with its Open button. */
export function linkAlertOf(tree: unknown): LinkAlert | undefined {
  if (typeof tree !== 'object' || tree === null) return undefined
  for (const alert of everyNode(tree as RawNode)) {
    const label = typeof alert.label === 'string' ? alert.label : ''
    const match = alert.type === 'alert' ? LINK_ALERT.exec(label) : null
    if (!match?.[1]) continue
    const button = everyNode(alert).find(
      (node) => node.type === 'button' && node.label === 'Open' && node.frame,
    )
    if (!button?.frame) continue
    const { x, y, width, height } = button.frame
    return {
      label,
      name: match[1],
      open: { x: x + width / 2, y: y + height / 2 },
    }
  }
  return undefined
}

/** The name that iOS shows for an app, from `simctl appinfo`. */
export function displayNameOf(appinfo: string): string | undefined {
  for (const key of ['CFBundleDisplayName', 'CFBundleName']) {
    const match = new RegExp(`\\b${key} = (?:"([^"]*)"|([^;\\s]+));`).exec(
      appinfo,
    )
    const name = match?.[1] ?? match?.[2]
    if (name) return name
  }
  return undefined
}

/**
 * Opens a link with `simctl openurl`. A call that hangs counts as sent;
 * LSApplicationNotFound gives `no_handler`.
 */
export async function openLinkIos(
  context: CommandContext,
  target: IosTarget,
  url: string,
): Promise<void> {
  try {
    await createSimctl(context).text(['openurl', target.udid, url], {
      timeout: OPENURL_TIMEOUT_MS,
    })
  } catch (error) {
    if (error instanceof LoupeError && error.code === 'timeout') return
    if (
      error instanceof LoupeError &&
      error.code === 'tool_failed' &&
      NO_HANDLER.test(error.message)
    ) {
      throw new LoupeError(
        'no_handler',
        `No app on ${target.name} opens ${url}.`,
        { cause: error },
      )
    }
    throw error
  }
}

/**
 * Answers the link alert of iOS on Springboard with Open, when it names
 * `app` by the name that `simctl appinfo` gives. Gives the question, or
 * undefined when no link alert shows. An alert for another app gives
 * `app_not_in_front`, and loupe taps nothing.
 */
export async function answerLinkAlert(
  context: CommandContext,
  runner: RunnerClient,
  target: IosTarget,
  app: string,
): Promise<string | undefined> {
  const { nodes } = await readSpringboard(runner, target)
  const alert = linkAlertOf({ children: nodes })
  if (!alert) return undefined
  const name = displayNameOf(
    await createSimctl(context).text(['appinfo', target.udid, app]),
  )
  if (alert.name !== name) {
    throw new LoupeError(
      'app_not_in_front',
      `iOS on ${target.name} asks "${alert.label}", but ${app} is ${name ? `"${name}"` : "an app whose name loupe can't read"}, so loupe doesn't answer. Check the link, or answer the alert yourself.`,
    )
  }
  await runner.request({ cmd: 'tap', app: SPRINGBOARD, ...alert.open })
  return alert.label
}

/**
 * Opens a link with `simctl openurl`, then waits until `app` runs in front
 * (`isInFrontIos`: XCUITest's state alone can stay stale). The first link
 * of a scheme makes iOS ask "Open in “<app>”?" on Springboard: loupe
 * answers Open only when the alert names `app`, by the name that `simctl
 * appinfo` gives. iOS also asks when `app` runs in front already, so then
 * loupe looks for the alert for `alertWait` after the first link of each
 * scheme. `timeout` is the wait for the front, 30 s by default.
 */
export async function openUrlIos(
  context: CommandContext,
  runner: RunnerClient,
  target: IosTarget,
  app: string,
  url: string,
  {
    timeout = OPEN_TIMEOUT_MS,
    alertWait = LINK_ALERT_WAIT_MS,
  }: { timeout?: number; alertWait?: number } = {},
): Promise<OpenedUrlIos> {
  const scheme = schemeOf(url)
  const opened = openedSchemes.get(runner) ?? new Set<string>()
  openedSchemes.set(runner, opened)
  const watch = !opened.has(scheme) && (await isInFrontIos(runner, app))
  await openLinkIos(context, target, url)

  let answered: string | undefined
  const start = Date.now()
  const deadline = start + timeout
  const watchUntil = watch ? start + Math.min(alertWait, timeout) : start
  for (;;) {
    throwIfCancelled(target.signal)
    const inFront = await isInFrontIos(runner, app)
    if (inFront && (answered || Date.now() >= watchUntil)) {
      opened.add(scheme)
      return answered ? { url, alert: answered } : { url }
    }
    if (!answered) {
      answered = await answerLinkAlert(context, runner, target, app)
      if (answered) continue
    }
    if (Date.now() >= deadline) {
      throw new LoupeError(
        'timeout',
        `${app} didn't come to the front of ${target.name} in ${timeout / 1000} s after loupe opened ${url}.`,
      )
    }
    await sleep(POLL_MS)
  }
}
