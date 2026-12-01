import { describe, expect, it } from 'vitest'
import {
  CLI_APP,
  cliDump,
  cliEmulator,
  prefsOnDevice,
} from '../../testing/cli-app'
import { type FakeCall } from '../../testing/fake-exec'
import { recordedText } from '../../testing/fixtures'
import { selectAndroidDevice } from './devices'
import { androidSweepDriver } from './sweep'

const RN_TRUE = recordedText('api-30/cli/rtl/1-force-rtl.prefs.xml')
const TIMING = { waitTimeout: 1000, coldTimeout: 2000 }

const lineOf = (call: FakeCall) => call.args.join(' ')

describe('androidSweepDriver, a direction outside Expo Go', () => {
  it("sets React Native's flag while the app is stopped, and leaves the app in RTL", async () => {
    const device = prefsOnDevice()
    const { context, calls } = cliEmulator(
      36,
      [cliDump(36), cliDump(36, '/appstate', 'rtl')],
      {},
      device.handle,
    )
    const target = await selectAndroidDevice(context)
    const driver = androidSweepDriver(target, CLI_APP, [], TIMING, undefined)

    expect(await driver.setDirection('rtl')).toEqual({
      restarted: false,
      warnings: [],
    })
    expect(device.file()).toBe(RN_TRUE)
    // The app starts again on the route that its probe showed.
    expect(calls.map(lineOf)).toContainEqual(
      expect.stringContaining('loupeprobe://appstate'),
    )
  })

  it('removes the flag at the end, and starts the app on its last link', async () => {
    const device = prefsOnDevice(RN_TRUE)
    const { context, calls } = cliEmulator(
      30,
      [cliDump(30, '/slop', 'rtl'), cliDump(30, '/slop')],
      {},
      device.handle,
    )
    const target = await selectAndroidDevice(context)
    const driver = androidSweepDriver(target, CLI_APP, [], TIMING, undefined)
    await driver.open('loupeprobe://slop', { cold: false })

    const warnings = await driver.restore(
      { orientation: 'portrait', theme: 'light' },
      { orientation: false, theme: false, direction: true },
    )

    expect(warnings).toEqual([])
    expect(device.file()).toBeUndefined()
    expect(
      calls.map(lineOf).filter((line) => line.includes('loupeprobe://slop')),
    ).toHaveLength(2)
  })

  it('needs app', async () => {
    const { context } = cliEmulator(36, [cliDump(36)])
    const target = await selectAndroidDevice(context)
    const driver = androidSweepDriver(target, undefined, [], TIMING)

    await expect(driver.setDirection('rtl')).rejects.toMatchObject({
      code: 'invalid_input',
      message: expect.stringContaining('needs app'),
    })
  })
})
