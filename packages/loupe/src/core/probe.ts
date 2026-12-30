import { z } from 'zod'
import { describeInsets, insetsSchema } from './insets'
import { type Rect, round2, type Unit } from './units'

/**
 * The probe (`<LoupeProbe />` in `@rootnative/loupe-probe`) puts its report
 * in the accessibility label of one view: this prefix, then the report as
 * JSON. The two packages don't depend on each other, so the prefix and the
 * format number must stay the same as the probe's.
 */
export const PROBE_PREFIX = 'loupe:'
export const PROBE_FORMAT = 1

const frameSchema = z.object({
  x: z.number().describe('The left edge, from the left edge of the window.'),
  y: z.number().describe('The top edge, from the top edge of the window.'),
  width: z.number().describe('From the left edge to the right edge.'),
  height: z.number().describe('From the top edge to the bottom edge.'),
})

export const hitSlopSchema = z.object({
  id: z.string().optional().describe('The testID of the view.'),
  label: z.string().optional().describe('The accessibility label of the view.'),
  text: z
    .string()
    .optional()
    .describe('The text inside the view, joined with a space.'),
  slop: insetsSchema.describe('The hitSlop of each side, in dp (pt on iOS).'),
  frame: frameSchema
    .optional()
    .describe(
      "The view's frame in the app's window, in dp (pt on iOS; CSS px on a web page). Left out when the probe can't measure it, and by an older probe.",
    ),
})

export type HitSlop = z.infer<typeof hitSlopSchema>

export const turnedViewSchema = hitSlopSchema.omit({ slop: true })

export type TurnedView = z.infer<typeof turnedViewSchema>

export const pressableSchema = hitSlopSchema.omit({ slop: true })

export type PressableView = z.infer<typeof pressableSchema>

export const probeScrollSchema = z.object({
  frame: frameSchema.describe(
    "The scroll view's frame in the app's window, in dp.",
  ),
  last: z
    .array(
      z.object({
        id: z.string().optional().describe('The testID of the view.'),
        label: z
          .string()
          .optional()
          .describe('The accessibility label of the view.'),
        text: z.string().optional().describe('The text of the view.'),
        height: z.number().describe('The height of the view, in dp.'),
        below: z
          .number()
          .describe(
            'From the bottom of the view to the end of the content, in dp.',
          ),
      }),
    )
    .describe(
      'The lowest views in the content, the lowest one first, each by a name that no other view in it has.',
    ),
})

export type ProbeScroll = z.infer<typeof probeScrollSchema>

export const pageLinkSchema = z.object({
  label: z.string().optional().describe('The aria-label of the link.'),
  text: z
    .string()
    .optional()
    .describe('The text inside the link, joined with a space.'),
  width: z.number().describe('The width of its box.'),
  height: z.number().describe('The height of its box.'),
})

export type PageLink = z.infer<typeof pageLinkSchema>

export const probeReportSchema = z.object({
  insets: insetsSchema
    .optional()
    .describe(
      "The app's safe-area insets, in dp (pt on iOS). Left out when the probe has no SafeAreaProvider above it.",
    ),
  window: z
    .object({
      width: z.number().describe('From the left edge to the right edge.'),
      height: z.number().describe('From the top edge to the bottom edge.'),
    })
    .describe('The window size that the app gets, in dp (pt on iOS).'),
  scale: z.number().describe('Pixels per dp (pt on iOS), as the app sees it.'),
  direction: z.enum(['ltr', 'rtl']).describe('The layout direction.'),
  colorScheme: z
    .enum(['light', 'dark'])
    .optional()
    .describe(
      'The colour scheme that the app gets. Left out when React Native gives none.',
    ),
  route: z
    .string()
    .optional()
    .describe('The route that the app gives to the probe.'),
  hitSlops: z
    .array(hitSlopSchema)
    .optional()
    .describe(
      "The views of the app with a hitSlop, which the UI tree doesn't show. A text field in a pressable that takes the press for it counts too: its slop reaches to the edges of that pressable. Left out when the probe can't read them, and by an older probe.",
    ),
  origin: z
    .object({
      x: z.number().describe('From the left edge of the window.'),
      y: z.number().describe('From the top edge of the window.'),
    })
    .optional()
    .describe(
      "The probe's own place in the app's window, in the unit of each hitSlop's frame. Left out when the probe can't measure itself, and by an older probe.",
    ),
  hitSlopsCut: z
    .boolean()
    .optional()
    .describe(
      'True when hitSlops stopped at the limit of the probe, so a view with a hitSlop can be missing.',
    ),
  links: z
    .array(pageLinkSchema)
    .optional()
    .describe(
      "On a web page: each link whose box is larger than its text, with the size of its box in CSS px. Safari's tree gives a link the frame of its text. Left out of an app, and by an older probe.",
    ),
  linksCut: z
    .boolean()
    .optional()
    .describe(
      'True when links stopped at the limit of the probe, so a link can be missing.',
    ),
  seeThrough: z
    .boolean()
    .optional()
    .describe(
      'True when a stack of the app shows a see-through modal in front, such as transparentModal: the screen below it stays mounted. Left out otherwise, and by an older probe.',
    ),
  turned: z
    .array(turnedViewSchema)
    .optional()
    .describe(
      'Each view with a name in a turned view: one with a rotate, a skew or a matrix in its transform, which turns the views in it too. The UI tree gives each of them the box around it, which can be larger than the view. Left out when there is none, and by an older probe.',
    ),
  turnedCut: z
    .boolean()
    .optional()
    .describe(
      'True when turned stopped at the limit of the probe, so a view in a turned view can be missing.',
    ),
  pressables: z
    .array(pressableSchema)
    .optional()
    .describe(
      "On iOS: each view with a name that takes a press which the UI tree doesn't show, such as a tab, a radio button or a Pressable with no role. Empty when there is none. Left out on Android and on a web page, and by an older probe.",
    ),
  pressablesCut: z
    .boolean()
    .optional()
    .describe(
      'True when pressables stopped at the limit of the probe, so a view that takes a press can be missing.',
    ),
  scrolls: z
    .array(probeScrollSchema)
    .optional()
    .describe(
      'On Android: each vertical scroll view whose content is higher than it, with the lowest views in it. The Android tree gives no scroll position, so loupe takes from them if the view shows the end of its content. Left out when there is none, on iOS and on a web page, and by an older probe.',
    ),
})

export type ProbeReport = z.infer<typeof probeReportSchema>

/** A probe node on the screen: its label, and its frame in dp (pt on iOS). */
export interface ProbeNode {
  label: string
  frame: Rect
}

export interface ProbeReading {
  /** Left out when loupe can't read the report. */
  report?: ProbeReport
  /**
   * The frame of the probe node that loupe reads, in dp (pt on iOS). The
   * probe sits at the top-left of the view that holds it.
   */
  frame: Rect
  warnings: string[]
}

/**
 * The probe's views with each frame on the screen, in dp (pt on iOS).
 * The probe's node is at `origin` in the app's window, and loupe finds that
 * node on the screen, so each frame moves by the same step. `zoom` is dp
 * (pt) per unit of a frame: 1 in an app, the page's zoom on a web page.
 * With no origin, the frames stay out: loupe can't place them.
 */
function viewsOnScreen<View extends { frame?: Rect }>(
  views: readonly View[],
  corner: Rect,
  origin: ProbeReport['origin'],
  zoom: number,
): View[] {
  return views.map(
    ({ frame, ...view }) =>
      (frame && origin
        ? {
            ...view,
            frame: {
              x: corner.x + (frame.x - origin.x) * zoom,
              y: corner.y + (frame.y - origin.y) * zoom,
              width: frame.width * zoom,
              height: frame.height * zoom,
            },
          }
        : view) as View,
  )
}

/** The probe's hitSlops, with each frame on the screen (`viewsOnScreen`). */
export function hitSlopsOnScreen(
  probe: ProbeReading | undefined,
  zoom = 1,
): HitSlop[] | undefined {
  const report = probe?.report
  if (!probe || !report?.hitSlops) return undefined
  return viewsOnScreen(report.hitSlops, probe.frame, report.origin, zoom)
}

/** The probe's turned views, with each frame on the screen (`viewsOnScreen`). */
export function turnedOnScreen(
  probe: ProbeReading | undefined,
  zoom = 1,
): TurnedView[] | undefined {
  const report = probe?.report
  if (!probe || !report?.turned) return undefined
  return viewsOnScreen(report.turned, probe.frame, report.origin, zoom)
}

/** The probe's pressables, with each frame on the screen (`viewsOnScreen`). */
export function pressablesOnScreen(
  probe: ProbeReading | undefined,
): PressableView[] | undefined {
  const report = probe?.report
  if (!probe || !report?.pressables) return undefined
  return viewsOnScreen(report.pressables, probe.frame, report.origin, 1)
}

/** The probe's scroll views, with each frame on the screen (`viewsOnScreen`). */
export function scrollsOnScreen(
  probe: ProbeReading | undefined,
): ProbeScroll[] {
  const report = probe?.report
  if (!probe || !report?.scrolls || !report.origin) return []
  return viewsOnScreen(report.scrolls, probe.frame, report.origin, 1)
}

/** A route as the probe gives it: `settings/` and `/settings?tab=1` give `/settings`. */
export function normalRoute(route: string): string {
  const path = route.split(/[?#]/)[0] ?? ''
  return `/${path.replace(/^\/+|\/+$/g, '')}`
}

export function isProbeLabel(label: string | undefined): label is string {
  return label?.startsWith(PROBE_PREFIX) ?? false
}

function readLabel(label: string): ProbeReport | string {
  let value: unknown
  try {
    value = JSON.parse(label.slice(PROBE_PREFIX.length))
  } catch {
    return "The label of the app's probe isn't JSON, so loupe can't read the report."
  }

  const format: unknown =
    typeof value === 'object' && value !== null && 'v' in value
      ? value.v
      : undefined
  if (format !== PROBE_FORMAT) {
    return format === undefined
      ? "The report of the app's probe has no format number, so loupe can't read it."
      : `The app's probe sends report format ${JSON.stringify(format)}, but this loupe reads only format ${PROBE_FORMAT}. Update loupe and the probe to their latest releases.`
  }

  const result = probeReportSchema.safeParse(value)
  if (!result.success) {
    const issues = result.error.issues
      .map((issue) => `${issue.path.join('.') || 'report'}: ${issue.message}`)
      .join('; ')
    return `loupe can't read the report of the app's probe. ${issues}`
  }
  return result.data
}

/**
 * Reads the probe nodes on the screen, given in tree order. With more than
 * one, the last: the top screen. An app renders a second probe in the
 * screen of a native modal, because on iOS the modal hides the views under
 * it from the tree; on Android both show. A warning comes only when the
 * probes show different routes. Undefined when the screen has no probe.
 */
export function readProbe(
  nodes: readonly ProbeNode[],
): ProbeReading | undefined {
  const top = nodes.at(-1)
  if (top === undefined) return undefined

  const warnings: string[] = []
  const reports = nodes.map(({ label }) => readLabel(label))
  const routes = new Set(
    reports.map((each) => (typeof each === 'string' ? undefined : each.route)),
  )
  if (routes.size > 1) {
    warnings.push(
      `The screen shows ${nodes.length} probes with different routes, so loupe reads the last, the top one. Render <LoupeProbe /> once near the root, and once more only in the screen of a native modal.`,
    )
  }
  const report = reports.at(-1)
  return typeof report === 'string'
    ? { frame: top.frame, warnings: [...warnings, report] }
    : { report, frame: top.frame, warnings }
}

/** One line for a person, with dp (pt on iOS) rounded to 2 places. */
export function describeProbe(report: ProbeReport, unit: Unit = 'dp'): string {
  const { insets, window, direction, colorScheme, route } = report
  const parts = [
    route === undefined ? undefined : `route ${JSON.stringify(route)}`,
    direction,
    colorScheme,
    `window ${round2(window.width)} × ${round2(window.height)} ${unit}`,
    insets ? `safe area ${describeInsets(insets, unit)}` : 'no safe area',
  ]
  return `Probe: ${parts.filter(Boolean).join(', ')}`
}
