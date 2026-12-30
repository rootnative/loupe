import { describe, expect, it } from 'vitest'
import { LoupeError } from '../../core/errors'
import { byCommand, fakeContext } from '../../testing/fake-exec'
import { recordedIosText } from '../../testing/fixtures'
import { fakeRunner } from '../../testing/ios-runner'
import { type IosTarget } from '../select'
import { displayNameOf, linkAlertOf, openUrlIos } from './open-url'

const TARGET: IosTarget = {
  udid: 'AAAAAAAA-0000-4000-8000-000000000001',
  name: 'iPhone 16 Pro',
  os: 'iOS 18.6',
}
const EXPO_GO = 'host.exp.Exponent'
const SPRINGBOARD = 'com.apple.springboard'
const URL = 'exp://127.0.0.1:8081/--/sheets'
const OPENURL = `xcrun simctl openurl ${TARGET.udid} ${URL}`
const APPINFO = `xcrun simctl appinfo ${TARGET.udid} ${EXPO_GO}`

/** Springboard's tree with the link alert, from round 11 (job `intel`). */
const alertTree = () =>
  (
    JSON.parse(recordedIosText('intel/b/open/link-alert.springboard.json')) as {
      tree: unknown
    }
  ).tree

const NO_ALERT = { type: 'application', children: [] }

/** `simctl appinfo` prints the app's Info.plist as an old-style plist. */
const appinfo = (name: string) =>
  `{\n    ApplicationType = User;\n    CFBundleDisplayName = "${name}";\n    CFBundleIdentifier = "${EXPO_GO}";\n}\n`

describe('linkAlertOf', () => {
  it('finds the recorded link alert and the centre of its Open button', () => {
    expect(linkAlertOf(alertTree())).toEqual({
      label: 'Open in “Expo Go”?',
      name: 'Expo Go',
      open: { x: expect.closeTo(268.67, 1), y: expect.closeTo(481.33, 1) },
    })
  })

  it('finds none in a tree with no alert', () => {
    expect(linkAlertOf(NO_ALERT)).toBeUndefined()
    expect(linkAlertOf(undefined)).toBeUndefined()
  })
})

describe('displayNameOf', () => {
  it('reads the display name, quoted or not, else the bundle name', () => {
    expect(displayNameOf(appinfo('Expo Go'))).toBe('Expo Go')
    expect(displayNameOf('{\n    CFBundleDisplayName = Safari;\n}')).toBe(
      'Safari',
    )
    expect(displayNameOf('{\n    CFBundleName = "Maps";\n}')).toBe('Maps')
    expect(displayNameOf('{\n}')).toBeUndefined()
  })
})

describe('openUrlIos', () => {
  it('opens the link, and waits until the app runs in front', async () => {
    const { context, calls } = fakeContext(byCommand({ [OPENURL]: {} }))
    const { runner, requests } = fakeRunner({
      state: [
        { state: 'notRunning' },
        { state: 'notRunning' },
        { state: 'runningForeground' },
      ],
      [`tree ${SPRINGBOARD}`]: { tree: NO_ALERT },
    })

    expect(await openUrlIos(context, runner, TARGET, EXPO_GO, URL)).toEqual({
      url: URL,
    })
    expect(calls.map(({ args }) => args.join(' '))).toEqual([
      `simctl openurl ${TARGET.udid} ${URL}`,
    ])
    // Each front check reads Springboard's home screen, then the state: one
    // before the link, then one for each read until the app is in front.
    expect(requests.map(({ cmd }) => cmd)).toEqual([
      'display',
      'state',
      'display',
      'state',
      'tree',
      'display',
      'state',
    ])
  })

  it('waits past a stale state while the home screen shows', async () => {
    const { context } = fakeContext(byCommand({ [OPENURL]: {} }))
    const { runner, requests } = fakeRunner({
      [`display ${SPRINGBOARD}`]: [
        { home: true },
        { home: true },
        { home: false },
      ],
      state: { state: 'runningForeground' },
      [`tree ${SPRINGBOARD}`]: { tree: NO_ALERT },
    })

    expect(await openUrlIos(context, runner, TARGET, EXPO_GO, URL)).toEqual({
      url: URL,
    })
    // The state said runningForeground at once, but the home screen showed.
    expect(requests.filter(({ cmd }) => cmd === 'state')).toHaveLength(1)
  })

  it('answers the link alert with Open when it names the app', async () => {
    const { context } = fakeContext(
      byCommand({ [OPENURL]: {}, [APPINFO]: { stdout: appinfo('Expo Go') } }),
    )
    const { runner, requests } = fakeRunner({
      state: [
        { state: 'notRunning' },
        { state: 'notRunning' },
        { state: 'runningForeground' },
      ],
      [`tree ${SPRINGBOARD}`]: { tree: alertTree() },
    })

    expect(await openUrlIos(context, runner, TARGET, EXPO_GO, URL)).toEqual({
      url: URL,
      alert: 'Open in “Expo Go”?',
    })
    expect(requests.find(({ cmd }) => cmd === 'tap')).toMatchObject({
      app: SPRINGBOARD,
      x: expect.closeTo(268.67, 1),
      y: expect.closeTo(481.33, 1),
    })
  })

  it('taps Open where it is over an app in landscape', async () => {
    const { context } = fakeContext(
      byCommand({ [OPENURL]: {}, [APPINFO]: { stdout: appinfo('Expo Go') } }),
    )
    // The recorded alert, in the frames that Springboard gives in
    // landscape-left: its root in landscape, the nodes in portrait.
    const portrait = { x: 0, y: 0, width: 402, height: 874 }
    const { runner, requests } = fakeRunner({
      state: { state: 'runningForeground' },
      display: { orientation: 'landscapeLeft', home: false },
      [`tree ${SPRINGBOARD}`]: {
        tree: {
          type: 'application',
          frame: { x: 0, y: 0, width: 874, height: 402 },
          children: [
            {
              type: 'window',
              frame: portrait,
              children: [
                {
                  type: 'other',
                  frame: portrait,
                  children: [
                    {
                      type: 'alert',
                      label: 'Open in “Expo Go”?',
                      frame: { x: 150, y: 302, width: 102, height: 270 },
                      children: [
                        {
                          type: 'button',
                          label: 'Open',
                          frame: { x: 150, y: 437, width: 44, height: 135 },
                        },
                      ],
                    },
                  ],
                },
              ],
            },
          ],
        },
      },
    })

    expect(
      await openUrlIos(context, runner, TARGET, EXPO_GO, URL, {
        alertWait: 2000,
      }),
    ).toMatchObject({ alert: 'Open in “Expo Go”?' })
    expect(requests.find(({ cmd }) => cmd === 'tap')).toEqual({
      cmd: 'tap',
      app: SPRINGBOARD,
      x: 504.5,
      y: 230,
    })
  })

  it('answers the link alert that shows over the app in front', async () => {
    const { context } = fakeContext(
      byCommand({ [OPENURL]: {}, [APPINFO]: { stdout: appinfo('Expo Go') } }),
    )
    // XCUITest gives the app runningForeground also while the alert shows.
    const { runner, requests } = fakeRunner({
      state: { state: 'runningForeground' },
      [`tree ${SPRINGBOARD}`]: [{ tree: NO_ALERT }, { tree: alertTree() }],
    })

    expect(
      await openUrlIos(context, runner, TARGET, EXPO_GO, URL, {
        alertWait: 2000,
      }),
    ).toEqual({ url: URL, alert: 'Open in “Expo Go”?' })
    expect(requests.filter(({ cmd }) => cmd === 'tap')).toHaveLength(1)
  })

  it('looks for the alert over the app in front once for each scheme', async () => {
    const { context } = fakeContext(byCommand({ [OPENURL]: {} }))
    const { runner, requests } = fakeRunner({
      state: { state: 'runningForeground' },
      [`tree ${SPRINGBOARD}`]: { tree: NO_ALERT },
    })
    const treeReads = () => requests.filter(({ cmd }) => cmd === 'tree').length

    expect(
      await openUrlIos(context, runner, TARGET, EXPO_GO, URL, {
        alertWait: 600,
      }),
    ).toEqual({ url: URL })
    const afterFirst = treeReads()
    expect(afterFirst).toBeGreaterThan(0)

    expect(
      await openUrlIos(context, runner, TARGET, EXPO_GO, URL, {
        alertWait: 600,
      }),
    ).toEqual({ url: URL })
    expect(treeReads()).toBe(afterFirst)
  })

  it('leaves a link alert for another app, with app_not_in_front', async () => {
    const { context } = fakeContext(
      byCommand({ [OPENURL]: {}, [APPINFO]: { stdout: appinfo('Probe') } }),
    )
    const { runner, requests } = fakeRunner({
      state: { state: 'notRunning' },
      [`tree ${SPRINGBOARD}`]: { tree: alertTree() },
    })

    await expect(
      openUrlIos(context, runner, TARGET, EXPO_GO, URL),
    ).rejects.toMatchObject({
      code: 'app_not_in_front',
      message:
        'iOS on iPhone 16 Pro asks "Open in “Expo Go”?", but host.exp.Exponent is "Probe", so loupe doesn\'t answer. Check the link, or answer the alert yourself.',
    })
    expect(requests.some(({ cmd }) => cmd === 'tap')).toBe(false)
  })

  it('goes on when simctl openurl hangs: the link opens all the same', async () => {
    const { context } = fakeContext(() => {
      throw new LoupeError('timeout', "xcrun didn't finish in 10 s.")
    })
    const { runner } = fakeRunner({
      state: [{ state: 'notRunning' }, { state: 'runningForeground' }],
    })

    expect(await openUrlIos(context, runner, TARGET, EXPO_GO, URL)).toEqual({
      url: URL,
    })
  })

  it('gives no_handler when no app opens the link', async () => {
    const { context } = fakeContext(
      byCommand({
        [OPENURL]: {
          code: 1,
          stderr:
            'An error was encountered processing the command (domain=NSOSStatusErrorDomain, code=-10814):\nThe operation couldn’t be completed.',
        },
      }),
    )
    const { runner, requests } = fakeRunner({})

    await expect(
      openUrlIos(context, runner, TARGET, EXPO_GO, URL),
    ).rejects.toMatchObject({
      code: 'no_handler',
      message: `No app on iPhone 16 Pro opens ${URL}.`,
    })
    // Only the front check before the link: no wait after it.
    expect(requests.map(({ cmd }) => cmd)).toEqual(['display', 'state'])
  })
})
