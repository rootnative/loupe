import { describe, expect, it } from 'vitest'
import { LoupeError } from '../../core/errors'
import { fakeRunner } from '../../testing/ios-runner'
import { type IosTarget } from '../select'
import { pressIos, requireIosKey, typeIos } from './keys'
import { type RunnerClient } from './runner-client'

const TARGET: IosTarget = {
  udid: 'AAAAAAAA-0000-4000-8000-000000000001',
  name: 'iPhone 16 Pro',
  os: 'iOS 18.6',
}
const SAFARI = 'com.apple.mobilesafari'

const DISPLAY = {
  orientation: 'portrait',
  state: 'runningForeground',
  frame: { x: 0, y: 0, width: 402, height: 874 },
  scale: 3,
}

describe('typeIos', () => {
  it('types the text into the field with the focus, after the front check', async () => {
    const { runner, requests } = fakeRunner({ display: DISPLAY })

    expect(await typeIos(runner, TARGET, SAFARI, 'héllo 👋')).toEqual({
      characters: 7,
    })
    expect(requests).toEqual([
      { cmd: 'display', app: SAFARI },
      { cmd: 'display', app: 'com.apple.springboard' },
      { cmd: 'focus', app: SAFARI },
      { cmd: 'type', app: SAFARI, text: 'héllo 👋' },
    ])
  })

  it('reads the field until its text changed', async () => {
    const { runner, requests } = fakeRunner({
      display: DISPLAY,
      focus: [
        { focus: true, value: 'Search or enter website name' },
        { focus: true, value: 'Search or enter website name' },
        { focus: true, value: 'hello' },
      ],
    })

    expect(await typeIos(runner, TARGET, SAFARI, 'hello')).toEqual({
      characters: 5,
    })
    expect(requests.map(({ cmd }) => cmd)).toEqual([
      'display',
      'display',
      'focus',
      'type',
      'focus',
      'focus',
    ])
  })

  it('fails with timeout when the text never reached the field, and names the recoveries', async () => {
    const { runner } = fakeRunner({
      display: DISPLAY,
      focus: { focus: true, value: 'Search or enter website name' },
    })

    const error = await typeIos(runner, TARGET, SAFARI, 'hello').catch(
      (caught: unknown) => caught,
    )

    expect(error).toMatchObject({
      code: 'timeout',
      message: expect.stringMatching(
        /^loupe typed 5 characters, but the field of com\.apple\.mobilesafari with the keyboard focus on iPhone 16 Pro still held the same text 1000 ms later/,
      ),
    })
    // The background and back first, then a new start.
    expect(error).toMatchObject({
      message: expect.stringContaining(
        "the keys didn't reach it. Send the app to the background and back with `loupe background --for 1500 --app com.apple.mobilesafari`, tap the field, then type again. If the keys still don't reach it, start the app again with `loupe reload --app com.apple.mobilesafari`",
      ),
    })
  })

  it('types with no read of the field when the runner has no focus command, or the field no value', async () => {
    const { runner } = fakeRunner({ display: DISPLAY })
    const older: RunnerClient = {
      ...runner,
      request: async (message, options) => {
        if (message.cmd !== 'focus') return runner.request(message, options)
        throw new LoupeError(
          'tool_failed',
          'The iOS runner couldn\'t do "focus": Unknown command focus.',
        )
      },
    }
    const valueless = fakeRunner({
      display: DISPLAY,
      focus: { focus: true, value: null },
    })

    expect(await typeIos(older, TARGET, SAFARI, 'hello')).toEqual({
      characters: 5,
    })
    expect(await typeIos(valueless.runner, TARGET, SAFARI, 'hello')).toEqual({
      characters: 5,
    })
    expect(
      valueless.requests.filter(({ cmd }) => cmd === 'focus'),
    ).toHaveLength(1)
  })

  it('gives element_not_found when no field has the keyboard focus', async () => {
    const { runner } = fakeRunner({ display: DISPLAY })
    const focusless: RunnerClient = {
      ...runner,
      request: async (message, options) => {
        if (message.cmd !== 'type') return runner.request(message, options)
        throw new LoupeError(
          'tool_failed',
          'The iOS runner failed: Neither element nor any descendant has keyboard focus.',
        )
      },
    }

    await expect(
      typeIos(focusless, TARGET, SAFARI, 'hello'),
    ).rejects.toMatchObject({
      code: 'element_not_found',
      message:
        "No field of com.apple.mobilesafari on iPhone 16 Pro has the keyboard focus, so loupe can't type. Tap a field first, then type.",
    })
  })

  it('types nothing while another app is in front', async () => {
    const { runner, requests } = fakeRunner({
      display: { ...DISPLAY, state: 'runningBackground', frame: undefined },
    })

    await expect(
      typeIos(runner, TARGET, SAFARI, 'hello'),
    ).rejects.toMatchObject({ code: 'app_not_in_front' })
    expect(requests.map(({ cmd }) => cmd)).toEqual(['display'])
  })
})

describe('pressIos', () => {
  it.each([
    ['enter', '\n'],
    ['tab', '\t'],
    ['space', ' '],
    ['delete', '\b'],
  ] as const)('presses %s as a typed key', async (key, text) => {
    const { runner, requests } = fakeRunner({ display: DISPLAY })

    expect(await pressIos(runner, TARGET, SAFARI, key)).toEqual({ key })
    expect(requests.at(-1)).toEqual({ cmd: 'type', app: SAFARI, text })
  })

  it('presses home with the home button', async () => {
    const { runner, requests } = fakeRunner({ display: DISPLAY })

    await pressIos(runner, TARGET, SAFARI, 'home')
    expect(requests.at(-1)).toEqual({ cmd: 'home' })
  })
})

describe('requireIosKey', () => {
  it('gives unsupported for back, with the way out', () => {
    expect(() => requireIosKey(TARGET, 'back')).toThrow(
      expect.objectContaining({
        code: 'unsupported',
        message:
          'iOS has no back key: tap the back button of the app. On an iOS simulator, key presses home, enter, tab, space and delete. The device is iPhone 16 Pro.',
      }),
    )
  })

  it('gives unsupported for a key of a hardware keyboard', () => {
    expect(() => requireIosKey(TARGET, 'page-down')).toThrow(
      expect.objectContaining({
        code: 'unsupported',
        message: expect.stringContaining('iOS has no page-down key'),
      }),
    )
  })

  it('takes the keys that an iPhone has', () => {
    for (const key of ['home', 'enter', 'tab', 'space', 'delete'] as const) {
      expect(() => requireIosKey(TARGET, key)).not.toThrow()
    }
  })
})
