import { z } from 'zod'
import { defineCommand } from '../core/command'
import { deviceField } from '../core/device'
import { selectDevice } from '../drivers/select'
import {
  DEFAULT_BUNDLE_TIMEOUT,
  DEFAULT_PORT,
  METRO_START_MS,
  portField,
  warmMetro,
} from '../expo/metro'

export const warmCommand = defineCommand({
  name: 'warm',
  summary:
    "Ask Metro for the app's bundle of one platform, so that the first start is fast, and give the hash of the bundle",
  details:
    "The hash is the SHA-256 of the bundle: the same hash after an edit means that Metro didn't see the edit. With an Expo manifest (`npx expo start`), loupe takes the launch bundle that the manifest names. With none (`npx react-native start`), it takes the bundle of `--entry`.",
  readOnly: true,
  input: z.object({
    platform: z
      .enum(['android', 'ios'])
      .optional()
      .describe(
        'The platform of the bundle. By default the platform of the device: the only one that runs, or device.',
      ),
    entry: z
      .string()
      .regex(
        /^[\w./-]+$/,
        'An entry has only letters, digits, "_", ".", "/" and "-".',
      )
      .optional()
      .describe(
        "The entry of the bundle when Metro gives no Expo manifest, with no extension: index by default, as the React Native template's index.js.",
      ),
    port: portField.describe(
      `The port of Metro on this machine: of npx expo start, or of npx react-native start. ${DEFAULT_PORT} by default.`,
    ),
    timeout: z
      .number()
      .int()
      .min(1000)
      .max(600_000)
      .optional()
      .describe(
        `How long to wait at most, in ms, for Metro to answer (${METRO_START_MS / 1000} s at most, for a Metro that is starting), then for the manifest, then for the bundle. ${DEFAULT_BUNDLE_TIMEOUT} by default: a cold bundle of a large app can take minutes.`,
      ),
    device: deviceField,
  }),
  output: z.object({
    server: z.string().describe('The Metro server that loupe asked.'),
    platform: z
      .enum(['android', 'ios'])
      .describe('The platform of the bundle that loupe warmed.'),
    expo: z
      .boolean()
      .describe(
        'True when Metro gives an Expo manifest (the dev server of the Expo CLI). Then loupe warmed the launch bundle that the manifest names.',
      ),
    app: z
      .object({
        name: z.string().optional().describe("The app's name."),
        slug: z.string().optional().describe("The app's slug."),
        sdkVersion: z
          .string()
          .optional()
          .describe('The Expo SDK of the app, for example 58.0.0.'),
      })
      .optional()
      .describe('The app of the Expo manifest. Left out with no manifest.'),
    projectRoot: z
      .string()
      .optional()
      .describe(
        'The folder of the app on this machine, as the manifest gives it.',
      ),
    bundle: z
      .object({
        path: z.string().describe('The path and query of the bundle on Metro.'),
        ms: z
          .number()
          .describe(
            'How long the bundle took, in ms: seconds when cold, under a second when warm.',
          ),
        bytes: z.number().describe('The size of the bundle, in bytes.'),
        sha256: z
          .string()
          .describe(
            "The SHA-256 of the bundle. After an edit of the app's code, the same hash means that Metro didn't see the edit.",
          ),
      })
      .describe('The bundle that loupe asked Metro for.'),
  }),
  run: async (
    {
      platform,
      entry = 'index',
      port = DEFAULT_PORT,
      timeout = DEFAULT_BUNDLE_TIMEOUT,
      device,
    },
    context,
  ) =>
    warmMetro(context, {
      port,
      timeout,
      entry,
      // The device gives only its platform here: `warm` asks Metro alone,
      // so the call is no use of the device.
      platform:
        platform ??
        (await selectDevice({ ...context, deviceUsed: undefined }, device))
          .platform,
    }),
  format: ({ server, platform, app, bundle }) =>
    [
      `Metro at ${server}: ${app ? (app.name ?? app.slug ?? 'the app') : 'the app'}`,
      ...(app?.sdkVersion ? [` (SDK ${app.sdkVersion})`] : []),
      `. The ${platform} bundle: ${(bundle.bytes / 1_000_000).toFixed(2)} MB in ${bundle.ms} ms, sha256 ${bundle.sha256.slice(0, 12)}.`,
    ].join(''),
})
