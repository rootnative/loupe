import { describe, expect, it } from 'vitest'
import { inputJsonSchema } from '../core/command'
import { runCommand } from '../core/run-command'
import { byCommand, fakeContext } from '../testing/fake-exec'
import { recorded } from '../testing/fixtures'
import { registry } from './index'

const propertiesOf = (name: string): string[] =>
  Object.keys(
    (
      inputJsonSchema(registry.get(name)!) as {
        properties?: Record<string, unknown>
      }
    ).properties ?? {},
  )

describe('adbPort', () => {
  it('is an input of each command that names a device, and of devices', () => {
    const without = registry
      .list()
      .filter(({ name }) => !propertiesOf(name).includes('adbPort'))
      .map(({ name }) => name)

    expect(without.toSorted()).toEqual(['expo-warm', 'version'])
    for (const { name } of registry.list()) {
      if (without.includes(name)) continue
      expect(
        propertiesOf(name).includes('device') || name === 'devices',
        name,
      ).toBe(true)
    }
  })

  it("asks adb's server on that port for the list of devices", async () => {
    const { context, calls } = fakeContext(
      byCommand({
        'adb -P 5038 devices -l': { stdout: 'List of devices attached\n\n' },
        'emulator -list-avds': { stdout: 'Small_API_30\n' },
      }),
    )

    const result = await runCommand(
      registry,
      'devices',
      { adbPort: 5038 },
      context,
    )

    expect(result).toMatchObject({
      ok: true,
      data: { devices: [{ avd: 'Small_API_30', state: 'stopped' }] },
    })
    expect(calls.map(({ file, args }) => [file, ...args].join(' '))).toContain(
      'adb -P 5038 devices -l',
    )
  })

  it('asks that server in each call for the device of a command', async () => {
    const { context, calls } = fakeContext(
      byCommand({
        'adb -P 5038 devices -l': recorded('api-36/host/adb-devices-l.txt'),
        'adb -P 5038 -s emulator-5554 shell getprop': recorded(
          'api-36/device/getprop.txt',
        ),
        'adb -P 5038 -s emulator-5554 shell settings get system font_scale': {
          stdout: '1.0\n',
        },
      }),
    )

    const result = await runCommand(
      registry,
      'text-size',
      { adbPort: 5038 },
      context,
    )

    expect(result).toMatchObject({ ok: true, data: { scale: 1 } })
    expect(
      calls.every(({ args }) => args[0] === '-P' && args[1] === '5038'),
    ).toBe(true)
  })

  it('refuses a port that is no port', async () => {
    const { context } = fakeContext(() => undefined)

    for (const adbPort of [0, 70000, 5037.5]) {
      expect(
        await runCommand(registry, 'devices', { adbPort }, context),
      ).toMatchObject({ ok: false, error: { code: 'invalid_input' } })
    }
  })
})
