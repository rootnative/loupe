import { describe, expect, it } from 'vitest'
import { byCommand, fakeContext } from '../../testing/fake-exec'
import { recordedIosText } from '../../testing/fixtures'
import { fakeRunner } from '../../testing/ios-runner'
import { type IosTarget } from '../select'
import { readThemeIos, setThemeIos } from './theme'

const TARGET: IosTarget = {
  udid: 'AAAAAAAA-0000-4000-8000-000000000001',
  name: 'iPhone 16 Pro',
  os: 'iOS 18.6',
}
const EXPO_GO = 'host.exp.Exponent'
const READ = `xcrun simctl ui ${TARGET.udid} appearance`
const FAST = { timeout: 20, interval: 1 }

const DISPLAY = {
  orientation: 'portrait',
  state: 'runningForeground',
  frame: { x: 0, y: 0, width: 402, height: 874 },
  scale: 3,
}

/** The recorded tree of the probe app: its probe reports `light`. */
const lightProbe = () =>
  (
    JSON.parse(
      recordedIosText('intel/b/screens/centred-defect/portrait.tree.json'),
    ) as { tree: unknown }
  ).tree

const NO_PROBE = {
  type: 'application',
  frame: DISPLAY.frame,
  children: [{ type: 'window', frame: DISPLAY.frame }],
}

describe('readThemeIos', () => {
  it('reads the appearance of the simulator', async () => {
    const { context } = fakeContext(byCommand({ [READ]: { stdout: 'dark\n' } }))

    expect(await readThemeIos(context, TARGET)).toBe('dark')
  })

  it('gives tool_failed for an answer it does not know', async () => {
    const { context } = fakeContext(
      byCommand({ [READ]: { stdout: 'unsupported\n' } }),
    )

    await expect(readThemeIos(context, TARGET)).rejects.toMatchObject({
      code: 'tool_failed',
    })
  })
})

describe('setThemeIos', () => {
  it('sets the appearance and reads it back; a screen with no probe shows only the setting', async () => {
    const { context, calls } = fakeContext(
      byCommand({
        [READ]: [{ stdout: 'light\n' }, { stdout: 'dark\n' }],
        [`${READ} dark`]: {},
      }),
    )
    const { runner } = fakeRunner({
      display: DISPLAY,
      tree: { tree: NO_PROBE },
    })

    expect(
      await setThemeIos(context, runner, TARGET, EXPO_GO, 'dark', FAST),
    ).toMatchObject({
      theme: 'dark',
      was: 'light',
      source: 'setting',
      warnings: [],
    })
    expect(calls.map(({ args }) => args.slice(3).join(' '))).toEqual([
      'appearance',
      'appearance dark',
      'appearance',
    ])
  })

  it('waits until the probe shows the theme', async () => {
    const { context } = fakeContext(
      byCommand({
        [READ]: [{ stdout: 'dark\n' }, { stdout: 'light\n' }],
        [`${READ} light`]: {},
      }),
    )
    const { runner } = fakeRunner({
      display: DISPLAY,
      tree: { tree: lightProbe() },
    })

    expect(
      await setThemeIos(context, runner, TARGET, EXPO_GO, 'light', FAST),
    ).toMatchObject({ theme: 'light', was: 'dark', source: 'probe' })
  })

  it('gives timeout when the probe keeps the other scheme, and puts the setting back', async () => {
    const { context, calls } = fakeContext(
      byCommand({
        // Before, after the write, before the way back, after it.
        [READ]: [
          { stdout: 'light\n' },
          { stdout: 'dark\n' },
          { stdout: 'dark\n' },
          { stdout: 'light\n' },
        ],
        [`${READ} dark`]: {},
        [`${READ} light`]: {},
      }),
    )
    const { runner } = fakeRunner({
      display: DISPLAY,
      tree: { tree: lightProbe() },
    })

    await expect(
      setThemeIos(context, runner, TARGET, EXPO_GO, 'dark', FAST),
    ).rejects.toMatchObject({
      code: 'timeout',
      message:
        "The app doesn't show the dark theme: its probe still shows light 20 ms after the setting changed. The app can keep one theme (for example userInterfaceStyle in Expo) or its own theme state, or it is slow. loupe put the setting back to light.",
    })
    expect(
      calls.map(({ args }) => args.slice(3).join(' ')).filter(Boolean),
    ).toEqual([
      'appearance',
      'appearance dark',
      'appearance',
      'appearance',
      'appearance light',
      'appearance',
    ])
  })

  it('writes nothing while another app is in front', async () => {
    const { context, calls } = fakeContext(byCommand({}))
    const { runner } = fakeRunner({
      display: { ...DISPLAY, state: 'runningBackground', frame: undefined },
    })

    await expect(
      setThemeIos(context, runner, TARGET, EXPO_GO, 'dark', FAST),
    ).rejects.toMatchObject({ code: 'app_not_in_front' })
    expect(calls).toEqual([])
  })
})
