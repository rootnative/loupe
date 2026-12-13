import { createHash } from 'node:crypto'
import { setTimeout as sleep } from 'node:timers/promises'
import { z } from 'zod'
import { type CommandContext } from '../core/context'
import { LoupeError, throwIfCancelled } from '../core/errors'
import { type Platform } from '../core/units'

/** The port of `npx expo start` when the user gives none. */
export const DEFAULT_PORT = 8081
/** A cold bundle of a large app can take minutes. */
export const DEFAULT_BUNDLE_TIMEOUT = 300_000
// Metro gives its status and the manifest at once, also while it builds.
const REQUEST_TIMEOUT = 10_000

export const portField = z
  .number()
  .int()
  .min(1)
  .max(65_535)
  .optional()
  .describe(
    `The port of Metro on this machine (npx expo start). ${DEFAULT_PORT} by default.`,
  )

/**
 * Metro on this machine. loupe asks 127.0.0.1 only, also when Metro gives
 * the address of the machine on the LAN or a tunnel.
 */
export const metroBase = (port: number): string => `http://127.0.0.1:${port}`

// The headers of the manifest request of Expo Go (round 10, on Android).
// The platform picks the bundle that the manifest names.
const manifestHeaders = (platform: Platform) => ({
  'expo-platform': platform,
  accept: 'application/expo+json,application/json',
})

const manifestSchema = z.object({
  launchAsset: z.object({ url: z.string() }),
  extra: z
    .object({
      expoClient: z
        .object({
          name: z.string().optional(),
          slug: z.string().optional(),
          sdkVersion: z.string().optional(),
          // Read with type checks in `readExpoApp`: Expo CLI sends
          // `_internal.dynamicConfigPath` as `{}` when the app has no
          // dynamic config, and a field of another type must not drop the
          // whole manifest.
          extra: z.unknown().optional(),
          _internal: z.unknown().optional(),
        })
        .optional(),
      expoGo: z
        .object({
          developer: z
            .object({ projectRoot: z.string().optional() })
            .optional(),
        })
        .optional(),
    })
    .optional(),
})

/** The fields of an object, or none for another value. */
function fieldsOf(value: unknown): Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {}
}

/** What loupe reads from the manifest that Metro gives Expo Go. */
export interface ExpoApp {
  name?: string
  slug?: string
  /** For example `58.0.0`. */
  sdkVersion?: string
  /** The folder of the app on this machine. */
  projectRoot?: string
  /**
   * app.config.js or app.config.ts on this machine. An `_internal` field of
   * Expo CLI, so it can go away.
   */
  dynamicConfigPath?: string
  /** `extra.supportsRTL` and `extra.forcesRTL` of the app config, as true or not. */
  rtl: { supports: boolean; forces: boolean }
  /** The path and query of the launch bundle on Metro. */
  bundlePath: string
}

export interface BundleReading {
  ms: number
  bytes: number
  sha256: string
}

interface MetroRequest {
  port: number
  path: string
  /** What loupe asks for, for the messages: "the manifest". */
  what: string
  timeout: number
  headers?: Record<string, string>
}

const noServer = (port: number): string =>
  `Nothing answers on port ${port}. Ask the user to start Metro in the folder of the app ("npx expo start", or "npx react-native start" in an app with no Expo), or give the port of Metro.`

function isRefused(error: unknown): boolean {
  const cause = error instanceof Error ? error.cause : undefined
  return (
    error instanceof TypeError &&
    typeof cause === 'object' &&
    cause !== null &&
    'code' in cause &&
    cause.code === 'ECONNREFUSED'
  )
}

/**
 * Asks Metro for one path, and reads the answer with `read`, within one
 * time limit and the caller's cancel. Each failure becomes a LoupeError.
 */
async function askMetro<T>(
  context: CommandContext,
  { port, path, what, timeout, headers }: MetroRequest,
  read: (response: Response) => Promise<T>,
): Promise<T> {
  throwIfCancelled(context.signal)
  const limit = AbortSignal.timeout(timeout)
  const signal = context.signal
    ? AbortSignal.any([limit, context.signal])
    : limit
  try {
    const response = await context.fetch(`${metroBase(port)}${path}`, {
      headers,
      signal,
    })
    return await read(response)
  } catch (error) {
    if (error instanceof LoupeError) throw error
    throwIfCancelled(context.signal)
    if (limit.aborted) {
      throw new LoupeError(
        'timeout',
        `Metro on port ${port} didn't give ${what} in ${Math.round(timeout / 1000)} s.`,
      )
    }
    if (isRefused(error)) {
      throw new LoupeError('no_server', noServer(port), { cause: error })
    }
    throw new LoupeError(
      'tool_failed',
      `loupe couldn't get ${what} from Metro on port ${port}: ${error instanceof Error ? error.message : String(error)}`,
      { cause: error },
    )
  }
}

/**
 * How long loupe waits for Metro to answer on a port where nothing
 * listens: an agent can start Metro and call loupe at once, and Metro
 * answered a few seconds after that.
 */
export const METRO_START_MS = 20_000
const METRO_START_POLL_MS = 500
const METRO_START_NOTE_MS = 10_000

/** The status of Metro, while nothing listens on the port: up to `startWait` ms. */
async function untilMetroAnswers(
  context: CommandContext,
  port: number,
  startWait: number,
): Promise<string> {
  const start = Date.now()
  let noted: number | undefined
  for (;;) {
    try {
      return await askMetro(
        context,
        { port, path: '/status', what: 'its status', timeout: REQUEST_TIMEOUT },
        (response) => response.text(),
      )
    } catch (error) {
      if (!(error instanceof LoupeError && isRefused(error.cause))) throw error
      const waited = Date.now() - start
      if (waited >= startWait) {
        throw new LoupeError(
          'no_server',
          `Nothing answers on port ${port} after ${Math.round(waited / 1000)} s. When Metro is starting, wait until it prints its address, then try again. Else ask the user to start Metro in the folder of the app ("npx expo start", or "npx react-native start" in an app with no Expo), or give the port of Metro.`,
          { cause: error.cause },
        )
      }
      if (noted === undefined || Date.now() - noted >= METRO_START_NOTE_MS) {
        noted = Date.now()
        context.progress?.({
          progress: Math.max(waited, 1) / startWait,
          message: `Nothing answers on port ${port} yet: loupe waits up to ${Math.round(startWait / 1000)} s for Metro to start.`,
        })
      }
    }
    // askMetro stops a cancelled call before the next try.
    await sleep(METRO_START_POLL_MS)
  }
}

/**
 * Checks that Metro answers on the port. While nothing listens there, it
 * asks again for up to `startWait` ms, so a Metro that is starting can
 * answer.
 */
export async function readMetroStatus(
  context: CommandContext,
  port: number,
  startWait = METRO_START_MS,
): Promise<void> {
  const status = await untilMetroAnswers(context, port, startWait)
  if (!status.includes('packager-status:running')) {
    throw new LoupeError(
      'no_server',
      `Something answers on port ${port}, but it isn't Metro. Give the port that "npx expo start" or "npx react-native start" prints.`,
    )
  }
}

/**
 * Reads the app from the manifest that Metro gives Expo Go on `platform`,
 * in `timeout` ms at most. The first manifest of a cold server with an
 * empty cache took more than 10 s.
 */
export async function readExpoApp(
  context: CommandContext,
  port: number,
  platform: Platform = 'android',
  timeout = REQUEST_TIMEOUT,
): Promise<ExpoApp> {
  const manifest = await askMetro(
    context,
    {
      port,
      path: '/',
      what: 'the manifest',
      timeout,
      headers: manifestHeaders(platform),
    },
    async (response) => {
      const text = await response.text()
      if (!response.ok) return undefined
      try {
        return manifestSchema.safeParse(JSON.parse(text)).data
      } catch {
        return undefined
      }
    },
  )
  if (!manifest) {
    throw new LoupeError(
      'unsupported',
      `Metro on port ${port} gives no Expo manifest. The Expo commands need the dev server of the Expo CLI: "npx expo start".`,
    )
  }

  const client = manifest.extra?.expoClient
  const bundle = new URL(manifest.launchAsset.url, metroBase(port))
  const extra = fieldsOf(client?.extra)
  const dynamicConfigPath = fieldsOf(client?._internal).dynamicConfigPath
  return {
    name: client?.name,
    slug: client?.slug,
    sdkVersion: client?.sdkVersion,
    projectRoot: manifest.extra?.expoGo?.developer?.projectRoot,
    dynamicConfigPath:
      typeof dynamicConfigPath === 'string' ? dynamicConfigPath : undefined,
    rtl: {
      supports: extra.supportsRTL === true,
      forces: extra.forcesRTL === true,
    },
    bundlePath: `${bundle.pathname}${bundle.search}`,
  }
}

// Metro reads the app config for each manifest: an edit of app.json was in
// it 1 s later (round 10).
const MANIFEST_LIMIT = 10_000
const MANIFEST_INTERVAL = 250

/**
 * Waits until Metro's manifest gives `forcesRTL` as `forces`, for 10 s or
 * `timeout` when it's shorter. Else `unsupported`: a dynamic config can
 * replace `extra`.
 */
export async function untilManifestRtl(
  context: CommandContext,
  port: number,
  forces: boolean,
  timeout = MANIFEST_LIMIT,
): Promise<void> {
  const limit = Math.min(timeout, MANIFEST_LIMIT)
  const start = Date.now()
  for (;;) {
    const app = await readExpoApp(context, port)
    if (app.rtl.forces === forces) return
    if (Date.now() - start >= limit) {
      throw new LoupeError(
        'unsupported',
        `loupe wrote app.json, but after ${Math.round(limit / 1000)} s the manifest of Metro still gives forcesRTL ${app.rtl.forces}. ${app.dynamicConfigPath?.split(/[\\/]/).pop() ?? 'A dynamic config'} can replace extra: it must keep the extra of app.json ("...config.extra").`,
      )
    }
    throwIfCancelled(context.signal)
    await sleep(MANIFEST_INTERVAL)
  }
}

/** Metro's own words for a bundle that it couldn't build, on one line. */
function bundleError(status: number, text: string): string {
  let detail = text
  try {
    const json: unknown = JSON.parse(text)
    if (typeof json === 'object' && json !== null) {
      detail = ['type', 'message']
        .map((key) => (json as Record<string, unknown>)[key])
        .filter((value) => typeof value === 'string')
        .join(': ')
    }
  } catch {
    // Not Metro's JSON: the text itself is the detail.
  }
  const line = detail
    .split('\n')
    .map((part) => part.trim())
    .find(Boolean)
  return `Metro couldn't build the bundle (HTTP ${status})${line ? `: ${line.slice(0, 500)}` : '.'} Fix the code of the app, then run expo-warm again.`
}

/** Gets the whole bundle, and gives its time, size and SHA-256. */
export async function fetchBundle(
  context: CommandContext,
  port: number,
  path: string,
  timeout: number,
): Promise<BundleReading> {
  const start = performance.now()
  return askMetro(
    context,
    { port, path, what: 'the bundle', timeout },
    async (response) => {
      if (!response.ok) {
        throw new LoupeError(
          'tool_failed',
          bundleError(response.status, await response.text()),
        )
      }
      const body = Buffer.from(await response.arrayBuffer())
      return {
        ms: Math.round(performance.now() - start),
        bytes: body.length,
        sha256: createHash('sha256').update(body).digest('hex'),
      }
    },
  )
}

export interface WarmOptions {
  port?: number
  timeout?: number
  /** The bundle to warm: the one for this platform. Default: android. */
  platform?: Platform
}

/**
 * Asks Metro for its status, the manifest and the launch bundle, as Expo
 * Go does on its first open. Then Metro has the bundle ready, and Expo Go
 * doesn't wait for a cold one. `timeout` is the limit for Metro to answer
 * (`METRO_START_MS` at most), then for the manifest, then for the bundle.
 * These are the first 3 of `total` progress steps.
 */
export async function warmExpo(
  context: CommandContext,
  {
    port = DEFAULT_PORT,
    timeout = DEFAULT_BUNDLE_TIMEOUT,
    platform = 'android',
  }: WarmOptions,
  total = 3,
) {
  await readMetroStatus(context, port, Math.min(timeout, METRO_START_MS))
  context.progress?.({ progress: 1, total, message: 'Metro runs.' })
  const app = await readExpoApp(context, port, platform, timeout)
  context.progress?.({
    progress: 2,
    total,
    message: 'Metro builds the bundle.',
  })
  const bundle = await fetchBundle(context, port, app.bundlePath, timeout)
  context.progress?.({ progress: 3, total })
  return {
    server: metroBase(port),
    link: `exp://127.0.0.1:${port}`,
    app: { name: app.name, slug: app.slug, sdkVersion: app.sdkVersion },
    projectRoot: app.projectRoot,
    bundle: { path: app.bundlePath, ...bundle },
  }
}

/** The app of Metro's Expo manifest, or undefined when Metro gives none. */
async function expoAppOrNone(
  context: CommandContext,
  port: number,
  platform: Platform,
  timeout: number,
): Promise<ExpoApp | undefined> {
  try {
    return await readExpoApp(context, port, platform, timeout)
  } catch (error) {
    if (error instanceof LoupeError && error.code === 'unsupported') {
      return undefined
    }
    throw error
  }
}

export interface MetroWarmOptions {
  port: number
  timeout: number
  platform: Platform
  /** The entry of the bundle when Metro gives no Expo manifest. */
  entry: string
}

/**
 * Warms the bundle of any React Native app. With an Expo manifest (the dev
 * server of the Expo CLI: Expo Go or a development build), the launch
 * bundle that it names, as `warmExpo` does. With none (React Native CLI's
 * Metro answers `/` with a page), `/<entry>.bundle` of the platform.
 * `timeout` is the limit for Metro to answer (`METRO_START_MS` at most),
 * then for the manifest, then for the bundle.
 */
export async function warmMetro(
  context: CommandContext,
  { port, timeout, platform, entry }: MetroWarmOptions,
) {
  const total = 3
  await readMetroStatus(context, port, Math.min(timeout, METRO_START_MS))
  context.progress?.({ progress: 1, total, message: 'Metro runs.' })
  const app = await expoAppOrNone(context, port, platform, timeout)
  context.progress?.({
    progress: 2,
    total,
    message: 'Metro builds the bundle.',
  })
  const path =
    app?.bundlePath ??
    `/${entry}.bundle?platform=${platform}&dev=true&minify=false`
  const bundle = await fetchBundle(context, port, path, timeout)
  context.progress?.({ progress: 3, total })
  return {
    server: metroBase(port),
    platform,
    expo: app !== undefined,
    ...(app
      ? {
          app: { name: app.name, slug: app.slug, sdkVersion: app.sdkVersion },
          projectRoot: app.projectRoot,
        }
      : {}),
    bundle: { path, ...bundle },
  }
}
