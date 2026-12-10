import { describe, expect, it } from 'vitest'
import { runCommand } from '../core/run-command'
import { type FakeCall, fakeContext } from '../testing/fake-exec'
import { ADB, CLI_APP, cliDump, cliEmulator } from '../testing/cli-app'
import { expoDump, expoEmulator, focusOn, opensOf } from '../testing/expo-go'
import { recorded } from '../testing/fixtures'
import { registry } from './index'

const APP = CLI_APP
const MAIN = `${APP}/${APP}.MainActivity`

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

  it("takes a start past Android's wait as started, and waits for the app", async () => {
    // Modelled on what am start prints after Android's wait ran out (LT68).
    const late = (call: FakeCall) =>
      call.args.includes('am') && call.args.includes('start')
        ? {
            stdout: `Starting: Intent { }\nStatus: timeout\nLaunchState: UNKNOWN (0)\nActivity: ${MAIN}\nWaitTime: 10013\nComplete\n`,
          }
        : undefined
    const { context } = cliEmulator(36, [cliDump(36)], {}, late)

    const result = await runCommand(registry, 'reload', { app: APP }, context)

    expect(result).toMatchObject({
      ok: true,
      data: {
        launchState: undefined,
        route: '/appstate',
        probe: true,
        warnings: [],
      },
    })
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
