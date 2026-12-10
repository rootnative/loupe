import { describe, expect, it } from 'vitest'
import { recordedIosText } from '../../testing/fixtures'
import { fakeRunner } from '../../testing/ios-runner'
import { type IosTarget } from '../select'
import {
  readIosDisplay,
  requireIosApp,
  rotateIos,
  SPRINGBOARD,
} from './display'
import { type RunnerAnswer } from './runner-client'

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
function recordedDisplay(file: string, app: string): RunnerAnswer {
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

/** A runner whose each `display` answer is this one. */
/** A list answers each read in order, and its last answer repeats. */
const displayRunner = (answer: RunnerAnswer | RunnerAnswer[]) =>
  fakeRunner({ display: answer })

const PORTRAIT = {
  size: { width: 402, height: 874 },
  pixels: { width: 1206, height: 2622 },
  scale: 3,
  unit: 'pt',
}
const LANDSCAPE = {
  size: { width: 874, height: 402 },
  pixels: { width: 2622, height: 1206 },
  scale: 3,
  unit: 'pt',
}

describe('readIosDisplay', () => {
  it('gives app_not_in_front while the home screen shows, though the state says that the app runs in front', async () => {
    // CI run 46273087149: the state of Settings stayed runningForeground
    // for more than 16 s after it left.
    const { runner } = fakeRunner({
      display: recordedDisplay('1-safari-portrait', SAFARI),
      [`display ${SPRINGBOARD}`]: { home: true },
    })

    await expect(readIosDisplay(runner, TARGET, SAFARI)).rejects.toMatchObject({
      code: 'app_not_in_front',
      message:
        "The home screen shows on iPhone 16 Pro, so com.apple.mobilesafari isn't in front, though XCUITest still says that it runs there. Open it, then try again.",
    })
  })

  it('asks for the home screen once for each command, and again after a read that found it', async () => {
    const { runner, requests } = fakeRunner({
      display: recordedDisplay('1-safari-portrait', SAFARI),
      [`display ${SPRINGBOARD}`]: [{ home: true }, { home: false }],
    })
    const homeReads = () =>
      requests.filter(({ app }) => app === SPRINGBOARD).length

    await expect(readIosDisplay(runner, TARGET, SAFARI)).rejects.toMatchObject({
      code: 'app_not_in_front',
    })
    await readIosDisplay(runner, TARGET, SAFARI)
    await readIosDisplay(runner, TARGET, SAFARI)

    expect(homeReads()).toBe(2)
  })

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
      const { runner, requests } = displayRunner(recordedDisplay(file, SAFARI))

      expect(await readIosDisplay(runner, TARGET, SAFARI)).toEqual(display)
      // The first read also asks whether the home screen shows.
      expect(requests).toEqual([
        { cmd: 'display', app: SAFARI },
        { cmd: 'display', app: SPRINGBOARD },
      ])
    },
  )

  it.each(['5-home-landscapeLeft', '6-home-landscapeRight', '7-home-portrait'])(
    'keeps the home screen in portrait on the recorded device of %s',
    async (file) => {
      const { runner } = displayRunner(recordedDisplay(file, SPRINGBOARD))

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
      const { runner } = displayRunner(recordedDisplay(file, SAFARI))

      await expect(
        readIosDisplay(runner, TARGET, SAFARI),
      ).rejects.toMatchObject({
        code: 'app_not_in_front',
        stopped: false,
        message: `${SAFARI} isn't in front of iPhone 16 Pro: its state is ${state}. Open it, then try again.`,
      })
    },
  )

  it("marks an app that doesn't run as stopped (LT78)", async () => {
    const { runner } = displayRunner({
      ...recordedDisplay('5-home-landscapeLeft', SAFARI),
      state: 'notRunning',
    })

    await expect(readIosDisplay(runner, TARGET, SAFARI)).rejects.toMatchObject({
      code: 'app_not_in_front',
      stopped: true,
    })
  })

  it('gives app_not_in_front for the home screen while an app is in front', async () => {
    const { runner } = displayRunner(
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
    const { runner } = displayRunner({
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

  it('waits for the window of an app that iOS has just put in front', async () => {
    const answer = recordedDisplay('1-safari-portrait', SAFARI)
    const { runner } = displayRunner([
      { ...answer, frame: undefined },
      { ...answer, frame: { x: 0, y: 0, width: 0, height: 0 } },
      answer,
    ])

    expect(await readIosDisplay(runner, TARGET, SAFARI, 2000)).toMatchObject({
      orientation: 'portrait',
    })
  })

  it('gives app_not_in_front when the window never comes', async () => {
    const answer = recordedDisplay('1-safari-portrait', SAFARI)
    const { runner } = displayRunner({ ...answer, frame: undefined })

    await expect(
      readIosDisplay(runner, TARGET, SAFARI, 300),
    ).rejects.toMatchObject({
      code: 'app_not_in_front',
      message: `${SAFARI} runs in front of iPhone 16 Pro, but has no window after 0.3 s: it's still starting. Try again in a moment.`,
    })
  })

  it('gives tool_failed with no scale', async () => {
    const answer = recordedDisplay('1-safari-portrait', SAFARI)
    const { runner } = displayRunner({ ...answer, scale: undefined })

    await expect(readIosDisplay(runner, TARGET, SAFARI)).rejects.toMatchObject({
      code: 'tool_failed',
      message: `The iOS runner on iPhone 16 Pro didn't give the scale of the screen.`,
    })
  })
})

describe('rotateIos', () => {
  const FAST = { timeout: 20, interval: 1 }
  const sets = (requests: { cmd: string; set?: unknown }[]) =>
    requests.filter(({ cmd }) => cmd === 'orientation').map(({ set }) => set)

  it.each([
    ['2-safari-landscapeLeft', 'landscape-left', 'landscapeLeft'],
    ['3-safari-landscapeRight', 'landscape-right', 'landscapeRight'],
  ] as const)(
    'turns Safari and reads the recorded frame of %s back',
    async (file, orientation, device) => {
      const { runner, requests } = fakeRunner({
        display: [
          recordedDisplay('1-safari-portrait', SAFARI),
          recordedDisplay(file, SAFARI),
        ],
        [`display ${SPRINGBOARD}`]: {},
      })

      expect(
        await rotateIos(runner, TARGET, SAFARI, orientation, FAST),
      ).toEqual({ orientation, ...LANDSCAPE })
      expect(requests).toEqual([
        { cmd: 'display', app: SAFARI },
        { cmd: 'display', app: SPRINGBOARD },
        { cmd: 'orientation', set: device },
        { cmd: 'display', app: SAFARI },
      ])
    },
  )

  it('turns Safari back to portrait', async () => {
    const { runner, requests } = fakeRunner({
      display: [
        recordedDisplay('3-safari-landscapeRight', SAFARI),
        recordedDisplay('4-safari-portrait', SAFARI),
      ],
      [`display ${SPRINGBOARD}`]: {},
    })

    expect(await rotateIos(runner, TARGET, SAFARI, 'portrait', FAST)).toEqual({
      orientation: 'portrait',
      ...PORTRAIT,
    })
    expect(sets(requests)).toEqual(['portrait'])
  })

  it('writes nothing when the screen already shows the orientation', async () => {
    const { runner, requests } = fakeRunner({
      display: recordedDisplay('2-safari-landscapeLeft', SAFARI),
    })

    expect(
      await rotateIos(runner, TARGET, SAFARI, 'landscape-left', FAST),
    ).toEqual({ orientation: 'landscape-left', ...LANDSCAPE })
    expect(requests).toEqual([
      { cmd: 'display', app: SAFARI },
      { cmd: 'display', app: SPRINGBOARD },
    ])
  })

  it('turns an app that shows in landscape on a device in portrait', async () => {
    const game = (orientation: string) => ({
      orientation,
      state: 'runningForeground',
      frame: { x: 0, y: 0, width: 874, height: 402 },
      scale: 3,
    })
    const { runner } = fakeRunner({
      display: [game('portrait'), game('landscapeLeft')],
    })

    expect(
      await rotateIos(
        runner,
        TARGET,
        'com.example.game',
        'landscape-left',
        FAST,
      ),
    ).toEqual({ orientation: 'landscape-left', ...LANDSCAPE })
  })

  it('gives orientation_locked for the home screen, and turns the device back', async () => {
    const { runner, requests } = fakeRunner({
      display: [
        recordedDisplay('7-home-portrait', SPRINGBOARD),
        recordedDisplay('5-home-landscapeLeft', SPRINGBOARD),
      ],
    })

    await expect(
      rotateIos(runner, TARGET, SPRINGBOARD, 'landscape-left', FAST),
    ).rejects.toMatchObject({
      code: 'orientation_locked',
      message:
        'The home screen keeps its own orientation on iPhone 16 Pro: the screen is in portrait, 20 ms after the device turned to landscape-left. loupe turned the device back to portrait. Check the orientations that the app allows.',
    })
    expect(sets(requests)).toEqual(['landscapeLeft', 'portrait'])
  })

  it('gives orientation_locked at once when the device is already turned', async () => {
    const { runner, requests } = fakeRunner({
      display: recordedDisplay('5-home-landscapeLeft', SPRINGBOARD),
    })

    await expect(
      rotateIos(runner, TARGET, SPRINGBOARD, 'landscape-left', FAST),
    ).rejects.toMatchObject({
      code: 'orientation_locked',
      message:
        'The home screen keeps its own orientation on iPhone 16 Pro: the screen is in portrait, and the device is already in landscape-left. Check the orientations that the app allows.',
    })
    expect(requests).toEqual([{ cmd: 'display', app: SPRINGBOARD }])
  })

  it('writes nothing while the app is not in front', async () => {
    const { runner, requests } = fakeRunner({
      display: recordedDisplay('5-home-landscapeLeft', SAFARI),
    })

    await expect(
      rotateIos(runner, TARGET, SAFARI, 'portrait', FAST),
    ).rejects.toMatchObject({ code: 'app_not_in_front' })
    expect(requests).toEqual([{ cmd: 'display', app: SAFARI }])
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
