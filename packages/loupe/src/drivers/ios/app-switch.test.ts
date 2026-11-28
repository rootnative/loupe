import { describe, expect, it } from 'vitest'
import { fakeRunner } from '../../testing/ios-runner'
import { type IosTarget } from '../select'
import { backgroundIos, foregroundIos } from './app-switch'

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
