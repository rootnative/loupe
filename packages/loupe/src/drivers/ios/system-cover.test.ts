import { describe, expect, it } from 'vitest'
import { locationAlert, passcodeSheet } from '../../testing/ios-cover'
import { fakeRunner } from '../../testing/ios-runner'
import { type IosTarget } from '../select'
import { readCoveredUi } from './covered-ui'
import { readSystemCover, requireNoCover } from './system-cover'

const TARGET: IosTarget = {
  udid: 'AAAAAAAA-0000-4000-8000-000000000001',
  name: 'iPhone 16 Pro',
  os: 'iOS 18.6',
}
const SAFARI = 'com.apple.mobilesafari'
const SPRINGBOARD = 'com.apple.springboard'
const TREE = `tree ${SPRINGBOARD}`

describe('readSystemCover', () => {
  it('finds an alert of iOS in the tree of Springboard', async () => {
    const { runner, requests } = fakeRunner({
      [TREE]: { tree: locationAlert() },
    })

    expect(await readSystemCover(runner, TARGET)).toMatchObject({
      kind: 'alert',
      node: { label: 'Allow “Safari” to use your location?' },
    })
    expect(requests).toEqual([{ cmd: 'tree', app: SPRINGBOARD }])
  })

  it('finds the passcode sheet', async () => {
    const { runner } = fakeRunner({ [TREE]: { tree: passcodeSheet() } })

    expect(await readSystemCover(runner, TARGET)).toMatchObject({
      kind: 'passcode-sheet',
      node: { id: 'authentication_ui' },
    })
  })

  it('finds nothing when iOS covers nothing', async () => {
    const { runner } = fakeRunner({})

    expect(await readSystemCover(runner, TARGET)).toBeUndefined()
  })
})

describe('requireNoCover', () => {
  it('fails with the buttons of the alert, and what to do', async () => {
    const { runner } = fakeRunner({ [TREE]: { tree: locationAlert() } })

    await expect(
      requireNoCover(runner, TARGET, SAFARI, 'a swipe moves nothing'),
    ).rejects.toMatchObject({
      code: 'app_not_in_front',
      message:
        'The alert of iOS "Allow “Safari” to use your location?" covers com.apple.mobilesafari, with the buttons "Allow Once", "Allow While Using App", "Don’t Allow", so a swipe moves nothing. Answer it with a tap on one of its buttons by the label, or close it with loupe dismiss.',
    })
  })

  it('passes with no cover, and reads nothing for the home screen', async () => {
    const { runner, requests } = fakeRunner({})

    await requireNoCover(runner, TARGET, SAFARI, 'a swipe moves nothing')
    expect(requests).toHaveLength(1)
    await requireNoCover(runner, TARGET, SPRINGBOARD, 'a swipe moves nothing')
    expect(requests).toHaveLength(1)
  })
})

describe('readCoveredUi', () => {
  const SCREEN = { x: 0, y: 0, width: 402, height: 874 }
  const read = (cover: object, app = SAFARI) => {
    const { runner } = fakeRunner({
      display: {
        orientation: 'portrait',
        state: 'runningForeground',
        home: app === SPRINGBOARD,
        frame: SCREEN,
        scale: 3,
      },
      tree: { tree: { type: 'application', frame: SCREEN, children: [] } },
      [TREE]: { tree: cover },
    })
    return readCoveredUi(runner, TARGET, app)
  }

  it.each([
    [
      'an alert',
      locationAlert(),
      'The alert of iOS "Allow “Safari” to use your location?" covers com.apple.mobilesafari, with the buttons "Allow Once", "Allow While Using App", "Don’t Allow", and the nodes are the ones of the app under it. Answer it with a tap on one of its buttons by the label, or close it with loupe dismiss.',
    ],
    [
      'the passcode sheet',
      passcodeSheet(),
      'The passcode sheet of iOS covers com.apple.mobilesafari, and the nodes are the ones of the app under it. Type a passcode with loupe type and press enter with loupe key, or close it with loupe dismiss. A simulator with no passcode takes any text.',
    ],
  ])('warns of %s, with the tree of the app', async (_, cover, warning) => {
    expect(await read(cover)).toMatchObject({
      app: SAFARI,
      nodes: [],
      warnings: [warning],
    })
  })

  it.each([
    ['an app with no cover', {}, SAFARI],
    // Its own tree has the alert.
    ['the home screen', locationAlert(), SPRINGBOARD],
  ])('gives no warning for %s', async (_, cover, app) => {
    expect(await read(cover, app)).not.toHaveProperty('warnings')
  })
})
