import { describe, expect, it } from 'vitest'
import { LoupeError } from '../../core/errors'
import { locationAlert, passcodeSheet } from '../../testing/ios-cover'
import { fakeRunner } from '../../testing/ios-runner'
import { type IosTarget } from '../select'
import { pressIos, requireIosKey, typeIos } from './keys'
import { type RunnerClient, type RunnerRequest } from './runner-client'

const TARGET: IosTarget = {
  udid: 'AAAAAAAA-0000-4000-8000-000000000001',
  name: 'iPhone 16 Pro',
  os: 'iOS 18.6',
}
const SAFARI = 'com.apple.mobilesafari'
const SPRINGBOARD = 'com.apple.springboard'

const DISPLAY = {
  orientation: 'portrait',
  state: 'runningForeground',
  frame: { x: 0, y: 0, width: 402, height: 874 },
  scale: 3,
}

describe('typeIos', () => {
  it('types the first character alone, then the rest, after the front check', async () => {
    const { runner, requests } = fakeRunner({ display: DISPLAY })

    expect(await typeIos(runner, TARGET, SAFARI, 'héllo 👋')).toEqual({
      characters: 7,
    })
    expect(requests).toEqual([
      { cmd: 'display', app: SAFARI },
      { cmd: 'display', app: SPRINGBOARD },
      { cmd: 'tree', app: SPRINGBOARD },
      { cmd: 'focus', app: SAFARI },
      { cmd: 'type', app: SAFARI, text: 'h' },
      { cmd: 'type', app: SAFARI, text: 'éllo 👋' },
    ])
  })

  it.each([
    ['x', ['x']],
    // One emoji of 5 code points.
    ['👨‍👩‍👧 home', ['👨‍👩‍👧', ' home']],
  ])('splits %s only after a whole character', async (text, sent) => {
    const { runner, requests } = fakeRunner({ display: DISPLAY })

    await typeIos(runner, TARGET, SAFARI, text)

    expect(
      requests.filter(({ cmd }) => cmd === 'type').map((each) => each.text),
    ).toEqual(sent)
  })

  it('reads the field until it holds the text', async () => {
    const { runner, requests } = fakeRunner({
      display: DISPLAY,
      focus: [
        { focus: true, value: 'Search or enter website name' },
        { focus: true, value: 'Search or enter website name' },
        { focus: true, value: 'h' },
        { focus: true, value: 'hello' },
      ],
    })

    expect(await typeIos(runner, TARGET, SAFARI, 'hello')).toEqual({
      characters: 5,
    })
    expect(requests.map(({ cmd }) => cmd)).toEqual([
      'display',
      'display',
      'tree',
      'focus',
      'type',
      'type',
      'focus',
      'focus',
      'focus',
    ])
  })

  it.each([
    // Both recorded on iOS 18.6, right after a new start of the app.
    ['slider 42', '', 's42', 'holds "s42"'],
    ['Kettle-42-lamp', '', '•', 'holds 1 hidden character'],
    // The text that the field had doesn't count.
    ['slider', 'slider ', 'slider s', 'holds "slider s"'],
  ])(
    'warns when only a part of %j reached the field',
    async (text, before, after, held) => {
      const { runner } = fakeRunner({
        display: DISPLAY,
        focus: [
          { focus: true, value: before },
          { focus: true, value: after },
        ],
      })

      const typed = await typeIos(runner, TARGET, SAFARI, text)

      expect(typed.characters).toBe([...text].length)
      expect(typed.warnings).toEqual([
        expect.stringContaining(
          `loupe typed ${text.length} characters, but the field with the keyboard focus ${held}, so a part of the text is missing.`,
        ),
      ])
      expect(typed.warnings?.[0]?.includes('strong password')).toBe(
        after === '•',
      )
    },
  )

  it.each([
    ['1234567', '', '1,234,567'],
    ["don't stop", '', 'Don’t stop'],
    ['world', 'hello ', 'hello world'],
    // iOS empties a password field at a new edit.
    ['secret', '•••', '••••••'],
    // The app moved the focus, as after a typed enter.
    ['done', 'a', undefined],
  ])(
    'gives no warning when the field holds %j in its own form',
    async (text, before, after) => {
      const { runner } = fakeRunner({
        display: DISPLAY,
        focus: [
          { focus: true, value: before },
          after === undefined
            ? { focus: false }
            : { focus: true, value: after },
        ],
      })

      expect(await typeIos(runner, TARGET, SAFARI, text)).toEqual({
        characters: text.length,
      })
    },
  )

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
    // A new start of the app, which gives a new keyboard.
    expect(error).toMatchObject({
      message: expect.stringContaining(
        "the keys didn't reach it. Start the app again with `loupe reload --app com.apple.mobilesafari`, go back to the field, tap it, and type again: a new start gives the app a new keyboard.",
      ),
    })
    expect((error as Error).message).not.toContain('loupe background')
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

  it('says so when the field loses the focus after the first character', async () => {
    const { runner } = fakeRunner({ display: DISPLAY })
    let typed = 0
    const jumping: RunnerClient = {
      ...runner,
      request: async (message, options) => {
        if (message.cmd !== 'type' || (typed += 1) === 1) {
          return runner.request(message, options)
        }
        throw new LoupeError(
          'tool_failed',
          'The iOS runner failed: Neither element nor any descendant has keyboard focus.',
        )
      },
    }

    await expect(
      typeIos(jumping, TARGET, SAFARI, '123456'),
    ).rejects.toMatchObject({
      code: 'element_not_found',
      message: expect.stringContaining(
        'lost the keyboard focus after the first character, so loupe typed no more.',
      ),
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

describe('typeIos and pressIos under a cover of iOS', () => {
  const typed = (requests: readonly RunnerRequest[]) =>
    requests.filter(({ cmd }) => cmd === 'type')

  it('gives the text and enter to the passcode sheet, through Springboard', async () => {
    const { runner, requests } = fakeRunner({
      display: DISPLAY,
      [`tree ${SPRINGBOARD}`]: { tree: passcodeSheet() },
      // A field of the app under the sheet says that it has the focus too.
      [`focus ${SAFARI}`]: { focus: true, value: 'x' },
      [`focus ${SPRINGBOARD}`]: [
        { focus: true, value: '' },
        { focus: true, value: '••••' },
      ],
    })

    expect(await typeIos(runner, TARGET, SAFARI, '1234')).toEqual({
      characters: 4,
    })
    await pressIos(runner, TARGET, SAFARI, 'enter')

    expect(typed(requests)).toEqual([
      { cmd: 'type', app: SPRINGBOARD, text: '1' },
      { cmd: 'type', app: SPRINGBOARD, text: '234' },
      { cmd: 'type', app: SPRINGBOARD, text: '\n' },
    ])
    expect(requests).not.toContainEqual({ cmd: 'focus', app: SAFARI })
  })

  it.each([
    [
      'type',
      (runner: RunnerClient) => typeIos(runner, TARGET, SAFARI, 'hello'),
    ],
    [
      'key',
      (runner: RunnerClient) => pressIos(runner, TARGET, SAFARI, 'enter'),
    ],
  ])(
    '%s sends nothing while an alert with no field covers the app',
    async (_, send) => {
      const { runner, requests } = fakeRunner({
        display: DISPLAY,
        [`tree ${SPRINGBOARD}`]: { tree: locationAlert() },
        [`focus ${SAFARI}`]: { focus: true, value: '' },
        [`focus ${SPRINGBOARD}`]: { focus: false },
      })

      await expect(send(runner)).rejects.toMatchObject({
        code: 'app_not_in_front',
        message: expect.stringContaining(
          'so a key reaches no field of the app. Answer it with a tap on one of its buttons by the label',
        ),
      })
      expect(typed(requests)).toEqual([])
    },
  )

  it('presses home also while an alert covers the app', async () => {
    const { runner, requests } = fakeRunner({
      display: DISPLAY,
      [`tree ${SPRINGBOARD}`]: { tree: locationAlert() },
    })

    await pressIos(runner, TARGET, SAFARI, 'home')
    expect(requests.at(-1)).toEqual({ cmd: 'home' })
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
