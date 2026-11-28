import { describe, expect, it } from 'vitest'
import { recordedIosText } from '../../testing/fixtures'
import { type IosTarget } from '../select'
import { readIosDisplay, requireIosApp, SPRINGBOARD } from './display'
import { type RunnerClient, type RunnerRequest } from './runner-client'

const TARGET: IosTarget = {
  udid: 'AAAAAAAA-0000-4000-8000-000000000001',
  name: 'iPhone 16 Pro',
  os: 'iOS 18.6',
}
const SAFARI = 'com.apple.mobilesafari'

interface Recorded {
  device: { orientation: string }
  state: { state: string }
  safari: { frame: unknown }
  springboard: { frame: unknown }
}

/**
 * The answer of `display` for a case of round 11 (job `intel`, the
 * `start/orientation/` part): the device orientation, Safari's state, and
 * the frame of the app, as the runner gives them. The scale is 3, as in
 * each screenshot of that run. The home screen shows in the `home` cases.
 */
function recordedDisplay(file: string, app: string): Record<string, unknown> {
  const recorded = JSON.parse(
    recordedIosText(`intel/start/orientation/${file}.json`),
  ) as Recorded
  const common = { orientation: recorded.device.orientation, scale: 3 }
  if (app === SPRINGBOARD) {
    return {
      ...common,
      home: file.includes('-home-'),
      frame: recorded.springboard.frame,
    }
  }
  const { state } = recorded.state
  return state === 'runningForeground'
    ? { ...common, state, frame: recorded.safari.frame }
    : { ...common, state }
}

function fakeRunner(answer: Record<string, unknown>) {
  const requests: RunnerRequest[] = []
  const runner: RunnerClient = {
    request: async (message) => {
      requests.push(message)
      return { ok: true, ...answer }
    },
    close: () => undefined,
  }
  return { runner, requests }
}

const PORTRAIT = {
  size: { width: 402, height: 874 },
  pixels: { width: 1206, height: 2622 },
  scale: 3,
}
const LANDSCAPE = {
  size: { width: 874, height: 402 },
  pixels: { width: 2622, height: 1206 },
  scale: 3,
}

describe('readIosDisplay', () => {
  it.each([
    ['1-safari-portrait', { orientation: 'portrait', ...PORTRAIT }],
    ['2-safari-landscapeLeft', { orientation: 'landscape-left', ...LANDSCAPE }],
    [
      '3-safari-landscapeRight',
      { orientation: 'landscape-right', ...LANDSCAPE },
    ],
    ['4-safari-portrait', { orientation: 'portrait', ...PORTRAIT }],
  ])(
    'reads the recorded screen of %s from the app in front',
    async (file, display) => {
      const { runner, requests } = fakeRunner(recordedDisplay(file, SAFARI))

      expect(await readIosDisplay(runner, TARGET, SAFARI)).toEqual(display)
      expect(requests).toEqual([{ cmd: 'display', app: SAFARI }])
    },
  )

  it.each(['5-home-landscapeLeft', '6-home-landscapeRight', '7-home-portrait'])(
    'keeps the home screen in portrait on the recorded device of %s',
    async (file) => {
      const { runner } = fakeRunner(recordedDisplay(file, SPRINGBOARD))

      expect(await readIosDisplay(runner, TARGET, SPRINGBOARD)).toEqual({
        orientation: 'portrait',
        ...PORTRAIT,
      })
    },
  )

  it.each([
    ['5-home-landscapeLeft', 'runningBackground'],
    ['6-home-landscapeRight', 'runningBackgroundSuspended'],
  ])(
    'gives app_not_in_front for an app in the background (%s)',
    async (file, state) => {
      const { runner } = fakeRunner(recordedDisplay(file, SAFARI))

      await expect(
        readIosDisplay(runner, TARGET, SAFARI),
      ).rejects.toMatchObject({
        code: 'app_not_in_front',
        message: `${SAFARI} isn't in front of iPhone 16 Pro: its state is ${state}. Open it, then try again.`,
      })
    },
  )

  it('gives app_not_in_front for the home screen while an app is in front', async () => {
    const { runner } = fakeRunner(
      recordedDisplay('2-safari-landscapeLeft', SPRINGBOARD),
    )

    await expect(
      readIosDisplay(runner, TARGET, SPRINGBOARD),
    ).rejects.toMatchObject({
      code: 'app_not_in_front',
      message:
        "The home screen isn't in front of iPhone 16 Pro: an app is. Go to the home screen, then try again.",
    })
  })

  it('gives unsupported for an app in landscape on a device that is not', async () => {
    const { runner } = fakeRunner({
      orientation: 'portrait',
      state: 'runningForeground',
      frame: { x: 0, y: 0, width: 874, height: 402 },
      scale: 3,
    })

    await expect(
      readIosDisplay(runner, TARGET, 'com.example.game'),
    ).rejects.toMatchObject({
      code: 'unsupported',
      message:
        'com.example.game shows in landscape on iPhone 16 Pro, but the device orientation is portrait, so loupe can\'t tell which side is up. Run "loupe rotate landscape-left --app com.example.game" (or landscape-right), then try again.',
    })
  })

  it('gives tool_failed with no frame or no scale', async () => {
    const answer = recordedDisplay('1-safari-portrait', SAFARI)
    const noFrame = fakeRunner({ ...answer, frame: undefined })
    const noScale = fakeRunner({ ...answer, scale: undefined })

    for (const { runner } of [noFrame, noScale]) {
      await expect(
        readIosDisplay(runner, TARGET, SAFARI),
      ).rejects.toMatchObject({
        code: 'tool_failed',
        message: `The iOS runner on iPhone 16 Pro didn't give the frame of ${SAFARI} and the scale of the screen.`,
      })
    }
  })
})

describe('requireIosApp', () => {
  it('gives the app', () => {
    expect(requireIosApp(TARGET, 'host.exp.Exponent')).toBe('host.exp.Exponent')
  })

  it('gives invalid_input with no app', () => {
    expect(() => requireIosApp(TARGET, undefined)).toThrow(
      expect.objectContaining({
        code: 'invalid_input',
        message:
          'iPhone 16 Pro is an iOS simulator, so loupe needs the "app" option: the bundle id of the app in front, for example host.exp.Exponent for Expo Go, or com.apple.springboard for the home screen. loupe reads the orientation of the screen from that app.',
      }),
    )
  })
})
