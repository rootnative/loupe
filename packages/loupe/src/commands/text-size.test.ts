import { describe, expect, it } from 'vitest'
import { runCommand } from '../core/run-command'
import { nearestIosTextSize, scaleOfIosTextSize } from '../core/text-size'
import { byCommand, fakeContext } from '../testing/fake-exec'
import { recorded } from '../testing/fixtures'
import { registry } from './index'

const UDID = 'AAAAAAAA-0000-4000-8000-000000000001'
const SIZE = `xcrun simctl ui ${UDID} content_size`
const SIMULATOR = {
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
const EMULATOR = {
  'adb devices -l': recorded('api-36/host/adb-devices-l.txt'),
  'adb -s emulator-5554 shell getprop': recorded('api-36/device/getprop.txt'),
}
const FONT_SCALE = 'adb -s emulator-5554 shell settings get system font_scale'

describe('the text sizes of iOS', () => {
  it('gives the size whose scale is the nearest', () => {
    expect(nearestIosTextSize(1)).toBe('large')
    expect(nearestIosTextSize(2)).toBe('accessibility-large')
    expect(nearestIosTextSize(0.5)).toBe('extra-small')
    expect(nearestIosTextSize(3.2)).toBe(
      'accessibility-extra-extra-extra-large',
    )
  })

  it('gives the scale of a name, and none for a name it has not', () => {
    expect(scaleOfIosTextSize('accessibility-large')).toBe(1.94)
    expect(scaleOfIosTextSize('huge')).toBeUndefined()
  })
})

describe('text-size on an iOS simulator', () => {
  it('reads the size, and changes nothing', async () => {
    const { context, calls } = fakeContext(
      byCommand({ ...SIMULATOR, [SIZE]: { stdout: 'large\n' } }),
      {},
      'darwin',
    )

    const result = await runCommand(registry, 'text-size', {}, context)

    expect(result).toEqual({
      ok: true,
      command: 'text-size',
      data: { scale: 1, setting: 'large' },
    })
    expect(
      calls.filter(({ args }) => args.includes('content_size')),
    ).toHaveLength(1)
  })

  it('sets the nearest size, and gives the size before', async () => {
    const { context, calls } = fakeContext(
      byCommand({
        ...SIMULATOR,
        [SIZE]: [{ stdout: 'large\n' }, { stdout: 'accessibility-large\n' }],
        [`${SIZE} accessibility-large`]: {},
      }),
      {},
      'darwin',
    )

    const result = await runCommand(
      registry,
      'text-size',
      { scale: 2 },
      context,
    )

    expect(result).toMatchObject({
      ok: true,
      data: {
        scale: 1.94,
        setting: 'accessibility-large',
        before: { scale: 1, setting: 'large' },
      },
    })
    expect(calls.map(({ args }) => args.join(' '))).toContain(
      `simctl ui ${UDID} content_size accessibility-large`,
    )
  })

  it('gives tool_failed when iOS keeps the old size', async () => {
    const { context } = fakeContext(
      byCommand({
        ...SIMULATOR,
        [SIZE]: { stdout: 'large\n' },
        [`${SIZE} accessibility-large`]: {},
      }),
      {},
      'darwin',
    )

    expect(
      await runCommand(registry, 'text-size', { scale: 2 }, context),
    ).toMatchObject({
      ok: false,
      error: {
        code: 'tool_failed',
        message: expect.stringContaining('kept the text size large'),
      },
    })
  })
})

describe('text-size on an Android device', () => {
  it('reads a font scale that nobody set as the default', async () => {
    const { context } = fakeContext(
      byCommand({ ...EMULATOR, [FONT_SCALE]: { stdout: 'null\n' } }),
    )

    expect(await runCommand(registry, 'text-size', {}, context)).toMatchObject({
      ok: true,
      data: { scale: 1, setting: '1.0' },
    })
  })

  it('writes the font scale as it is, and gives the scale before', async () => {
    const { context, calls } = fakeContext(
      byCommand({
        ...EMULATOR,
        [FONT_SCALE]: [{ stdout: '1.0\n' }, { stdout: '1.3\n' }],
        'adb -s emulator-5554 shell settings put system font_scale 1.3': {},
      }),
    )

    const result = await runCommand(
      registry,
      'text-size',
      { scale: 1.3 },
      context,
    )

    expect(result).toMatchObject({
      ok: true,
      data: {
        scale: 1.3,
        setting: '1.3',
        before: { scale: 1, setting: '1.0' },
      },
    })
    expect(calls.some(({ args }) => args.includes('put'))).toBe(true)
  })

  it('refuses a scale outside the limits', async () => {
    const { context } = fakeContext(() => undefined)

    for (const scale of [0.2, 4]) {
      expect(
        await runCommand(registry, 'text-size', { scale }, context),
      ).toMatchObject({ ok: false, error: { code: 'invalid_input' } })
    }
  })
})
