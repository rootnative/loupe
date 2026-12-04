import { LoupeError } from '../../core/errors'
import { shellQuote } from './adb'
import { CHROME, chromeFloorWarning, readChromeVersion } from './chrome'
import { type AndroidTarget } from './devices'
import { parseAmStart } from './parse'

/**
 * The extra that names the app that sends a web link. Chrome opens each
 * link with the same id in the same tab, so a sweep doesn't leave a tab
 * per link (round 13: 5, then 10 tabs).
 */
export const APPLICATION_ID_EXTRA = 'com.android.browser.application_id'
export const APPLICATION_ID = 'loupe'

/** The hosts of the computer, as a device reaches them through `adb reverse`. */
const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]'])

/** Chrome's first-run screens come in this activity, not the page. */
const CHROME_FIRST_RUN = `${CHROME}/org.chromium.chrome.browser.firstrun.FirstRunActivity`

/** True for a link that a browser opens: http or https. */
export function isWebLink(url: string): boolean {
  return /^https?:/i.test(url)
}

/**
 * The port of a web link to the computer, for `adb reverse`: only when the
 * link names it. Undefined for another host, or no port.
 */
export function localPortOf(url: string): number | undefined {
  if (!isWebLink(url)) return undefined
  let parsed: URL
  try {
    parsed = new URL(url)
  } catch {
    return undefined
  }
  if (!LOCAL_HOSTS.has(parsed.hostname) || parsed.port === '') return undefined
  return Number(parsed.port)
}

export interface OpenedUrl {
  url: string
  /** `package/activity` */
  activity?: string
  /** `cold`, `warm` or `hot`. */
  launchState?: string
  /** Milliseconds, as Android measured the start. */
  totalTime?: number
  /** The port of the computer that loupe gave to the device, for a local web link. */
  reversed?: number
  /** For example, Chrome's first-run screens in front of the page. */
  warnings?: string[]
}

/**
 * Opens a link with `am start -W`, which waits until the activity has
 * started. With `app`, only that app can open the link. A real device needs
 * `app`, so a link can't open one of the user's other apps. A web link
 * names loupe as the app that sends it, so Chrome reuses one tab; a web
 * link to `localhost` with a port first gives that port to the device.
 */
export async function openUrlAndroid(
  target: AndroidTarget,
  url: string,
  app?: string,
): Promise<OpenedUrl> {
  if (!app && target.kind === 'device') {
    throw new LoupeError(
      'invalid_input',
      `${target.serial} is a real device, so loupe needs the "app" option: the package of the app under test. Then only that app opens the link.`,
    )
  }

  // A web link to the computer: the device reaches its port through adb.
  const reversed = localPortOf(url)
  if (reversed !== undefined) {
    await target.adb.run(['reverse', `tcp:${reversed}`, `tcp:${reversed}`])
  }
  const result = await target.adb.result([
    'shell',
    'am',
    'start',
    '-W',
    '-a',
    'android.intent.action.VIEW',
    '-d',
    shellQuote(url),
    ...(isWebLink(url) ? ['--es', APPLICATION_ID_EXTRA, APPLICATION_ID] : []),
    ...(app ? ['-p', app] : []),
  ])
  const start = parseAmStart(
    `${result.stdout.toString('utf8')}\n${result.stderr.toString('utf8')}`,
  )

  if (start.unresolved) {
    throw new LoupeError(
      'no_handler',
      app
        ? `${app} doesn't open ${url} on ${target.serial}.`
        : `No app on ${target.serial} opens ${url}.`,
    )
  }
  if (start.status !== 'ok') {
    throw new LoupeError(
      'tool_failed',
      start.error
        ? `am start failed on ${target.serial}: ${start.error}`
        : `am start failed on ${target.serial} with exit code ${result.code}.`,
    )
  }
  const found: string[] = []
  if (isWebLink(url) && start.activity?.startsWith(`${CHROME}/`)) {
    const floor = chromeFloorWarning(await readChromeVersion(target))
    if (floor) found.push(floor)
  }
  if (start.activity === CHROME_FIRST_RUN) {
    found.push(
      'Chrome shows its first-run screens, not the page. Tap "Use without an account" or "Accept & continue", then "No thanks" (tap --text), then open the link again.',
    )
  }
  const warnings = found.length > 0 ? found : undefined
  return {
    url,
    activity: start.activity,
    launchState: start.launchState?.toLowerCase(),
    totalTime: start.totalTime,
    reversed,
    warnings,
  }
}
