import { describe, expect, it } from 'vitest'
import { type TouchTarget } from '../../core/element'
import { recordedIosText } from '../../testing/fixtures'
import {
  landscapeAlert,
  locationAlert,
  passcodeSheet,
} from '../../testing/ios-cover'
import { fakeRunner } from '../../testing/ios-runner'
import { type IosTarget } from '../select'
import {
  aimIos,
  doubleTapIos,
  dragIos,
  holdIos,
  swipeIos,
  tapIos,
  touchAndWaitIos,
} from './touch'

const TARGET: IosTarget = {
  udid: 'AAAAAAAA-0000-4000-8000-000000000001',
  name: 'iPhone 16 Pro',
  os: 'iOS 18.6',
}
const EXPO_GO = 'host.exp.Exponent'
const SAFARI = 'com.apple.mobilesafari'
const SPRINGBOARD = 'com.apple.springboard'

const display = (orientation: string, width: number, height: number) => ({
  orientation,
  state: 'runningForeground',
  frame: { x: 0, y: 0, width, height },
  scale: 3,
})
const PORTRAIT = display('portrait', 402, 874)

const recordedTree = () =>
  (
    JSON.parse(
      recordedIosText('intel/b/screens/centred-defect/portrait.tree.json'),
    ) as { tree: unknown }
  ).tree

describe('tapIos', () => {
  it('taps the point in pt, after a check that the app is in front', async () => {
    const { runner, requests } = fakeRunner({ display: PORTRAIT })

    expect(await tapIos(runner, TARGET, EXPO_GO, { x: 168, y: 744 })).toEqual({
      orientation: 'portrait',
      unit: 'pt',
      points: [{ x: 168, y: 744 }],
      pixels: [{ x: 504, y: 2232 }],
    })
    expect(requests).toEqual([
      { cmd: 'display', app: EXPO_GO },
      { cmd: 'display', app: 'com.apple.springboard' },
      { cmd: 'tap', app: EXPO_GO, x: 168, y: 744 },
    ])
  })

  it('taps in the frame of the turned screen in landscape', async () => {
    const { runner, requests } = fakeRunner({
      display: display('landscapeLeft', 874, 402),
    })
    const touch = await tapIos(runner, TARGET, SAFARI, { x: 450, y: 25 })

    expect(touch).toMatchObject({
      orientation: 'landscape-left',
      pixels: [{ x: 1350, y: 75 }],
    })
    expect(requests.at(-1)).toEqual({ cmd: 'tap', app: SAFARI, x: 450, y: 25 })
  })

  it('refuses a point off the screen, and taps nothing', async () => {
    const { runner, requests } = fakeRunner({ display: PORTRAIT })

    await expect(
      tapIos(runner, TARGET, EXPO_GO, { x: 450, y: 25 }),
    ).rejects.toMatchObject({
      code: 'invalid_input',
      message:
        '(450, 25) is off the screen, which is 402 × 874 pt in portrait. Points are in pt, not px.',
    })
    expect(requests.map(({ cmd }) => cmd)).toEqual(['display', 'display'])
  })

  it('taps nothing while another app is in front', async () => {
    const { runner, requests } = fakeRunner({
      display: { ...PORTRAIT, state: 'runningBackground', frame: undefined },
    })

    await expect(
      tapIos(runner, TARGET, EXPO_GO, { x: 10, y: 10 }),
    ).rejects.toMatchObject({ code: 'app_not_in_front' })
    expect(requests.map(({ cmd }) => cmd)).toEqual(['display'])
  })
})

describe('doubleTapIos and holdIos', () => {
  it("double-taps with XCUITest's own timing, so the touch has no gap", async () => {
    const { runner, requests } = fakeRunner({ display: PORTRAIT })

    expect(
      await doubleTapIos(runner, TARGET, EXPO_GO, { x: 201, y: 437 }),
    ).toEqual({
      orientation: 'portrait',
      unit: 'pt',
      points: [{ x: 201, y: 437 }],
      pixels: [{ x: 603, y: 1311 }],
    })
    expect(requests.at(-1)).toEqual({
      cmd: 'doubleTap',
      app: EXPO_GO,
      x: 201,
      y: 437,
    })
  })

  it('holds the point for the duration', async () => {
    const { runner, requests } = fakeRunner({ display: PORTRAIT })

    expect(
      await holdIos(runner, TARGET, EXPO_GO, { x: 201, y: 437 }, 1500),
    ).toMatchObject({ points: [{ x: 201, y: 437 }], duration: 1500 })
    expect(requests.at(-1)).toEqual({
      cmd: 'hold',
      ms: 1500,
      app: EXPO_GO,
      x: 201,
      y: 437,
    })
  })

  it('holds nothing off the screen', async () => {
    const { runner, requests } = fakeRunner({ display: PORTRAIT })

    await expect(
      holdIos(runner, TARGET, EXPO_GO, { x: 10, y: 900 }, 1000),
    ).rejects.toMatchObject({ code: 'invalid_input' })
    expect(requests.map(({ cmd }) => cmd)).toEqual(['display', 'display'])
  })
})

describe('swipeIos and dragIos', () => {
  const FROM = { x: 201, y: 700 }
  const TO = { x: 201, y: 300 }

  it('swipes with the speed that takes the duration, and no hold', async () => {
    const { runner, requests } = fakeRunner({ display: PORTRAIT })

    expect(await swipeIos(runner, TARGET, EXPO_GO, FROM, TO, 400)).toEqual({
      orientation: 'portrait',
      unit: 'pt',
      points: [FROM, TO],
      pixels: [
        { x: 603, y: 2100 },
        { x: 603, y: 900 },
      ],
      duration: 400,
    })
    expect(requests.at(-1)).toEqual({
      cmd: 'drag',
      app: EXPO_GO,
      x: 201,
      y: 700,
      toX: 201,
      toY: 300,
      pressMs: 50,
      velocity: 1000,
      holdEndMs: 0,
    })
  })

  it('drags with the holds, and presses at least 50 ms', async () => {
    const { runner, requests } = fakeRunner({ display: PORTRAIT })
    const drag = await dragIos(runner, TARGET, EXPO_GO, FROM, TO, {
      duration: 800,
      holdStart: 0,
      holdEnd: 300,
    })

    expect(drag).toMatchObject({ holdStart: 50, holdEnd: 300, duration: 800 })
    expect(requests.at(-1)).toMatchObject({
      cmd: 'drag',
      pressMs: 50,
      velocity: 500,
      holdEndMs: 300,
    })
  })

  it('moves nothing when the end is off the screen', async () => {
    const { runner, requests } = fakeRunner({ display: PORTRAIT })

    await expect(
      swipeIos(runner, TARGET, EXPO_GO, FROM, { x: 201, y: 900 }, 300),
    ).rejects.toMatchObject({ code: 'invalid_input' })
    expect(requests.map(({ cmd }) => cmd)).toEqual(['display', 'display'])
  })
})

/** Round 11's probe app with the keyboard up: its bar from 538 pt. */
const keyboardTree = () =>
  (
    JSON.parse(recordedIosText('intel/b/touch/keyboard.tree.json')) as {
      tree: unknown
    }
  ).tree

describe('touchAndWaitIos', () => {
  const tapTitle = (trees: unknown[], waitText: string) => {
    const { runner } = fakeRunner({
      display: PORTRAIT,
      tree: trees.map((tree) => ({ tree })),
    })
    return touchAndWaitIos(
      runner,
      TARGET,
      EXPO_GO,
      { selector: { by: 'text', value: 'Centred title' } },
      { waitText, waitTimeout: 0 },
      'tap',
      (client, app, point) => tapIos(client, TARGET, app, point),
    )
  }
  const SAME =
    /The tree is the same as before the tap, so the tap may have done nothing\./

  it('says that the tap may have done nothing when the tree stays the same', async () => {
    await expect(
      tapTitle([recordedTree(), recordedTree()], 'Nothing'),
    ).rejects.toMatchObject({
      code: 'timeout',
      message: expect.stringMatching(SAME),
    })
  })

  it("doesn't say it when the tap changed the tree", async () => {
    const other = JSON.parse(
      JSON.stringify(recordedTree()).replace('Centred title', 'Other title'),
    ) as unknown

    await expect(
      tapTitle([recordedTree(), other], 'Nothing'),
    ).rejects.toMatchObject({
      code: 'timeout',
      message: expect.not.stringMatching(SAME),
    })
  })
})

describe('touchAndWaitIos under a cover of iOS', () => {
  const tapUnder = async (
    cover: object,
    touchTarget: TouchTarget,
    { app = SAFARI, screen = PORTRAIT }: { app?: string; screen?: object } = {},
  ) => {
    const { runner, requests } = fakeRunner({
      display: { ...screen, home: app === SPRINGBOARD },
      tree: { tree: recordedTree() },
      [`tree ${SPRINGBOARD}`]: { tree: cover },
    })
    const result = await touchAndWaitIos(
      runner,
      TARGET,
      app,
      touchTarget,
      {},
      'tap',
      (client, inFront, point, through) =>
        tapIos(client, TARGET, inFront, point, through),
    ).catch((error: unknown) => error)
    return { result, taps: requests.filter(({ cmd }) => cmd === 'tap') }
  }
  const label = (value: string): TouchTarget => ({
    selector: { by: 'label', value },
  })

  it('taps a button of the alert by its label, through Springboard', async () => {
    const { result, taps } = await tapUnder(
      locationAlert(),
      label('Allow While Using App'),
    )

    expect(result).toMatchObject({
      points: [{ x: 201, y: 515 }],
      element: { type: 'button', label: 'Allow While Using App' },
    })
    expect(taps).toEqual([{ cmd: 'tap', app: SPRINGBOARD, x: 201, y: 515 }])
  })

  it('taps a point of the alert through Springboard', async () => {
    const { taps } = await tapUnder(locationAlert(), {
      point: { x: 201, y: 470 },
    })

    expect(taps).toEqual([{ cmd: 'tap', app: SPRINGBOARD, x: 201, y: 470 }])
  })

  it('taps the field of the passcode sheet through Springboard', async () => {
    const { taps } = await tapUnder(passcodeSheet(), label('Passcode field'))

    expect(taps).toEqual([{ cmd: 'tap', app: SPRINGBOARD, x: 201, y: 260 }])
  })

  it.each([
    [
      'an element of the app under it',
      { selector: { by: 'text', value: 'Centred title' } } as TouchTarget,
      'so loupe looked only there for the text "Centred title", and didn\'t find it. Answer it with a tap on one of its buttons by the label',
    ],
    [
      'a point beside it',
      { point: { x: 30, y: 700 } },
      'so a touch at (30, 700) beside it reaches nothing.',
    ],
  ])('refuses %s, and names the buttons', async (_, touchTarget, words) => {
    const { result, taps } = await tapUnder(locationAlert(), touchTarget)

    expect(result).toMatchObject({
      code: 'app_not_in_front',
      message: expect.stringContaining(
        'with the buttons "Allow Once", "Allow While Using App", "Don’t Allow"',
      ),
    })
    expect(result).toMatchObject({ message: expect.stringContaining(words) })
    expect(taps).toEqual([])
  })

  it.each([
    ['landscape-left', 'landscapeLeft'],
    ['landscape-right', 'landscapeRight'],
  ] as const)(
    'taps a button of the alert where it is on the screen in %s',
    async (side, device) => {
      const { result, taps } = await tapUnder(
        landscapeAlert(side),
        label('Allow While Using App'),
        { screen: display(device, 874, 402) },
      )

      expect(result).toMatchObject({ orientation: side })
      expect(taps).toEqual([
        {
          cmd: 'tap',
          app: SPRINGBOARD,
          x: 437,
          y: expect.closeTo(254.33, 1),
        },
      ])
    },
  )

  it('refuses a touch on the passcode sheet, in portrait over an app in landscape', async () => {
    const { result, taps } = await tapUnder(
      passcodeSheet(),
      label('Passcode field'),
      { screen: display('landscapeLeft', 874, 402) },
    )

    expect(result).toMatchObject({
      code: 'app_not_in_front',
      message:
        'The passcode sheet of iOS covers com.apple.mobilesafari, so loupe can place no touch now: iOS shows it in portrait, and the app is in landscape. Run loupe rotate portrait first. Type a passcode with loupe type and press enter with loupe key, or close it with loupe dismiss. A simulator with no passcode takes any text.',
    })
    expect(taps).toEqual([])
  })

  it('touches the home screen as before, with no look for a cover', async () => {
    const { taps } = await tapUnder(
      locationAlert(),
      { point: { x: 10, y: 10 } },
      { app: SPRINGBOARD },
    )

    expect(taps).toEqual([{ cmd: 'tap', app: SPRINGBOARD, x: 10, y: 10 }])
  })
})

describe('aimIos with the keyboard on the screen', () => {
  const aimAt = async (id: string) => {
    const { runner } = fakeRunner({
      display: PORTRAIT,
      tree: { tree: keyboardTree() },
    })
    return aimIos(runner, TARGET, EXPO_GO, {
      selector: { by: 'id', value: id },
    })
  }

  it('aims at an element above the keyboard as before', async () => {
    expect((await aimAt('share')).point).toEqual({
      x: 201,
      y: expect.closeTo(521.67, 2),
    })
  })

  it('aims at the part of an element that the keyboard leaves free', async () => {
    expect((await aimAt('alert')).point).toEqual({
      x: 201,
      y: expect.closeTo(536.67, 2),
    })
  })

  it('refuses an element that the keyboard covers, and points to scroll-to', async () => {
    await expect(aimAt('field')).rejects.toMatchObject({
      code: 'element_not_found',
      message:
        'The element with the id "field" is on the screen, but the keyboard covers it, so a touch there reaches the keyboard. Scroll it above the keyboard with scroll-to, then try again.',
    })
  })
})

describe('aimIos with a sticky header', () => {
  const view = (
    type: string,
    y: number,
    height: number,
    more: { label?: string; children?: unknown[] } = {},
  ) => ({ type, frame: { x: 0, y, width: 402, height }, ...more })
  const aimAt = (label: string) => {
    const { runner } = fakeRunner({
      display: PORTRAIT,
      tree: {
        tree: view('application', 0, 874, {
          children: [
            view('window', 0, 874, {
              children: [
                view('scrollView', 100, 700, {
                  children: [
                    view('button', -40, 40, { label: 'Above' }),
                    view('other', 100, 120, {
                      children: [view('button', 110, 40, { label: 'Search' })],
                    }),
                    view('button', 130, 48, { label: 'Covered' }),
                    view('button', 190, 130, { label: 'Card' }),
                    view('button', 120, 160, { label: 'Tall card' }),
                    view('button', 900, 48, { label: 'Below' }),
                  ],
                }),
              ],
            }),
          ],
        }),
      },
    })
    return aimIos(runner, TARGET, EXPO_GO, {
      selector: { by: 'label', value: label },
    })
  }

  it('refuses an element under the header, and points to scroll-to', async () => {
    await expect(aimAt('Covered')).rejects.toMatchObject({
      code: 'element_not_found',
      message: expect.stringContaining(
        'a bar at (0, 100) 402 × 120, such as a sticky header, seems to cover it',
      ),
    })
  })

  it.each([
    ['the part of an element beside the header', 'Tall card', 250],
    ['the middle of an element when the header leaves it free', 'Card', 255],
    ['an element of the header', 'Search', 130],
  ])('aims at %s', async (_, label, y) => {
    expect((await aimAt(label)).point).toEqual({ x: 201, y })
  })
})

describe('aimIos', () => {
  it('gives the point of the input with no read', async () => {
    const { runner, requests } = fakeRunner({})

    expect(
      await aimIos(runner, TARGET, EXPO_GO, { point: { x: 1, y: 2 } }),
    ).toEqual({ point: { x: 1, y: 2 } })
    expect(requests).toEqual([])
  })

  it('aims at the centre of the element with the text', async () => {
    const { runner } = fakeRunner({
      display: PORTRAIT,
      tree: { tree: recordedTree() },
    })

    expect(
      await aimIos(runner, TARGET, EXPO_GO, {
        selector: { by: 'text', value: 'Centred title' },
      }),
    ).toMatchObject({
      element: {
        type: 'staticText',
        text: 'Centred title',
        id: 'bar-title',
        frame: { x: 48, y: 82, width: 210, height: 24 },
      },
      part: { x: 48, y: 82, width: 210, height: 24 },
      point: { x: 153, y: 94 },
    })
  })

  it('aims at the icon of a file in the file picker', async () => {
    const node = (
      type: string,
      [x, y, width, height]: [number, number, number, number],
      rest: object = {},
    ) => ({ type, frame: { x, y, width, height }, ...rest })
    const cell = node('cell', [140, 190, 122, 206], {
      children: [
        node('image', [170, 194, 63, 84]),
        node('staticText', [143, 285, 116, 23], { label: 'notes' }),
      ],
    })
    const files = node('collectionView', [0, 72, 402, 802], {
      identifier: 'File View',
      children: [cell],
    })
    const { runner } = fakeRunner({
      display: PORTRAIT,
      tree: {
        tree: node('application', [0, 0, 402, 874], {
          children: [node('window', [0, 0, 402, 874], { children: [files] })],
        }),
      },
    })

    expect(
      await aimIos(runner, TARGET, EXPO_GO, {
        selector: { by: 'text', value: 'notes' },
      }),
    ).toMatchObject({ element: { text: 'notes' }, point: { x: 201.5, y: 236 } })
  })

  it('aims at an element by its testID', async () => {
    const { runner } = fakeRunner({
      display: PORTRAIT,
      tree: { tree: recordedTree() },
    })

    expect(
      await aimIos(runner, TARGET, EXPO_GO, {
        selector: { by: 'id', value: 'action-share' },
      }),
    ).toMatchObject({ point: { x: 330, y: 94 } })
  })
})
