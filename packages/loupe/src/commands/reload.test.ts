import { describe, expect, it } from 'vitest'
import { runCommand } from '../core/run-command'
import {
  byCommand,
  type FakeCall,
  type FakeRun,
  fakeContext,
} from '../testing/fake-exec'
import { expoDump, expoEmulator, focusOn, opensOf } from '../testing/expo-go'
import { recorded, recordedText } from '../testing/fixtures'
import { pngHeader } from '../testing/png'
import { registry } from './index'

const ADB = 'adb -s emulator-5554'
const APP = 'com.probeappcli'
const MAIN = `${APP}/${APP}.MainActivity`

/**
 * Round 10's dump of the probe app on /appstate in Expo Go, as the probe
 * app CLI shows it: its package, and the probe on `route`.
 */
function cliDump(level: 30 | 36, route = '/appstate'): FakeRun {
  return {
    stdout: recordedText(`api-${level}/expo/open/shown.ui-tty.txt`)
      .replaceAll('host.exp.exponent', APP)
      .replace('"route":"/appstate"', `"route":"${route}"`),
  }
}

/**
 * An emulator with the probe app CLI in front, and round 12's output of
 * the app: its package dump, its launcher activity, and a cold start for
 * each `am start`. Each force-stop succeeds, and `pidof` finds no process
 * after it.
 */
function cliEmulator(
  level: 30 | 36,
  dumps: readonly FakeRun[],
  runs: Readonly<Record<string, FakeRun | readonly FakeRun[]>> = {},
) {
  const table = byCommand({
    'adb devices -l': recorded(`api-${level}/host/adb-devices-l.txt`),
    [`${ADB} shell getprop`]: recorded(`api-${level}/device/getprop.txt`),
    [`${ADB} shell dumpsys package ${APP}`]: recorded(
      `api-${level}/cli/device/dumpsys-package.txt`,
    ),
    [`${ADB} shell cmd package resolve-activity --brief ${APP}`]: recorded(
      `api-${level}/cli/device/resolve-activity.txt`,
    ),
    [`${ADB} reverse tcp:8081 tcp:8081`]: {},
    [`${ADB} shell dumpsys window displays`]: focusOn(level, MAIN),
    [`${ADB} exec-out uiautomator dump /dev/tty`]: dumps,
    [`${ADB} exec-out screencap -p`]: { stdout: pngHeader(1080, 2400) },
    [`${ADB} shell pidof ${APP}`]: { code: 1 },
    ...runs,
  })
  return fakeContext((call) => {
    if (call.args.includes('force-stop')) return {}
    if (call.args.includes('am') && call.args.includes('start')) {
      return recorded(`api-${level}/cli/start/am-start-1.txt`)
    }
    return table(call)
  })
}

const lineOf = (call: FakeCall) => call.args.join(' ')
const dataOf = (result: unknown) =>
  (result as { data: { link?: string; warnings: string[] } }).data
const indexOf = (calls: readonly FakeCall[], words: string) =>
  calls.findIndex((call) => lineOf(call).includes(words))

describe('reload', () => {
  it.each([30, 36] as const)(
    "stops the app and opens the probe's route with the app's own scheme (API %i)",
    async (level) => {
      const { context, calls } = cliEmulator(level, [cliDump(level)])

      const result = await runCommand(registry, 'reload', { app: APP }, context)

      expect(result).toMatchObject({
        ok: true,
        data: {
          app: APP,
          link: 'loupeprobe://appstate',
          launchState: 'cold',
          route: '/appstate',
          direction: 'ltr',
          probe: true,
          warnings: [],
        },
      })
      const schemes = indexOf(calls, `dumpsys package ${APP}`)
      const reverse = indexOf(calls, 'reverse tcp:8081 tcp:8081')
      const stop = indexOf(calls, `am force-stop ${APP}`)
      const gone = indexOf(calls, `pidof ${APP}`)
      const open = indexOf(calls, 'loupeprobe://appstate')
      expect(schemes).toBeGreaterThan(-1)
      expect(reverse).toBeGreaterThan(schemes)
      expect(stop).toBeGreaterThan(reverse)
      expect(gone).toBeGreaterThan(stop)
      expect(open).toBeGreaterThan(gone)
      expect(lineOf(calls[open] as FakeCall)).toContain(`-p ${APP}`)
    },
  )

  it('opens the route of the input, and waits until the probe shows it', async () => {
    const { context, calls } = cliEmulator(36, [
      cliDump(36),
      cliDump(36),
      cliDump(36, '/slop'),
    ])

    const result = await runCommand(
      registry,
      'reload',
      { app: APP, route: '/slop' },
      context,
    )

    expect(result).toMatchObject({
      ok: true,
      data: { link: 'loupeprobe://slop', route: '/slop' },
    })
    expect(opensOf(calls)).toHaveLength(1)
  })

  it('opens the link of the input as it is, with no read of the schemes', async () => {
    const link = 'loupeprobe://inset/defect?x=1'
    const { context, calls } = cliEmulator(36, [cliDump(36, '/inset/defect')])

    const result = await runCommand(
      registry,
      'reload',
      { app: APP, link },
      context,
    )

    expect(result).toMatchObject({
      ok: true,
      data: { link, route: '/inset/defect' },
    })
    expect(indexOf(calls, `dumpsys package ${APP}`)).toBe(-1)
  })

  it('starts the app from its launcher when it was not in front', async () => {
    const { context, calls } = cliEmulator(36, [cliDump(36, '/')], {
      [`${ADB} shell dumpsys window displays`]: [
        focusOn(36, 'com.android.settings/com.android.settings.Settings'),
        focusOn(36, MAIN),
      ],
    })

    const result = await runCommand(registry, 'reload', { app: APP }, context)

    expect(result).toMatchObject({
      ok: true,
      data: { route: '/', probe: true, warnings: [] },
    })
    expect(dataOf(result).link).toBeUndefined()
    const launcher = indexOf(calls, `resolve-activity --brief ${APP}`)
    const start = indexOf(calls, 'am start -W -n com.probeappcli/.MainActivity')
    expect(launcher).toBeGreaterThan(indexOf(calls, `am force-stop ${APP}`))
    expect(start).toBeGreaterThan(launcher)
  })

  it('starts the app from its launcher, with a warning, when it has no scheme', async () => {
    const { context, calls } = cliEmulator(30, [cliDump(30)], {
      [`${ADB} shell dumpsys package ${APP}`]: { stdout: '' },
    })

    const result = await runCommand(registry, 'reload', { app: APP }, context)

    expect(result).toMatchObject({ ok: true, data: { route: '/appstate' } })
    expect(dataOf(result).warnings).toEqual([
      expect.stringContaining('has no link scheme'),
    ])
    expect(indexOf(calls, 'am start -W -n')).toBeGreaterThan(-1)
  })

  it('gives timeout when the probe never shows the route', async () => {
    const { context } = cliEmulator(36, [cliDump(36)])

    const result = await runCommand(
      registry,
      'reload',
      { app: APP, route: '/slop', timeout: 1000 },
      context,
    )

    expect(result).toMatchObject({
      ok: false,
      error: {
        code: 'timeout',
        message: expect.stringContaining('showed /appstate, not /slop'),
      },
    })
  })

  it('takes a route or a link, not both, and no link for Expo Go', async () => {
    const { context } = fakeContext(() => ({}))

    expect(
      await runCommand(
        registry,
        'reload',
        { app: APP, route: '/a', link: 'loupeprobe://b' },
        context,
      ),
    ).toMatchObject({ ok: false, error: { code: 'invalid_input' } })
    expect(
      await runCommand(
        registry,
        'reload',
        { app: 'host.exp.exponent', link: 'exp://127.0.0.1:8081' },
        context,
      ),
    ).toMatchObject({ ok: false, error: { code: 'invalid_input' } })
  })

  it('does what expo-reload does for Expo Go', async () => {
    const { context } = expoEmulator(
      30,
      [expoDump(30, 'open/shown.ui-tty.txt')],
      {},
      recorded('api-30/extra/am-start-https.txt'),
    )

    const result = await runCommand(
      registry,
      'reload',
      { app: 'host.exp.exponent' },
      context,
    )

    expect(result).toMatchObject({
      ok: true,
      data: {
        app: 'host.exp.exponent',
        link: 'exp://127.0.0.1:8081/--/appstate',
        expoGo: '58.0.6',
        route: '/appstate',
        probe: true,
      },
    })
  })
})
