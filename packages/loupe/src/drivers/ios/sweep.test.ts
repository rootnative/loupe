import { existsSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import { encodePng } from '../../core/png'
import { RECORD_PATH } from '../../expo/app-config'
import { byCommand, fakeContext } from '../../testing/fake-exec'
import { fakeFetch } from '../../testing/fake-fetch'
import {
  liveManifest,
  PROBE_APP_JSON,
  removeExpoProjects,
  tempExpoProject,
} from '../../testing/expo-project'
import { recordedIosText } from '../../testing/fixtures'
import { fakeRunner } from '../../testing/ios-runner'
import { metroRoutes } from '../../testing/metro'
import { type IosTarget } from '../select'
import { iosSweepDriver } from './sweep'

afterAll(removeExpoProjects)

const TARGET: IosTarget = {
  udid: 'AAAAAAAA-0000-4000-8000-000000000001',
  name: 'iPhone 16 Pro',
  os: 'iOS 18.6',
}
const SAFARI = 'com.apple.mobilesafari'
const EXPO_GO = 'host.exp.Exponent'
const LINK = 'exp://127.0.0.1:8081/--/centred/defect'
const APPEARANCE = `xcrun simctl ui ${TARGET.udid} appearance`
const TIMING = { waitTimeout: 1000 }
const SPRINGBOARD = 'com.apple.springboard'
const APPINFO = `xcrun simctl appinfo ${TARGET.udid} ${EXPO_GO}`

/** Springboard's tree with the link alert, from round 11 (job `intel`). */
const alertTree = () =>
  (
    JSON.parse(recordedIosText('intel/b/open/link-alert.springboard.json')) as {
      tree: unknown
    }
  ).tree

/** `simctl appinfo` prints the app's Info.plist as an old-style plist. */
const appinfo = (name: string) =>
  `{\n    CFBundleDisplayName = "${name}";\n    CFBundleIdentifier = "${EXPO_GO}";\n}\n`

/** A 2 × 2 PNG of one grey, as the runner's answer. */
function grey(value: number) {
  const data = new Uint8Array(16).fill(value)
  for (let alpha = 3; alpha < 16; alpha += 4) data[alpha] = 255
  return { png: encodePng({ width: 2, height: 2, data }).toString('base64') }
}

const display = (orientation: string, width: number, height: number) => ({
  orientation,
  state: 'runningForeground',
  frame: { x: 0, y: 0, width, height },
  scale: 3,
})

describe('iosSweepDriver', () => {
  it('reads the look: the device orientation and the appearance', async () => {
    const { context } = fakeContext(
      byCommand({ [APPEARANCE]: { stdout: 'dark\n' } }),
    )
    const { runner } = fakeRunner({ orientation: { orientation: 'unknown' } })
    const driver = iosSweepDriver(context, runner, TARGET, SAFARI, [], TIMING)

    expect(await driver.look()).toEqual({
      orientation: 'portrait',
      theme: 'dark',
    })
  })

  it('turns the screen only when it differs', async () => {
    const { context } = fakeContext(byCommand({}))
    const { runner, requests } = fakeRunner({
      // The check of each rotate, then rotateIos's own read before and
      // after its turn.
      display: [
        display('landscapeLeft', 874, 402),
        display('landscapeLeft', 874, 402),
        display('landscapeLeft', 874, 402),
        display('portrait', 402, 874),
      ],
      // The home screen doesn't show: its read keeps the list in order.
      'display com.apple.springboard': {},
    })
    const driver = iosSweepDriver(context, runner, TARGET, SAFARI, [], TIMING)

    await driver.rotate('landscape-left')
    expect(requests.filter(({ cmd }) => cmd === 'orientation')).toEqual([])

    await driver.rotate('portrait')
    expect(requests.filter(({ cmd }) => cmd === 'orientation')).toEqual([
      { cmd: 'orientation', set: 'portrait' },
    ])
  })

  it("reads the route of the app's probe", async () => {
    const { context } = fakeContext(byCommand({}))
    const { runner } = fakeRunner({
      display: display('portrait', 402, 874),
      tree: { tree: probeApp('ltr') },
    })
    const driver = iosSweepDriver(context, runner, TARGET, EXPO_GO, [], TIMING)

    expect(await driver.probeRoute()).toBe('/centred/defect')
  })

  it('waits for an element, and gives none when it does not come', async () => {
    const { context } = fakeContext(byCommand({}))
    const { runner } = fakeRunner({
      display: display('portrait', 402, 874),
      tree: { tree: probeApp('ltr') },
    })
    const driver = iosSweepDriver(context, runner, TARGET, EXPO_GO, [], {
      waitTimeout: 300,
    })

    const found = await driver.waitForElement({ by: 'label', value: 'Back' })
    expect(found.element).toMatchObject({ label: 'Back' })
    const missing = await driver.waitForElement({ by: 'label', value: 'Map' })
    expect(missing).not.toHaveProperty('element')
    expect(missing.ms).toBeGreaterThanOrEqual(300)
  })

  it('answers a link alert that shows late, while the probe shows another route', async () => {
    const { context } = fakeContext(
      byCommand({ [APPINFO]: { stdout: appinfo('Expo Go') } }),
    )
    const { runner, requests } = fakeRunner({
      display: display('portrait', 402, 874),
      [`tree ${EXPO_GO}`]: { tree: probeApp('ltr') },
      [`tree ${SPRINGBOARD}`]: { tree: alertTree() },
    })
    const driver = iosSweepDriver(context, runner, TARGET, EXPO_GO, [], TIMING)

    expect(await driver.probeRoute('/inset/defect')).toBe('/centred/defect')
    expect(requests.find(({ cmd }) => cmd === 'tap')).toMatchObject({
      app: SPRINGBOARD,
    })
  })

  it("doesn't look for the link alert when the probe shows the route", async () => {
    const { context } = fakeContext(byCommand({}))
    const { runner, requests } = fakeRunner({
      display: display('portrait', 402, 874),
      [`tree ${EXPO_GO}`]: { tree: probeApp('ltr') },
      [`tree ${SPRINGBOARD}`]: { tree: alertTree() },
    })
    const driver = iosSweepDriver(context, runner, TARGET, EXPO_GO, [], TIMING)

    expect(await driver.probeRoute('/centred/defect/')).toBe('/centred/defect')
    expect(await driver.probeRoute()).toBe('/centred/defect')
    expect(
      requests.filter(({ cmd, app }) => cmd === 'tree' && app === SPRINGBOARD),
    ).toEqual([])
  })

  it("sends the link again, twice at most, when the route doesn't come after loupe answers the alert of the link", async () => {
    const { context, calls } = linkSimulator()
    const { runner } = fakeRunner({
      ...appInFront(),
      [`tree ${SPRINGBOARD}`]: [{ tree: alertTree() }, { tree: {} }],
    })
    const driver = iosSweepDriver(context, runner, TARGET, EXPO_GO, [], {
      ...TIMING,
      resendAfter: 0,
    })

    await driver.open(INSET_LINK, { cold: false })
    expect(await driver.probeRoute('/inset/defect')).toBe('/centred/defect')
    expect(await driver.probeRoute('/inset/defect')).toBe('/centred/defect')
    expect(await driver.probeRoute('/inset/defect')).toBe('/centred/defect')
    expect(simctlOf(calls).filter(isOpenUrl)).toEqual([
      `openurl ${TARGET.udid} ${INSET_LINK}`,
      `openurl ${TARGET.udid} ${INSET_LINK}`,
      `openurl ${TARGET.udid} ${INSET_LINK}`,
    ])
  })

  it('sends the link again after a late alert too', async () => {
    const { context, calls } = linkSimulator()
    const { runner } = fakeRunner({
      // The app isn't in front before the link, so the open doesn't look
      // for the alert.
      ...appInFront([{ home: true }, { home: false }]),
      [`tree ${SPRINGBOARD}`]: [{ tree: alertTree() }, { tree: {} }],
    })
    const driver = iosSweepDriver(context, runner, TARGET, EXPO_GO, [], {
      ...TIMING,
      resendAfter: 0,
    })

    await driver.open(INSET_LINK, { cold: false })
    expect(simctlOf(calls).filter(isOpenUrl)).toHaveLength(1)
    // The answer to the late alert sends nothing.
    await driver.probeRoute('/inset/defect')
    expect(simctlOf(calls).filter(isOpenUrl)).toHaveLength(1)
    await driver.probeRoute('/inset/defect')
    expect(simctlOf(calls).filter(isOpenUrl)).toHaveLength(2)
  })

  it('sends the link again when no alert came, as Expo Go gives none', async () => {
    const { context, calls } = linkSimulator()
    const { runner } = fakeRunner({
      ...appInFront([{ home: true }, { home: false }]),
      [`tree ${SPRINGBOARD}`]: { tree: {} },
    })
    const driver = iosSweepDriver(context, runner, TARGET, EXPO_GO, [], {
      ...TIMING,
      resendAfter: 0,
    })

    await driver.open(INSET_LINK, { cold: false })
    await driver.probeRoute('/inset/defect')
    expect(simctlOf(calls).filter(isOpenUrl)).toHaveLength(2)
  })

  it('waits resendAfter after the link before it sends the link again', async () => {
    const { context, calls } = linkSimulator()
    const { runner } = fakeRunner({
      ...appInFront([{ home: true }, { home: false }]),
      [`tree ${SPRINGBOARD}`]: { tree: {} },
    })
    const driver = iosSweepDriver(context, runner, TARGET, EXPO_GO, [], {
      ...TIMING,
      resendAfter: 60_000,
    })

    await driver.open(INSET_LINK, { cold: false })
    await driver.probeRoute('/inset/defect')
    await driver.probeRoute('/inset/defect')
    expect(simctlOf(calls).filter(isOpenUrl)).toHaveLength(1)
  })

  it('sends a new link afresh: the count of sends starts again', async () => {
    const { context, calls } = linkSimulator()
    const { runner } = fakeRunner({
      ...appInFront([{ home: true }, { home: false }]),
      [`tree ${SPRINGBOARD}`]: { tree: {} },
    })
    const driver = iosSweepDriver(context, runner, TARGET, EXPO_GO, [], {
      ...TIMING,
      resendAfter: 0,
    })

    await driver.open(INSET_LINK, { cold: false })
    for (let read = 0; read < 3; read++) {
      await driver.probeRoute('/inset/defect')
    }
    expect(simctlOf(calls).filter(isOpenUrl)).toHaveLength(3)
    await driver.open(INSET_LINK, { cold: false })
    await driver.probeRoute('/inset/defect')
    expect(simctlOf(calls).filter(isOpenUrl)).toHaveLength(5)
  })

  it('takes the screen before a link, and waits until it changes', async () => {
    const { context } = fakeContext(byCommand({}))
    const { runner } = fakeRunner({
      display: display('portrait', 402, 874),
      screenshot: [grey(10), grey(10), grey(20)],
    })
    const driver = iosSweepDriver(context, runner, TARGET, EXPO_GO, [], TIMING)

    const before = await driver.screenBefore()

    expect(await before?.changed()).toMatchObject({
      changed: true,
      frames: 2,
    })
  })

  it('stops the app for a reload, so the next link starts it', async () => {
    const { context, calls } = fakeContext(
      byCommand({ [`xcrun simctl terminate ${TARGET.udid} ${SAFARI}`]: {} }),
    )
    const { runner } = fakeRunner({})
    const driver = iosSweepDriver(context, runner, TARGET, SAFARI, [], TIMING)

    await driver.reload()
    expect(calls.map(({ args }) => args.join(' '))).toEqual([
      `simctl terminate ${TARGET.udid} ${SAFARI}`,
    ])
  })

  it('puts the device orientation and the appearance back', async () => {
    const { context, calls } = fakeContext(
      byCommand({
        [APPEARANCE]: [{ stdout: 'dark\n' }, { stdout: 'light\n' }],
        [`${APPEARANCE} light`]: {},
      }),
    )
    const { runner, requests } = fakeRunner({
      orientation: { orientation: 'landscapeLeft' },
    })
    const driver = iosSweepDriver(context, runner, TARGET, SAFARI, [], TIMING)

    expect(
      await driver.restore(
        { orientation: 'portrait', theme: 'light' },
        { orientation: true, theme: true, direction: false },
      ),
    ).toEqual([])
    expect(requests).toContainEqual({ cmd: 'orientation', set: 'portrait' })
    expect(calls.map(({ args }) => args.slice(3).join(' '))).toContain(
      'appearance light',
    )
  })

  it('needs the Metro of the app for a direction in Expo Go', async () => {
    const { context } = fakeContext(byCommand({}))
    const { runner } = fakeRunner({})
    const driver = iosSweepDriver(context, runner, TARGET, EXPO_GO, [], TIMING)

    await expect(driver.setDirection('rtl')).rejects.toMatchObject({
      code: 'invalid_input',
      message: 'A sweep with direction in Expo Go needs the Metro of the app.',
    })
  })

  it('turns RTL on in app.json, stops Expo Go, opens the next link cold until the probe shows RTL, and puts it all back', async () => {
    const root = tempExpoProject()
    const { context, calls } = expoGoSimulator()
    const { fetch } = fakeFetch({ ...metroRoutes(), '/': liveManifest(root) })
    const metro = { context: { ...context, fetch }, port: 8081 }
    const { runner, requests } = fakeRunner({
      display: display('portrait', 402, 874),
      tree: [
        { tree: probeApp('rtl') },
        { tree: probeApp('rtl') },
        { tree: probeApp('ltr') },
      ],
    })
    const driver = iosSweepDriver(
      context,
      runner,
      TARGET,
      EXPO_GO,
      [],
      TIMING,
      metro,
    )

    expect(await driver.setDirection('rtl')).toEqual({ restarted: true })
    const appJson = JSON.parse(
      readFileSync(path.join(root, 'app.json'), 'utf8'),
    )
    expect(appJson.expo.extra).toMatchObject({
      supportsRTL: true,
      forcesRTL: true,
    })
    expect(simctlOf(calls)).toEqual([`terminate ${TARGET.udid} ${EXPO_GO}`])

    await driver.open(LINK, { cold: true, direction: 'rtl' })
    // The cold open reads Expo Go's screen: no wait for the app state alone.
    expect(requests.some(({ cmd }) => cmd === 'state')).toBe(false)
    expect(simctlOf(calls).at(-1)).toBe(`openurl ${TARGET.udid} ${LINK}`)

    expect(
      await driver.restore(
        { orientation: 'portrait', theme: 'light' },
        { orientation: false, theme: false, direction: true },
      ),
    ).toEqual([])
    expect(readFileSync(path.join(root, 'app.json'), 'utf8')).toBe(
      PROBE_APP_JSON,
    )
    expect(existsSync(path.join(root, RECORD_PATH))).toBe(false)
    // The way back: one more stop, and the last link again, until LTR.
    expect(simctlOf(calls).slice(-2)).toEqual([
      `terminate ${TARGET.udid} ${EXPO_GO}`,
      `openurl ${TARGET.udid} ${LINK}`,
    ])
  })

  it("opens a stopped Expo Go with the app's name, so a blank screen with only that name isn't the app", async () => {
    const root = tempExpoProject()
    const { context } = expoGoSimulator()
    const { fetch } = fakeFetch({ ...metroRoutes(), '/': liveManifest(root) })
    const metro = { context: { ...context, fetch }, port: 8081 }
    const frame = { x: 0, y: 0, width: 402, height: 874 }
    const blank = {
      type: 'application',
      frame,
      children: [
        {
          type: 'window',
          frame,
          children: [
            {
              type: 'staticText',
              label: 'Probe app',
              frame: { x: 111, y: 425, width: 180.33, height: 24 },
            },
          ],
        },
      ],
    }
    const { runner, requests } = fakeRunner({
      display: display('portrait', 402, 874),
      tree: [{ tree: blank }, { tree: probeApp('ltr') }],
    })
    const driver = iosSweepDriver(
      context,
      runner,
      TARGET,
      EXPO_GO,
      [],
      TIMING,
      metro,
    )

    await driver.open(LINK, { cold: true })

    // The blank screen counts as loading: no still wait on it.
    expect(requests.some(({ cmd }) => cmd === 'screenshot')).toBe(false)
    expect(requests.filter(({ cmd }) => cmd === 'tree')).toHaveLength(2)
  })

  it('keeps Expo Go running when the direction is already there', async () => {
    const root = tempExpoProject()
    const { context, calls } = expoGoSimulator()
    const { fetch } = fakeFetch({ ...metroRoutes(), '/': liveManifest(root) })
    const { runner } = fakeRunner({})
    const driver = iosSweepDriver(
      context,
      runner,
      TARGET,
      EXPO_GO,
      [],
      TIMING,
      {
        context: { ...context, fetch },
        port: 8081,
      },
    )

    expect(await driver.setDirection('ltr')).toEqual({ restarted: false })
    expect(simctlOf(calls)).toEqual([])
  })
})

/** The simulator's answers to a stop of Expo Go and to the link. */
function expoGoSimulator() {
  return fakeContext(
    byCommand({
      [`xcrun simctl terminate ${TARGET.udid} ${EXPO_GO}`]: {},
      [`xcrun simctl openurl ${TARGET.udid} ${LINK}`]: {},
    }),
  )
}

const INSET_LINK = 'exp://127.0.0.1:8081/--/inset/defect'

/** The simulator's answers to the app's name and to the inset link. */
function linkSimulator() {
  return fakeContext(
    byCommand({
      [APPINFO]: { stdout: appinfo('Expo Go') },
      [`xcrun simctl openurl ${TARGET.udid} ${INSET_LINK}`]: {},
    }),
  )
}

/**
 * Expo Go in front on `/centred/defect`, with Springboard's `home` answers
 * in order.
 */
function appInFront(home: { home: boolean }[] = [{ home: false }]) {
  return {
    display: display('portrait', 402, 874),
    'display com.apple.springboard': home,
    state: { state: 'runningForeground' },
    [`tree ${EXPO_GO}`]: { tree: probeApp('ltr') },
  }
}

const isOpenUrl = (call: string) => call.startsWith('openurl ')

const simctlOf = (calls: { file: string; args: string[] }[]) =>
  calls
    .filter(({ file, args }) => file === 'xcrun' && args[0] === 'simctl')
    .map(({ args }) => args.slice(1).join(' '))

/**
 * Round 11's `/centred/defect` in Expo Go, with the probe's direction set
 * to `direction`.
 */
function probeApp(direction: 'ltr' | 'rtl'): unknown {
  const text = recordedIosText(
    'intel/b/screens/centred-defect/portrait.tree.json',
  )
  const { tree } = JSON.parse(text) as { tree: unknown }
  return JSON.parse(
    JSON.stringify(tree).replaceAll(
      '\\"direction\\":\\"ltr\\"',
      `\\"direction\\":\\"${direction}\\"`,
    ),
  )
}
