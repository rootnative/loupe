import { describe, expect, it } from 'vitest'
import { type Waited } from '../../core/wait'
import { fakeRunner } from '../../testing/ios-runner'
import { type IosTarget } from '../select'
import { withKeyboardWarningIos } from './keyboard'

const TARGET: IosTarget = {
  udid: 'AAAAAAAA-0000-4000-8000-000000000001',
  name: 'iPhone 16 Pro',
  os: 'iOS 18.6',
}
const EXPO_GO = 'host.exp.Exponent'
const SCREEN = { x: 0, y: 0, width: 402, height: 874 }
const DISPLAY = {
  orientation: 'portrait',
  state: 'runningForeground',
  frame: SCREEN,
  scale: 3,
}
const WAITED: Waited = { ms: 640, frames: 2 }

/**
 * A sheet's field with the focus, and the keyboard's window: the device
 * check of 2026-12-09 (iOS 18.6, Expo Go), cut down. With "Connect Hardware
 * Keyboard" on, its keyboard was at (0, 946, 402, 233), below the screen.
 */
function tree(keyboard?: { y: number; height: number }) {
  return {
    type: 'application',
    frame: SCREEN,
    children: [
      {
        type: 'window',
        frame: SCREEN,
        children: [
          {
            type: 'textField',
            identifier: 'form-field',
            label: 'Name',
            frame: { x: 40, y: 727.33, width: 322, height: 24.33 },
          },
        ],
      },
      {
        type: 'window',
        frame: SCREEN,
        children: keyboard
          ? [{ type: 'keyboard', frame: { x: 0, width: 402, ...keyboard } }]
          : [],
      },
    ],
  }
}

const withFocus = (answer: object) =>
  fakeRunner({
    display: DISPLAY,
    focus: { focus: true, value: null },
    ...answer,
  })

describe('withKeyboardWarningIos', () => {
  it('warns when a field has the focus and the keyboard is below the screen', async () => {
    const { runner } = withFocus({
      tree: { tree: tree({ y: 946, height: 233 }) },
    })

    expect(
      await withKeyboardWarningIos(runner, TARGET, EXPO_GO, WAITED),
    ).toEqual({
      ...WAITED,
      warnings: [
        'A field has the keyboard focus, but no keyboard shows on the screen, so a check now sees the screen with no keyboard. The simulator does this when "Connect Hardware Keyboard" is on. Ask the user to turn it off in the Simulator app (I/O > Keyboard > Connect Hardware Keyboard, or Shift-Command-K), then tap the field again.',
      ],
    })
  })

  it('warns when a field has the focus and the tree has no keyboard', async () => {
    const { runner } = withFocus({ tree: { tree: tree() } })

    const waited = await withKeyboardWarningIos(runner, TARGET, EXPO_GO, {
      ...WAITED,
      warnings: ['An earlier warning.'],
    })

    expect(waited?.warnings).toEqual([
      'An earlier warning.',
      expect.stringContaining('no keyboard shows on the screen'),
    ])
  })

  it('gives no warning when the keyboard is on the screen', async () => {
    const { runner } = withFocus({
      tree: { tree: tree({ y: 583, height: 291 }) },
    })

    expect(
      await withKeyboardWarningIos(runner, TARGET, EXPO_GO, WAITED),
    ).toEqual(WAITED)
  })

  it('reads no tree when no field has the focus', async () => {
    const { runner, requests } = fakeRunner({
      display: DISPLAY,
      focus: { focus: false },
    })

    expect(
      await withKeyboardWarningIos(runner, TARGET, EXPO_GO, WAITED),
    ).toEqual(WAITED)
    expect(requests).toEqual([{ cmd: 'focus', app: EXPO_GO }])
  })

  it('reads nothing with no wait', async () => {
    const { runner, requests } = withFocus({ tree: { tree: tree() } })

    expect(
      await withKeyboardWarningIos(runner, TARGET, EXPO_GO, undefined),
    ).toBeUndefined()
    expect(requests).toEqual([])
  })
})
