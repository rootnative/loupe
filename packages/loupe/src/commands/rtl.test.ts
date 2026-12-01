import { describe, expect, it } from 'vitest'
import { runCommand } from '../core/run-command'
import {
  CLI_APP,
  cliDump,
  cliEmulator,
  prefsOnDevice,
} from '../testing/cli-app'
import { type FakeCall, fakeContext } from '../testing/fake-exec'
import { recordedText } from '../testing/fixtures'
import { registry } from './index'

const RN_TRUE = recordedText('api-30/cli/rtl/1-force-rtl.prefs.xml')

const lineOf = (call: FakeCall) => call.args.join(' ')
const indexOf = (calls: readonly FakeCall[], words: string) =>
  calls.findIndex((call) => lineOf(call).includes(words))

describe('rtl', () => {
  it.each([30, 36] as const)(
    "sets React Native's flag while the app is stopped, and starts it in RTL (API %i)",
    async (level) => {
      const device = prefsOnDevice()
      const { context, calls } = cliEmulator(
        level,
        [cliDump(level), cliDump(level, '/appstate', 'rtl')],
        {},
        device.handle,
      )

      const result = await runCommand(
        registry,
        'rtl',
        { rtl: 'on', app: CLI_APP },
        context,
      )

      expect(result).toMatchObject({
        ok: true,
        data: {
          rtl: 'on',
          changed: true,
          starts: 1,
          link: 'loupeprobe://appstate',
          route: '/appstate',
          direction: 'rtl',
          warnings: [],
        },
      })
      expect(device.file()).toBe(RN_TRUE)
      const stop = indexOf(calls, `am force-stop ${CLI_APP}`)
      const write = indexOf(calls, 'printf')
      const start = indexOf(calls, 'loupeprobe://appstate')
      expect(write).toBeGreaterThan(stop)
      expect(start).toBeGreaterThan(write)
    },
  )

  it('writes and starts once more when the first start set the flag back', async () => {
    const device = prefsOnDevice()
    const { context } = cliEmulator(
      36,
      [cliDump(36), cliDump(36), cliDump(36), cliDump(36, '/appstate', 'rtl')],
      {},
      device.handle,
    )

    const result = await runCommand(
      registry,
      'rtl',
      { rtl: 'on', app: CLI_APP },
      context,
    )

    expect(result).toMatchObject({
      ok: true,
      data: { starts: 2, direction: 'rtl' },
    })
  })

  it('gives unsupported when the app stays in LTR', async () => {
    const { context } = cliEmulator(
      36,
      [cliDump(36)],
      {},
      prefsOnDevice().handle,
    )

    const result = await runCommand(
      registry,
      'rtl',
      { rtl: 'on', app: CLI_APP },
      context,
    )

    expect(result).toMatchObject({
      ok: false,
      error: {
        code: 'unsupported',
        message: expect.stringContaining('rtl off'),
      },
    })
  })

  it('removes the flag for off, and starts the app in LTR', async () => {
    const device = prefsOnDevice(RN_TRUE)
    const { context } = cliEmulator(
      30,
      [cliDump(30, '/appstate', 'rtl'), cliDump(30)],
      {},
      device.handle,
    )

    const result = await runCommand(
      registry,
      'rtl',
      { rtl: 'off', app: CLI_APP },
      context,
    )

    expect(result).toMatchObject({
      ok: true,
      data: { rtl: 'off', changed: true, direction: 'ltr' },
    })
    expect(device.file()).toBeUndefined()
  })

  it('gives unsupported for a release build, before it stops the app', async () => {
    const { context, calls } = cliEmulator(
      36,
      [cliDump(36)],
      {},
      prefsOnDevice(undefined, { notDebuggable: true }).handle,
    )

    const result = await runCommand(
      registry,
      'rtl',
      { rtl: 'on', app: CLI_APP },
      context,
    )

    expect(result).toMatchObject({
      ok: false,
      error: { code: 'unsupported' },
    })
    expect(indexOf(calls, 'force-stop')).toBe(-1)
  })

  it('takes a route or a link, not both, and no link for Expo Go', async () => {
    const { context } = fakeContext(() => ({}))
    for (const input of [
      { rtl: 'on', app: CLI_APP, route: '/a', link: 'loupeprobe://b' },
      { rtl: 'on', app: 'host.exp.Exponent', link: 'exp://127.0.0.1:8081' },
    ]) {
      expect(await runCommand(registry, 'rtl', input, context)).toMatchObject({
        ok: false,
        error: { code: 'invalid_input' },
      })
    }
  })
})
