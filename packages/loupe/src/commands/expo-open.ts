import { z } from 'zod'
import { defineCommand } from '../core/command'
import { type CommandContext } from '../core/context'
import { deviceField } from '../core/device'
import { LoupeError } from '../core/errors'
import { normalRoute } from '../core/probe'
import { settleScreen } from '../core/wait'
import { type AndroidTarget } from '../drivers/android/devices'
import {
  forceStopExpoGo,
  probeRouteInExpoGo,
  readExpoGoVersion,
  reverseAndroid,
  showInExpoGo,
} from '../drivers/android/expo'
import { waitStillAndroid } from '../drivers/android/wait'
import {
  probeInExpoGoIos,
  readExpoGoVersionIos,
  showInExpoGoIos,
  terminateExpoGoIos,
} from '../drivers/ios/expo'
import { waitLeft, withRunner } from '../drivers/ios/runner'
import { waitStillIos } from '../drivers/ios/wait'
import { type IosTarget, selectDevice } from '../drivers/select'
import { EXPO_GO, EXPO_GO_IOS, expoLink, sdkWarning } from '../expo/expo-go'
import { DEFAULT_PORT, portField, warmExpo } from '../expo/metro'

// The first open took 13–15 s with the onboarding sheet and the menu, and
// 50 s behind an "isn't responding" dialog (round 10).
export const DEFAULT_SHOW_TIMEOUT = 120_000
// Metro (3 steps), then Expo Go opens the app, then it shows.
const STEPS = 5

/** The `timeout` of `expo-open`, `expo-reload`, `expo-rtl`, `reload` and `rtl`. */
export const showTimeoutField = z
  .number()
  .int()
  .min(1000)
  .max(600_000)
  .optional()
  .describe(
    `How long to wait for the app after the open, in ms. ${DEFAULT_SHOW_TIMEOUT} by default. On an iOS simulator, a new start of loupe's runner counts in it. When the start takes longer, the call gives timeout, the start goes on, and the next call waits for the same runner.`,
  )

/** The output of `expo-open`, `expo-reload` and `expo-rtl`. */
export const shownSchema = z.object({
  link: z.string().describe('The link that loupe opened in Expo Go.'),
  app: z
    .object({
      name: z.string().optional().describe("The app's name."),
      slug: z.string().optional().describe("The app's slug."),
      sdkVersion: z
        .string()
        .optional()
        .describe('The Expo SDK of the app, for example 58.0.0.'),
    })
    .describe(
      "The app in Metro's Expo manifest: its name, its slug and its Expo SDK.",
    ),
  expoGo: z
    .string()
    .optional()
    .describe('The version of Expo Go on the device.'),
  launchState: z
    .string()
    .optional()
    .describe('cold, warm or hot, as Android measured the first open.'),
  opens: z
    .number()
    .describe(
      'How many times loupe opened the link. Expo Go can lose a link while it starts.',
    ),
  reopens: z
    .array(z.string())
    .describe(
      'What the last read saw before each time that loupe opened the link again.',
    ),
  closed: z
    .array(z.enum(['onboarding', 'dev-menu']))
    .describe(
      'The Expo Go sheets that loupe closed: the onboarding sheet of the first open, and the developer menu.',
    ),
  ms: z.number().describe('From the open until the app showed, in ms.'),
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
      'True when the app has the probe. With no probe, loupe waited until the screen had text, a label or a touch, kept still, and then still showed no Expo Go screen.',
    ),
  warnings: z
    .array(z.string())
    .describe(
      "What can make the result wrong, for example an Expo Go of another SDK, or a start that wasn't cold. Empty when there is none.",
    ),
})

export type Shown = z.infer<typeof shownSchema>

export interface ShowInput {
  route?: string
  port?: number
  timeout?: number
  device?: string
}

export interface ShowOptions {
  /** Stop Expo Go before the open. */
  reload?: boolean
  /**
   * Runs after Metro is warm, before Expo Go opens the app. It gives the
   * direction to wait for when the app has the probe.
   */
  prepare?: () => Promise<'ltr' | 'rtl' | undefined>
}

/**
 * Opens the app in Expo Go and waits until it shows. With `reload`, loupe
 * stops Expo Go first, so the app starts in a new process: on `route`, else
 * on the route that the probe showed before the stop, else on the root.
 */
export async function showApp(
  context: CommandContext,
  input: ShowInput,
  options: ShowOptions = {},
): Promise<Shown> {
  const selected = await selectDevice(context, input.device)
  return selected.platform === 'android'
    ? showAppAndroid(context, selected.target, input, options)
    : showAppIos(context, selected.target, input, options)
}

async function showAppAndroid(
  context: CommandContext,
  target: AndroidTarget,
  { route, port = DEFAULT_PORT, timeout = DEFAULT_SHOW_TIMEOUT }: ShowInput,
  { reload = false, prepare }: ShowOptions,
): Promise<Shown> {
  const expoGo = await readExpoGoVersion(target)
  const warmed = await warmExpo(context, { port }, STEPS)
  const direction = await prepare?.()
  const warnings: string[] = []
  const sdk = sdkWarning(expoGo, warmed.app.sdkVersion)
  if (sdk) warnings.push(sdk)
  await reverseAndroid(target, port)

  const openRoute = reload
    ? (route ?? (await probeRouteInExpoGo(target)))
    : route
  context.progress?.({
    progress: 4,
    total: STEPS,
    message: reload
      ? 'Expo Go stops, then opens the app again.'
      : 'Expo Go opens the app.',
  })
  if (reload) await forceStopExpoGo(target)
  const link = expoLink(port, openRoute)
  const start = Date.now()
  const shown = await afterStop(reload, () =>
    showInExpoGo(target, {
      link,
      route: openRoute,
      direction,
      timeout,
    }),
  )
  warnings.push(...restartWarnings(shown))
  warnings.push(...noProbeRouteWarnings(openRoute, shown.probe !== undefined))
  warnings.push(
    ...(await settleScreen((options) =>
      waitStillAndroid(target, EXPO_GO, options),
    )),
  )
  context.progress?.({ progress: STEPS, total: STEPS })

  const { launchState } = shown.opened
  // A probe in the wanted direction shows the new config, so the app's
  // JavaScript started again, whatever the launch state.
  const proved = direction !== undefined && shown.probe?.direction === direction
  if (
    reload &&
    launchState !== undefined &&
    launchState !== 'cold' &&
    !proved
  ) {
    warnings.push(
      `Android gave the launch state ${launchState} after the force-stop, not cold, so Expo Go can still have run. Check that the app shows your change.`,
    )
  }
  return {
    link,
    app: warmed.app,
    expoGo,
    launchState,
    opens: shown.opens,
    reopens: shown.reopens,
    closed: shown.closed,
    ms: Date.now() - start,
    route: shown.probe?.route,
    direction: shown.probe?.direction,
    probe: shown.probe !== undefined,
    warnings,
  }
}

/**
 * The same flow on a simulator: no `adb reverse` (the simulator reaches the
 * Mac's 127.0.0.1), the iOS bundle warmed, and `simctl terminate` for a
 * reload. A terminate ends the process, so a reload starts it again.
 */
async function showAppIos(
  context: CommandContext,
  target: IosTarget,
  { route, port = DEFAULT_PORT, timeout = DEFAULT_SHOW_TIMEOUT }: ShowInput,
  { reload = false, prepare }: ShowOptions,
): Promise<Shown> {
  const expoGo = await readExpoGoVersionIos(context, target)
  const warmed = await warmExpo(context, { port, platform: 'ios' }, STEPS)
  const direction = await prepare?.()
  const warnings: string[] = []
  const sdk = sdkWarning(expoGo, warmed.app.sdkVersion)
  if (sdk) warnings.push(sdk)

  return withRunner(
    context,
    target,
    async (runner, startMs) => {
      // The app before the stop: its route, and whether it has the probe.
      const before = reload ? await probeInExpoGoIos(runner, target) : undefined
      const openRoute = reload ? (route ?? before?.route) : route
      context.progress?.({
        progress: 4,
        total: STEPS,
        message: reload
          ? 'Expo Go stops, then opens the app again.'
          : 'Expo Go opens the app.',
      })
      if (reload) await terminateExpoGoIos(context, target)
      const link = expoLink(port, openRoute)
      const start = Date.now()
      const shown = await afterStop(reload, () =>
        showInExpoGoIos(context, runner, target, {
          link,
          route: openRoute,
          direction,
          timeout: waitLeft(timeout, startMs),
          probe: before !== undefined,
          appName: warmed.app.name,
        }),
      )
      warnings.push(...restartWarnings(shown))
      warnings.push(
        ...noProbeRouteWarnings(openRoute, shown.probe !== undefined),
      )
      warnings.push(
        ...(await settleScreen((options) =>
          waitStillIos(runner, target, EXPO_GO_IOS, options),
        )),
      )
      context.progress?.({ progress: STEPS, total: STEPS })
      return {
        link,
        app: warmed.app,
        expoGo,
        opens: shown.opens,
        reopens: shown.reopens,
        closed: shown.closed,
        ms: Date.now() - start,
        route: shown.probe?.route,
        direction: shown.probe?.direction,
        probe: shown.probe !== undefined,
        warnings,
      }
    },
    { limit: timeout },
  )
}

/**
 * Runs the open after the stop of a reload. When it fails, Expo Go can stay
 * closed, and the error says so: an agent that waits for the app waits for
 * nothing.
 */
async function afterStop<T>(
  reload: boolean,
  open: () => Promise<T>,
): Promise<T> {
  try {
    return await open()
  } catch (error) {
    if (
      !reload ||
      !(error instanceof LoupeError) ||
      error.code === 'cancelled'
    ) {
      throw error
    }
    throw new LoupeError(
      error.code,
      `${error.message} loupe stopped Expo Go for the reload, so the app can be closed now: expo-open starts it again.`,
      { cause: error },
    )
  }
}

/**
 * A warning when the app has no probe and the link has a route: loupe can't
 * read the route that shows. After a cold boot of a simulator, the first
 * open showed the root of the app in place of the route, and so did a
 * reload; a second open showed the route.
 */
function noProbeRouteWarnings(
  route: string | undefined,
  probe: boolean,
): string[] {
  if (probe || route === undefined || normalRoute(route) === '/') return []
  return [
    `The app has no probe, so loupe can't tell that it shows ${normalRoute(route)}: a cold start of Expo Go can drop the route of the link and show the root. Take a screenshot to check. When the root shows, run expo-open with the route again. With <LoupeProbe /> in the app, loupe waits for the route itself.`,
  ]
}

/** A warning when loupe had to stop Expo Go to move the app to the route. */
function restartWarnings({
  restartedFrom,
}: {
  restartedFrom?: string
}): string[] {
  return restartedFrom === undefined
    ? []
    : [
        `The link didn't move the app from ${restartedFrom}, so loupe stopped Expo Go and opened the link again: the app started again.`,
      ]
}

/** The text of a `Shown`, after `lead`: what loupe did. */
export function describeShown(
  lead: string,
  { app, opens, reopens, closed, ms, route, direction, warnings }: Shown,
): string {
  return [
    [
      `${lead}: ${app.name ?? app.slug ?? 'the app'} shows`,
      ...(route ? [` on ${route}`] : []),
      ...(direction ? [` in ${direction.toUpperCase()}`] : []),
      ` after ${ms} ms`,
      ...(closed.length ? [`; closed ${closed.join(', ')}`] : []),
      ...(opens > 1
        ? [`; opened ${opens} times, again after: ${reopens.join('; ')}`]
        : []),
      '.',
    ].join(''),
    ...warnings.map((warning) => `Warning: ${warning}`),
  ].join('\n')
}

export const expoOpenCommand = defineCommand({
  name: 'expo-open',
  summary:
    'Open the app in Expo Go on the device, at a route, and wait until it shows',
  details:
    'It closes Expo Go\'s onboarding sheet and developer menu, and waits until the app\'s screen stays the same for 1 s. On an iOS simulator, it answers the "Open in “Expo Go”?" of iOS.',
  input: z.object({
    route: z
      .string()
      .optional()
      .describe(
        'The route to open, for example /settings. The root by default. When the app has the probe, loupe waits until the probe shows this route.',
      ),
    port: portField,
    timeout: showTimeoutField,
    device: deviceField,
  }),
  positionals: ['route'],
  output: shownSchema,
  run: (input, context) => showApp(context, input),
  format: (shown) =>
    describeShown(
      `Opened ${shown.link} in Expo Go${shown.expoGo ? ` ${shown.expoGo}` : ''}`,
      shown,
    ),
})
