import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import { runCommand } from '../core/run-command'
import { byCommand, fakeContext } from '../testing/fake-exec'
import { recorded } from '../testing/fixtures'
import { registry } from './index'

const temp = mkdtempSync(path.join(tmpdir(), 'loupe-runner-command-'))
afterAll(() => rmSync(temp, { recursive: true, force: true }))

const UDID = 'AAAAAAAA-0000-4000-8000-000000000001'
const SIMULATORS = {
  'xcrun simctl list --json': {
    stdout: JSON.stringify({
      runtimes: [{ identifier: 'ios-18', name: 'iOS 18.6', platform: 'iOS' }],
      devices: {
        'ios-18': [{ udid: UDID, name: 'iPhone 16 Pro', state: 'Booted' }],
      },
    }),
  },
  'adb devices -l': { stdout: 'List of devices attached\n\n' },
  'emulator -list-avds': { stdout: '' },
}

describe('runner', () => {
  it.each(['start', 'stop'] as const)(
    'changes nothing on an Android device, and says why (%s)',
    async (action) => {
      const { context } = fakeContext(
        byCommand({
          'adb devices -l': recorded('api-36/host/adb-devices-l.txt'),
          'adb -s emulator-5554 shell getprop': recorded(
            'api-36/device/getprop.txt',
          ),
        }),
      )

      const result = await runCommand(registry, 'runner', { action }, context)

      expect(result).toMatchObject({
        ok: true,
        data: {
          device: 'emulator-5554',
          action,
          runner: 'none',
          warnings: [
            expect.stringContaining('An Android device has no runner'),
          ],
        },
      })
    },
  )

  it('says that no runner ran when it stops a simulator with none', async () => {
    const { context } = fakeContext(
      byCommand(SIMULATORS),
      { LOUPE_STATE_DIR: path.join(temp, 'none') },
      'darwin',
    )

    const result = await runCommand(
      registry,
      'runner',
      { action: 'stop' },
      context,
    )

    expect(result).toMatchObject({
      ok: true,
      data: {
        device: UDID,
        action: 'stop',
        runner: 'none',
        stopped: false,
        warnings: [],
      },
    })
  })

  it('refuses an action that is neither start nor stop', async () => {
    const { context } = fakeContext(() => undefined)

    expect(
      await runCommand(registry, 'runner', { action: 'status' }, context),
    ).toMatchObject({ ok: false, error: { code: 'invalid_input' } })
  })
})
