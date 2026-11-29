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
 * A simulator that misses each home press, as iOS did twice in CI right
 * after a drag. With `activates`, Springboard's activate sends the app
 * away.
 */
function deafToHome(activates: boolean) {
  const requests: RunnerRequest[] = []
  let away = false
  const runner: RunnerClient = {
    request: async (message) => {
      requests.push(message)
      if (message.cmd === 'display') return { ok: true, ...DISPLAY }
      if (message.cmd === 'activate' && activates) away = true
      if (message.cmd === 'state') return { ok: true, ...(away ? AWAY : FRONT) }
      return { ok: true }
    },
    close: () => undefined,
  }
  const ways = () =>
    requests
      .filter(({ cmd }) => cmd === 'home' || cmd === 'activate')
      .map(({ cmd, app }) => (app ? `${cmd} ${String(app)}` : cmd))
  return { runner, ways }
}

describe('foregroundIos', () => {
  it('leaves an app in front as it is', async () => {
    const { runner, requests } = fakeRunner({ state: FRONT })

    expect(await foregroundIos(runner, TARGET, SETTINGS)).toEqual({
      way: 'in-front',
      tried: [],
      ms: 0,
    })
    expect(requests.map(({ cmd }) => cmd)).toEqual(['state'])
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
    expect(requests.map(({ cmd }) => cmd)).toEqual(['display', 'home', 'state'])
  })

  it('presses home again, then activates the home screen, when iOS misses the presses', async () => {
    const { runner, ways } = deafToHome(true)

    expect(
      await backgroundIos(runner, TARGET, SETTINGS, undefined, FAST),
    ).toEqual({ app: SETTINGS })
    expect(ways()).toEqual(['home', 'home', `activate ${SPRINGBOARD}`])
  })

  it('gives timeout when the app stays in front after each way', async () => {
    const { runner, ways } = deafToHome(false)

    await expect(
      backgroundIos(runner, TARGET, SETTINGS, undefined, FAST),
    ).rejects.toMatchObject({
      code: 'timeout',
      message: `${SETTINGS} stayed in front of iPhone 16 Pro after the home button, pressed two times, and after loupe activated the home screen.`,
    })
    expect(ways()).toHaveLength(3)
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
