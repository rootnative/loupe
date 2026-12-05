import { describe, expect, it } from 'vitest'
import { LoupeError } from '../../core/errors'
import { fakeContext } from '../../testing/fake-exec'
import { createAdb } from './adb'

describe('createAdb', () => {
  it('runs a command on no device in particular', async () => {
    const { context, calls } = fakeContext(() => ({ stdout: '' }))

    await createAdb(context).run(['devices', '-l'])

    expect(calls.map((call) => call.args)).toEqual([['devices', '-l']])
  })

  it('puts the serial before each command for one device', async () => {
    const { context, calls } = fakeContext(() => ({ stdout: '34\n' }))
    const device = createAdb(context).forDevice('emulator-5554')

    expect(
      await device.text(['shell', 'getprop', 'ro.build.version.sdk']),
    ).toBe('34\n')
    await device.run(['exec-out', 'screencap', '-p'], { timeout: 5000 })

    expect(calls).toEqual([
      {
        file: 'adb',
        args: [
          '-s',
          'emulator-5554',
          'shell',
          'getprop',
          'ro.build.version.sdk',
        ],
      },
      {
        file: 'adb',
        args: ['-s', 'emulator-5554', 'exec-out', 'screencap', '-p'],
        options: { timeout: 5000 },
      },
    ])
  })

  describe('when adb times out', () => {
    const timedOut = () => {
      throw new LoupeError('timeout', "adb didn't finish in 30 s.")
    }

    it("names a hung server and the way out for a call to adb's server", async () => {
      for (const [env, port, other] of [
        [{}, '5037', '5038'],
        [{ ANDROID_ADB_SERVER_PORT: '5038' }, '5038', '5039'],
      ] as const) {
        const { context } = fakeContext(timedOut, env)

        await expect(
          createAdb(context).run(['devices', '-l']),
        ).rejects.toMatchObject({
          code: 'timeout',
          message: expect.stringMatching(
            new RegExp(
              `^adb didn't finish in 30 s\\. The adb server on port ${port} can hang.*"lsof -ti tcp:${port}".*ANDROID_ADB_SERVER_PORT=${other} adb start-server`,
            ),
          ),
        })
      }
    })

    it('keeps the message of a call for one device: a busy device is slow too', async () => {
      const { context } = fakeContext(timedOut)

      await expect(
        createAdb(context)
          .forDevice('emulator-5554')
          .run(['shell', 'uiautomator', 'dump']),
      ).rejects.toMatchObject({
        code: 'timeout',
        message: "adb didn't finish in 30 s.",
      })
    })
  })
})
