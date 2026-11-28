import { describe, expect, it } from 'vitest'
import { recordedIosText } from '../../testing/fixtures'
import { fakeRunner } from '../../testing/ios-runner'
import { type IosTarget } from '../select'
import { aimIos, tapIos } from './touch'

const TARGET: IosTarget = {
  udid: 'AAAAAAAA-0000-4000-8000-000000000001',
  name: 'iPhone 16 Pro',
  os: 'iOS 18.6',
}
const EXPO_GO = 'host.exp.Exponent'
const SAFARI = 'com.apple.mobilesafari'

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
      points: [{ x: 168, y: 744 }],
      pixels: [{ x: 504, y: 2232 }],
    })
    expect(requests).toEqual([
      { cmd: 'display', app: EXPO_GO },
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
    expect(requests.map(({ cmd }) => cmd)).toEqual(['display'])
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
    ).toEqual({
      element: {
        type: 'staticText',
        text: 'Centred title',
        id: 'bar-title',
        frame: { x: 48, y: 82, width: 210, height: 24 },
      },
      point: { x: 153, y: 94 },
    })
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
