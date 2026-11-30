import { describe, expect, it } from 'vitest'
import { fakeRunner } from '../../testing/ios-runner'
import { type IosTarget } from '../select'
import { backgroundIos, foregroundIos } from './app-switch'
import { type RunnerClient, type RunnerRequest } from './runner-client'

const TARGET: IosTarget = {
  udid: 'AAAAAAAA-0000-4000-8000-000000000001',
  name: 'iPhone 16 Pro',
  os: 'iOS 18.6',
}
const SETTINGS = 'com.apple.Preferences'
const SPRINGBOARD = 'com.apple.springboard'

const DISPLAY = {
  orientation: 'portrait',
  state: 'runningForeground',
  frame: { x: 0, y: 0, width: 402, height: 874 },
  scale: 3,
}
const FRONT = { state: 'runningForeground' }
const AWAY = { state: 'runningBackgroundSuspended' }
const FAST = { homeAgain: 1, limit: 1 }

/**
 * A simulator where XCUITest's state of the app stays `runningForeground`,
 * as in CI runs 46273087149 and 46284702756, while the home screen shows
 * after `showsAfter` home presses (never with Infinity), until an
 * activate brings the app back.
 */
function staleState(showsAfter: number) {
  const requests: RunnerRequest[] = []
  let pressed = 0
  let activated = false
  const runner: RunnerClient = {
    request: async (message) => {
      requests.push(message)
      if (message.cmd === 'home') {
        pressed += 1
        activated = false
      }
      if (message.cmd === 'activate') activated = true
      if (message.cmd === 'display' && message.app === SPRINGBOARD) {
        return {
          ok: true,
          ...DISPLAY,
          home: pressed >= showsAfter && !activated,
        }
      }
      if (message.cmd === 'display') return { ok: true, ...DISPLAY }
      if (message.cmd === 'state') return { ok: true, ...FRONT }
      return { ok: true }
    },
    close: () => undefined,
  }
  const presses = () => requests.filter(({ cmd }) => cmd === 'home').length
  return { runner, presses }
}

describe('foregroundIos', () => {
  it('leaves an app in front as it is', async () => {
    const { runner, requests } = fakeRunner({ state: FRONT })

    expect(await foregroundIos(runner, TARGET, SETTINGS)).toEqual({
      way: 'in-front',
      tried: [],
      ms: 0,
    })
    expect(requests.map(({ cmd }) => cmd)).toEqual(['display', 'state'])
  })

  it('activates the app while the home screen shows, though XCUITest still says it runs in front', async () => {
    const { runner } = staleState(0)

    expect(await foregroundIos(runner, TARGET, SETTINGS)).toMatchObject({
      way: 'activate',
      tried: ['activate'],
    })
  })

  it('activates an app in the background, and waits until it runs in front', async () => {
    const { runner, requests } = fakeRunner({ state: [AWAY, AWAY, FRONT] })

    expect(await foregroundIos(runner, TARGET, SETTINGS)).toMatchObject({
      way: 'activate',
      tried: ['activate'],
    })
    expect(requests).toContainEqual({ cmd: 'activate', app: SETTINGS })
  })

  it('brings the home screen with the home button', async () => {
    const { runner, requests } = fakeRunner({
      display: [{ home: false }, { home: true }],
    })

    expect(await foregroundIos(runner, TARGET, SPRINGBOARD)).toMatchObject({
      way: 'home',
      tried: ['home'],
    })
    expect(requests).toContainEqual({ cmd: 'home' })
  })
})

describe('backgroundIos', () => {
  it('sends the app in front to the background with the home button', async () => {
    const { runner, requests } = fakeRunner({ display: DISPLAY, state: AWAY })

    expect(await backgroundIos(runner, TARGET, SETTINGS)).toEqual({
      app: SETTINGS,
    })
    expect(requests.map(({ cmd }) => cmd)).toEqual([
      'display',
      'display',
      'home',
      'display',
      'state',
    ])
  })

  it('takes the home screen as proof that the app left, while XCUITest still says it runs in front', async () => {
    const { runner, presses } = staleState(1)

    expect(
      await backgroundIos(runner, TARGET, SETTINGS, undefined, FAST),
    ).toEqual({ app: SETTINGS })
    expect(presses()).toBe(1)
  })

  it('brings the app back after the time, though XCUITest still says it runs in front', async () => {
    const { runner } = staleState(1)
    const result = await backgroundIos(runner, TARGET, SETTINGS, 20, FAST)

    expect(result.away).toBeGreaterThanOrEqual(20)
    expect(result.back).toMatchObject({ way: 'activate' })
  })

  it("presses home once more when the home screen doesn't show", async () => {
    const { runner, presses } = staleState(2)

    expect(
      await backgroundIos(runner, TARGET, SETTINGS, undefined, FAST),
    ).toEqual({ app: SETTINGS })
    expect(presses()).toBe(2)
  })

  it('gives timeout when the app stays in front after two presses', async () => {
    const { runner, presses } = staleState(Infinity)

    await expect(
      backgroundIos(runner, TARGET, SETTINGS, undefined, FAST),
    ).rejects.toMatchObject({
      code: 'timeout',
      message: `${SETTINGS} stayed in front of iPhone 16 Pro after the home button, pressed two times.`,
    })
    expect(presses()).toBe(2)
  })

  it('brings the app back after the time', async () => {
    const { runner } = fakeRunner({
      display: DISPLAY,
      state: [AWAY, AWAY, FRONT],
    })
    const result = await backgroundIos(runner, TARGET, SETTINGS, 20)

    expect(result.away).toBeGreaterThanOrEqual(20)
    expect(result.back).toMatchObject({ way: 'activate' })
  })

  it('sends nothing while another app is in front', async () => {
    const { runner, requests } = fakeRunner({
      display: { ...DISPLAY, state: 'runningBackground', frame: undefined },
    })

    await expect(backgroundIos(runner, TARGET, SETTINGS)).rejects.toMatchObject(
      { code: 'app_not_in_front' },
    )
    expect(requests.map(({ cmd }) => cmd)).toEqual(['display'])
  })

  it('refuses the home screen, which has no background', async () => {
    const { runner } = fakeRunner({})

    await expect(
      backgroundIos(runner, TARGET, SPRINGBOARD),
    ).rejects.toMatchObject({ code: 'invalid_input' })
  })
})
