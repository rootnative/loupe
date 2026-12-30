import path from 'node:path'
import { z } from 'zod'
import { findingSchema, RULES, rulesOf } from '../core/check'
import { defineCommand } from '../core/command'
import { appField, deviceField } from '../core/device'
import { ORIENTATIONS, type Orientation } from '../core/display'
import { type Selector } from '../core/element'
import { LoupeError } from '../core/errors'
import {
  sweep,
  SWEEP_DIRECTIONS,
  SWEEP_THEMES,
  type SweepDirection,
  type SweepScreen,
  sweepScreenSchema,
  type SweepTheme,
  sweepVariantSchema,
} from '../core/sweep'
import { DEFAULT_WAIT_TIMEOUT, timeoutField } from '../core/wait'
import { requireIosApp } from '../drivers/ios/display'
import { withRunner } from '../drivers/ios/runner'
import { iosSweepDriver } from '../drivers/ios/sweep'
import { MAX_TEXT_SCALE, MIN_TEXT_SCALE } from '../core/text-size'
import { selectDevice } from '../drivers/select'
import { requireAppOnDevice } from '../drivers/android/foreground'
import { readRtlPrefs } from '../drivers/android/rtl'
import { androidSweepDriver } from '../drivers/android/sweep'
import { requireAppJson } from '../expo/app-config'
import { isWebLink, routeOfLink, routeOfWebLink } from '../core/link'
import { browserOf } from '../core/web'
import { EXPO_GO, EXPO_GO_IOS, expoGoOf } from '../expo/expo-go'
import { DEFAULT_PORT, portField } from '../expo/metro'
import { expoProject } from '../expo/rtl'

const SWEEP_RULES = RULES.filter((rule) => rule !== 'mirrored')
const LIST = /^[a-z-]+(,[a-z-]+)*$/
/** The number of a link, an equals sign, and what the screen must show. */
const LINK_ENTRY = /^[1-9]\d*=[\s\S]+$/
const linkEntries = z
  .array(
    z
      .string()
      .regex(
        LINK_ENTRY,
        'Give the number of the link, an equals sign, and the element, for example 2=Stations.',
      ),
  )
  .optional()

/** The names of a comma list, each one of `all`, with no name twice. */
function listOf<T extends string>(
  text: string | undefined,
  all: readonly T[],
  what: string,
): T[] | undefined {
  if (text === undefined) return undefined
  const names = text.split(',')
  const unknown = names.filter(
    (name) => !(all as readonly string[]).includes(name),
  )
  if (unknown.length > 0) {
    throw new LoupeError(
      'invalid_input',
      `${unknown.map((name) => JSON.stringify(name)).join(', ')} isn't ${what}. Use: ${all.join(', ')}.`,
    )
  }
  return [...new Set(names as T[])]
}

/** The scales of a comma list, each once. */
function scalesOf(text: string | undefined): number[] | undefined {
  if (text === undefined) return undefined
  const scales = [...new Set(text.split(',').map(Number))]
  const outside = scales.filter(
    (scale) => scale < MIN_TEXT_SCALE || scale > MAX_TEXT_SCALE,
  )
  if (outside.length > 0) {
    throw new LoupeError(
      'invalid_input',
      `${outside.join(', ')} isn't a text size. Give a scale from ${MIN_TEXT_SCALE} to ${MAX_TEXT_SCALE}, where 1 is the default of the system.`,
    )
  }
  return scales
}

/** The element that each link must show, by the number of the link. */
function linkWaitsOf({
  url,
  waitText = [],
  waitLabel = [],
  waitId = [],
}: {
  url: readonly string[]
  waitText?: readonly string[]
  waitLabel?: readonly string[]
  waitId?: readonly string[]
}): Map<number, Selector> {
  const waits = new Map<number, Selector>()
  const entries = [
    ...waitText.map((entry) => ({ by: 'text', entry }) as const),
    ...waitLabel.map((entry) => ({ by: 'label', entry }) as const),
    ...waitId.map((entry) => ({ by: 'id', entry }) as const),
  ]
  for (const { by, entry } of entries) {
    const equals = entry.indexOf('=')
    const link = Number(entry.slice(0, equals))
    if (link > url.length) {
      throw new LoupeError(
        'invalid_input',
        `${JSON.stringify(entry)} names link ${link}, but the sweep has ${url.length === 1 ? '1 link' : `${url.length} links`}. The number is the place of the link in the list, from 1.`,
      )
    }
    if (waits.has(link)) {
      throw new LoupeError(
        'invalid_input',
        `Name one element for link ${link}: one of waitText, waitLabel and waitId.`,
      )
    }
    waits.set(link, { by, value: entry.slice(equals + 1) })
  }
  return waits
}

const warnedSchema = sweepScreenSchema.pick({
  number: true,
  url: true,
  route: true,
  variant: true,
  scrolled: true,
  reloaded: true,
  screenshot: true,
  warnings: true,
})

const failureSchema = sweepScreenSchema
  .pick({
    number: true,
    url: true,
    route: true,
    variant: true,
    scrolled: true,
    reloaded: true,
    screenshot: true,
    error: true,
    warnings: true,
  })
  .extend({
    rules: z.array(z.string()).describe('The rules that failed.'),
    findings: z
      .array(
        findingSchema.pick({ element: true, message: true }).extend({
          rule: z.enum(RULES).describe('The rule that the element breaks.'),
        }),
      )
      .describe(
        'Each finding of those rules: the element, and a message with the numbers in dp. The report also has the numbers by name.',
      ),
  })

/**
 * A failed screen in the result: its failed rules and their findings, or
 * its error. Its warnings say why when no finding does: the screen's own,
 * its check's (an empty screen), and those of each rule that didn't run.
 */
export function failureOf({
  number,
  url,
  route,
  variant,
  scrolled,
  reloaded,
  screenshot,
  check,
  error,
  warnings,
}: SweepScreen): z.infer<typeof failureSchema> {
  const failed = (check?.results ?? []).filter((result) => !result.passed)
  return {
    number,
    url,
    route,
    variant,
    scrolled,
    reloaded,
    screenshot,
    rules: failed.map((result) => result.rule),
    findings: failed.flatMap(({ rule, findings }) =>
      findings.map(({ element, message }) => ({ rule, element, message })),
    ),
    error,
    warnings: [
      ...warnings,
      ...(check?.warnings ?? []),
      ...failed
        .filter((result) => result.ran === false)
        .flatMap((result) => result.warnings ?? []),
    ],
  }
}

/** The line that names one screen in the text of the result. */
function whereOf({
  number,
  variant,
  scrolled,
  reloaded,
  url,
}: {
  number: number
  variant: string
  scrolled: boolean
  reloaded: boolean
  url: string
}): string {
  return `  ${number} ${variant}${scrolled ? ' scrolled' : ''}${reloaded ? ' after a restart' : ''} ${url}`
}

export const sweepCommand = defineCommand({
  name: 'sweep',
  summary:
    'Open each link in each orientation, theme, direction and text size, check each screen, and write a report, the screenshots and a contact sheet for each variant',
  details:
    "It takes the pages of a web build too: each page's probe shows the path of its link, and each screenshot holds the page only. [Check many screens](sweep.md) says how it waits for each screen.",
  input: z.object({
    url: z
      .array(
        z
          .string()
          .regex(
            /^[A-Za-z][A-Za-z0-9+.-]*:\S+$/,
            'A URL starts with a scheme, for example https: or exp:, and has no spaces.',
          ),
      )
      .min(1)
      .describe(
        'A link to open and check: a deep link or a web page. Give it once for each screen.',
      ),
    orientation: z
      .string()
      .regex(LIST, 'The orientations are a comma list.')
      .optional()
      .describe(
        `The orientations to check, as a comma list of ${ORIENTATIONS.join(', ')}. Left out: only the one that the device has, and loupe turns nothing.`,
      ),
    theme: z
      .string()
      .regex(LIST, 'The themes are a comma list.')
      .optional()
      .describe(
        `The themes to check, as a comma list of ${SWEEP_THEMES.join(', ')}. Left out: only the one that the device has, and loupe sets nothing.`,
      ),
    textSize: z
      .string()
      .regex(
        /^\d+(\.\d+)?(,\d+(\.\d+)?)*$/,
        'The text sizes are a comma list of numbers.',
      )
      .optional()
      .describe(
        `The text sizes to check, as a comma list of scales, where 1 is the default of the system: 1,2 checks each screen at the default size and at two times that size. From ${MIN_TEXT_SCALE} to ${MAX_TEXT_SCALE}. An iOS simulator takes the size of iOS that is the nearest. Left out: only the size that the device has, and loupe sets nothing.`,
      ),
    rules: z
      .string()
      .regex(LIST, 'The rules are a comma list.')
      .optional()
      .describe(
        `The rules to run on each screen, as a comma list. Each one by default: ${SWEEP_RULES.join(', ')}. A text that the screen cuts with a "…" gives a finding only when you name truncated here, else a warning in the report.`,
      ),
    out: z
      .string()
      .min(1)
      .default('loupe-sweep')
      .describe(
        'The folder for report.json, the screenshots (<variant>/<number>.png) and the contact sheets (<variant>.png). Files that are there are replaced.',
      ),
    scroll: z
      .boolean()
      .optional()
      .describe(
        'Also scroll each screen down once, by 60 % of its largest vertical scroll view, and check it again: <variant>/<number>-scrolled.png and <variant>-scrolled.png. Then loupe scrolls back to the top.',
      ),
    direction: z
      .string()
      .regex(LIST, 'The directions are a comma list.')
      .optional()
      .describe(
        `The layout directions to check, as a comma list of ${SWEEP_DIRECTIONS.join(', ')}. It needs app. For an app in Expo Go (app ${EXPO_GO}, or ${EXPO_GO_IOS} on iOS), loupe sets each one in app.json as expo-rtl does, opens the app again, and puts app.json back at the end. For another app, loupe sets React Native's forceRTL flag as rtl does, starts the app again, and removes the flag at the end; on Android that needs a debug build. Left out: only the direction that the app has.`,
      ),
    port: portField.describe(
      `The port of Metro on this machine, for direction: in Expo Go the port of npx expo start; for another app on Android, loupe gives it to the device with adb reverse when the app starts again. ${DEFAULT_PORT} by default.`,
    ),
    reloadEvery: z
      .number()
      .int()
      .min(1)
      .optional()
      .describe(
        "Stop the app before each N-th link that the sweep opens, over all the variants, so the link starts it again: stacked screens slow an app down. After a restart, loupe waits up to 120 s until the app's probe shows the route of the link, when the probe gives its route. Needs app. Left out: no restart.",
      ),
    waitText: linkEntries.describe(
      'The text that a link must show before its check, for a screen that shows a still skeleton while it loads: the number of the link in the list, from 1, an equals sign, and the whole text, for example "2=Stations". Give it once for each such link, and name one element for a link: a text, a label or an id. A screen that doesn\'t show it in waitTimeout fails with timeout, and gets no check. Left out: loupe waits for no element.',
    ),
    waitLabel: linkEntries.describe(
      'The same as waitText, with the accessibility label of the element (content-desc on Android), for example "2=Map".',
    ),
    waitId: linkEntries.describe(
      'The same as waitText, with the id of the element (the resource-id on Android, or the part after ":id/"), for example 2=station-list.',
    ),
    waitTimeout: timeoutField.describe(
      `How long each screen can take after its link opens, in ms: to show the route of the link when the app's probe gives its route, else to change, then to show the element of waitText, waitLabel or waitId, then to keep still. Each wait gets this time. ${DEFAULT_WAIT_TIMEOUT} by default.`,
    ),
    app: appField.describe(
      "The package of the app under test. Then only that app opens the links, and when a link's route doesn't come while the probe still shows the route from before the link, loupe stops the app and opens the link again. A real device needs it.",
    ),
    device: deviceField,
  }),
  output: z.object({
    out: z.string().describe('The folder with each file of the sweep.'),
    report: z
      .string()
      .describe(
        'report.json: each screen with its number, link, variant, the result of each rule with its numbers, and its screenshot.',
      ),
    passed: z.boolean().describe('True when every screen passed.'),
    screens: z.number().describe('Links × variants, and each scrolled screen.'),
    failed: z
      .number()
      .describe('How many screens failed: each one is in failures.'),
    variants: z
      .array(sweepVariantSchema)
      .describe(
        'Each orientation, theme and direction of the sweep, with its contact sheet.',
      ),
    failures: z
      .array(failureSchema)
      .describe(
        "The screens that failed, each with its findings or its error, and the warnings that say why when no finding does: the screen's, its check's (an empty screen), and those of a rule that didn't run. The report also has the screens that passed, and the warnings of each rule.",
      ),
    warned: z
      .array(warnedSchema)
      .describe(
        "The screens that passed with a warning about the screen itself, for example that it didn't change after its link: then its check can be of the screen before. The warnings of each rule are in the report.",
      ),
    warnings: z
      .array(z.string())
      .describe(
        "What can make the whole sweep wrong, not one screen: for example links whose route loupe couldn't confirm, or a setting that loupe couldn't put back at the end. Empty when there is none.",
      ),
  }),
  run: async (input, context) => {
    const rules = input.rules === undefined ? SWEEP_RULES : rulesOf(input.rules)
    if (rules.includes('mirrored')) {
      throw new LoupeError(
        'invalid_input',
        'A sweep checks each screen on its own, so it has no mirrored rule. Run check --mirror-of on a screen for that.',
      )
    }
    const orientations = listOf<Orientation>(
      input.orientation,
      ORIENTATIONS,
      'an orientation',
    )
    const themes = listOf<SweepTheme>(input.theme, SWEEP_THEMES, 'a theme')
    const textSizes = scalesOf(input.textSize)
    if (input.reloadEvery !== undefined && input.app === undefined) {
      throw new LoupeError(
        'invalid_input',
        'reloadEvery needs app: the app that loupe stops before each N-th link, its package on Android or its bundle id on iOS.',
      )
    }
    const directions = listOf<SweepDirection>(
      input.direction,
      SWEEP_DIRECTIONS,
      'a direction',
    )
    const waitFor = linkWaitsOf(input)
    const waitTimeout = input.waitTimeout ?? DEFAULT_WAIT_TIMEOUT
    const sweepInput = {
      urls: input.url,
      orientations,
      themes,
      textSizes,
      out: input.out,
      scroll: input.scroll,
      reloadEvery: input.reloadEvery,
      directions,
      // A web link to a browser (or with no app, on Android): the page's
      // probe reports the path of the link.
      routeOf: (url: string) =>
        isWebLink(url) &&
        (input.app === undefined || browserOf(input.app) !== undefined)
          ? routeOfWebLink(url)
          : routeOfLink(url),
      waitFor,
      routeTimeout: waitTimeout,
      restartLostLinks: input.app !== undefined,
    }
    const selected = await selectDevice(context, input.device)
    const port = input.port ?? DEFAULT_PORT
    // Before the first screen, so an app whose direction loupe can't set
    // fails at once, not after the screens of the first direction.
    if (directions && input.app === expoGoOf(selected.platform)) {
      const { projectRoot, dynamicConfigPath } = await expoProject(
        context,
        port,
      )
      await requireAppJson(projectRoot, 'on', dynamicConfigPath)
    } else if (directions) {
      if (!input.app) {
        throw new LoupeError(
          'invalid_input',
          'direction needs app: the package of the app, whose React Native forceRTL flag loupe sets as rtl does, or Expo Go.',
        )
      }
      if (selected.platform === 'android') {
        await readRtlPrefs(selected.target, input.app)
      }
    }
    const metro =
      input.app === expoGoOf(selected.platform) ? { context, port } : undefined
    let report
    if (selected.platform === 'ios') {
      const { target } = selected
      const app = requireIosApp(target, input.app)
      report = await withRunner(context, target, (runner) =>
        sweep(
          iosSweepDriver(
            context,
            runner,
            target,
            app,
            rules,
            { waitTimeout, failTruncated: input.rules !== undefined },
            metro,
          ),
          sweepInput,
          context,
        ),
      )
    } else {
      const { target } = selected
      requireAppOnDevice(target, input.app)
      report = await sweep(
        androidSweepDriver(
          target,
          input.app,
          rules,
          { waitTimeout, failTruncated: input.rules !== undefined },
          metro,
          port,
        ),
        sweepInput,
        context,
      )
    }

    const failures = report.screens
      .filter((screen) => !screen.passed)
      .map(failureOf)
    const warned = report.screens
      .filter((screen) => screen.passed && screen.warnings.length > 0)
      .map(
        ({
          number,
          url,
          route,
          variant,
          scrolled,
          reloaded,
          screenshot,
          warnings,
        }) => ({
          number,
          url,
          route,
          variant,
          scrolled,
          reloaded,
          screenshot,
          warnings,
        }),
      )
    return {
      out: report.out,
      report: path.join(report.out, 'report.json'),
      passed: report.passed,
      screens: report.screens.length,
      failed: failures.length,
      variants: report.variants,
      failures,
      warned,
      warnings: report.warnings,
    }
  },
  passed: (result) => result.passed,
  images: ({ variants }) =>
    variants.flatMap(({ sheet, scrolledSheet }) =>
      scrolledSheet ? [sheet, scrolledSheet] : [sheet],
    ),
  format: ({ report, screens, failed, variants, failures, warned, warnings }) =>
    [
      (failed === 0
        ? `${screens} screens, each one passed.`
        : `${failed} of ${screens} screens failed.`) +
        (warned.length > 0 ? ` ${warned.length} passed with a warning.` : ''),
      ...variants.map(
        (variant) =>
          `${variant.name}: ${variant.failed === 0 ? 'pass' : `${variant.failed} failed`}, contact sheet ${variant.sheet}${variant.scrolledSheet ? `, scrolled ${variant.scrolledSheet}` : ''}`,
      ),
      ...failures.flatMap(
        ({
          number,
          url,
          variant,
          scrolled,
          reloaded,
          rules,
          findings,
          error,
          warnings: own,
        }) => {
          const where = whereOf({ number, variant, scrolled, reloaded, url })
          const notes = own.map((warning) => `    warning: ${warning}`)
          if (error) {
            return [`${where}: ${error.code}: ${error.message}`, ...notes]
          }
          return [
            `${where}: ${rules.length > 0 ? rules.join(', ') : 'no pass'}`,
            ...findings.map(({ rule, message }) => `    ${rule}: ${message}`),
            ...notes,
          ]
        },
      ),
      ...warned.flatMap((screen) => [
        `${whereOf(screen)}: passed, with a warning`,
        ...screen.warnings.map((warning) => `    warning: ${warning}`),
      ]),
      `Report: ${report}`,
      ...warnings.map((warning) => `Warning: ${warning}`),
    ].join('\n'),
})
