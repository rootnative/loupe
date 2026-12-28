import { describe, expect, it } from 'vitest'
import {
  CLI_APP,
  cliDump,
  cliEmulator,
  prefsOnDevice,
} from '../../testing/cli-app'
import { type FakeCall } from '../../testing/fake-exec'
import { recorded, recordedText } from '../../testing/fixtures'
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

/** The rotation settings of the emulator, as `wm` and `settings` change them. */
function rotatingDevice(level: 30 | 36, autoRotate: '0' | '1' | 'null') {
  const state = { rotation: 0, autoRotate: autoRotate as string }
  const handle = (call: FakeCall) => {
    const line = call.args.slice(2).join(' ')
    if (line === 'shell dumpsys window displays') {
      return recorded(
        `api-${level}/none/rotation-${state.rotation}/settings/dumpsys-window-displays.txt`,
      )
    }
    const lock = /^shell wm user-rotation lock (\d)$/.exec(line)
    if (lock) {
      // Android 11 has no such command, and answers with an error.
      if (level === 30) {
        return recorded('api-30/none/rotation-1/user-rotation-lock.txt')
      }
      state.rotation = Number(lock[1])
      state.autoRotate = '0'
      return {}
    }
    const put = /^shell settings put system (\w+) (\d)$/.exec(line)
    if (put) {
      if (put[1] === 'user_rotation') state.rotation = Number(put[2])
      else state.autoRotate = put[2] ?? ''
      return {}
    }
    if (line === 'shell settings get system accelerometer_rotation') {
      return { stdout: `${state.autoRotate}\n` }
    }
    return undefined
  }
  return { state, handle }
}

describe.each([30, 36] as const)(
  'androidSweepDriver, auto-rotate on API %i',
  (level) => {
    const start = { orientation: 'portrait', theme: 'light' } as const
    const turned = { orientation: true, theme: false, direction: false }

    async function sweeping(autoRotate: '0' | '1' | 'null') {
      const device = rotatingDevice(level, autoRotate)
      const { context, calls } = cliEmulator(level, [], {}, device.handle)
      const driver = androidSweepDriver(
        await selectAndroidDevice(context),
        undefined,
        [],
        TIMING,
      )
      return { driver, state: device.state, calls }
    }

    it('turns it on again at the end, after the last turn', async () => {
      const { driver, state } = await sweeping('1')
      await driver.rotate('landscape-left')
      expect(state).toEqual({ rotation: 1, autoRotate: '0' })
      await driver.rotate('portrait')
      await driver.rotate('landscape-left')

      expect(await driver.restore(start, turned)).toEqual([])
      expect(state).toEqual({ rotation: 0, autoRotate: '1' })
    })

    it.each(['0', 'null'] as const)(
      'leaves it off when it was off before (%s)',
      async (before) => {
        const { driver, state } = await sweeping(before)
        await driver.rotate('landscape-left')

        expect(await driver.restore(start, turned)).toEqual([])
        expect(state).toEqual({ rotation: 0, autoRotate: '0' })
      },
    )

    it('writes nothing when the screen has the orientation already', async () => {
      const { driver, state, calls } = await sweeping('1')
      await driver.rotate('portrait')

      expect(await driver.restore(start, turned)).toEqual([])
      expect(state.autoRotate).toBe('1')
      expect(
        calls.map(lineOf).filter((line) => line.includes(' settings ')),
      ).toEqual([])
    })
  },
)
