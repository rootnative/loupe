import { z } from 'zod'
import { LoupeError } from './errors'
import { describeReloaded, type Reloaded, reloadedSchema } from './reload'

export const RTL_MODES = ['on', 'off'] as const
export type RtlSwitch = (typeof RTL_MODES)[number]

/** The output of `rtl`. */
export const rtlResultSchema = reloadedSchema.extend({
  rtl: z.enum(RTL_MODES).describe('on or off, as in the input.'),
  changed: z
    .boolean()
    .describe(
      "True when loupe changed what holds the app's direction: React Native's forceRTL flag, or app.json in Expo Go.",
    ),
  setting: z
    .string()
    .describe(
      "What holds the app's direction: React Native's forceRTL flag in the app's shared preferences (Android) or defaults (iOS), or the app.json of the app in Expo Go.",
    ),
  starts: z
    .number()
    .describe(
      'How many times loupe started the app: 2 when the first start set the flag back.',
    ),
})

export type RtlResult = z.infer<typeof rtlResultSchema>

export interface InDirection {
  shown: Reloaded
  changed: boolean
  starts: number
}

/**
 * Sets the app's direction with `write` while the app is stopped, through
 * `reload`, and checks it with the probe. A first start can set the flag
 * back: expo-localization writes its default once after an install. So
 * when the probe shows the other direction, loupe writes and starts the app
 * once more. RTL that still doesn't show gives `unsupported`; RTL that
 * stays after off gives a warning, as the device language can be RTL.
 */
export async function restartInDirection(
  app: string,
  rtl: RtlSwitch,
  reload: (beforeStart: () => Promise<void>) => Promise<Reloaded>,
  write: () => Promise<boolean>,
): Promise<InDirection> {
  let changed = false
  const writeFlag = async () => {
    if (await write()) changed = true
  }
  const want = rtl === 'on' ? 'rtl' : 'ltr'
  let shown = await reload(writeFlag)
  let starts = 1
  if (shown.probe && shown.direction !== want) {
    shown = await reload(writeFlag)
    starts = 2
  }
  const warnings = [...shown.warnings]
  if (!shown.probe) {
    warnings.push(
      "The app has no probe, so loupe didn't see the direction on the screen.",
    )
  } else if (shown.direction !== want) {
    if (rtl === 'on') {
      throw new LoupeError(
        'unsupported',
        `${app} still shows LTR after loupe set React Native's forceRTL flag and started the app twice, so the app sets its direction itself: an Expo config with forcesRTL (expo-localization), android:supportsRtl="false" in its Android manifest, or a forceRTL call in its code. Run rtl off to remove loupe's flag.`,
      )
    }
    warnings.push(
      `${app} still shows RTL with no forceRTL flag: the device language is RTL, or the app forces RTL itself.`,
    )
  }
  return { shown: { ...shown, warnings }, changed, starts }
}

/** The text of `rtl`. */
export function describeRtl({
  rtl,
  changed,
  setting,
  starts,
  ...reloaded
}: RtlResult): string {
  return [
    `RTL ${rtl}: loupe ${changed ? 'changed' : "didn't change"} ${setting}${starts > 1 ? ', and started the app twice: the first start set the flag back' : ''}.`,
    describeReloaded(reloaded),
  ].join('\n')
}
