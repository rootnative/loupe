import { describe, expect, it } from 'vitest'
import { encodePng } from '../../core/png'
import { byCommand, fakeContext } from '../../testing/fake-exec'
import { recordedIosText } from '../../testing/fixtures'
import { type IosTarget } from '../select'
import { readExpoGoVersionIos, showInExpoGoIos } from './expo'
import { type RunnerClient, type RunnerRequest } from './runner-client'
import { APP_CONTAINER_TIMEOUT_MS } from './simctl'

const TARGET: IosTarget = {
  udid: 'AAAAAAAA-0000-4000-8000-000000000001',
  name: 'iPhone 16 Pro',
  os: 'iOS 18.6',
}
const EXPO_GO = 'host.exp.Exponent'
const SPRINGBOARD = 'com.apple.springboard'
const LINK = 'exp://127.0.0.1:8081/--/centred/defect'
const FRAME = { x: 0, y: 0, width: 402, height: 874 }
const FAST = { timeout: 2000, interval: 1, openAgain: 60_000 }

/** A tree that round 11 recorded (job `intel`). */
const recorded = (file: string): unknown =>
  (JSON.parse(recordedIosText(`intel/b/${file}`)) as { tree: unknown }).tree

const LOADING = () => recorded('open/screen-1.tree.json')
const DEV_MENU = () => recorded('open/screen-2.tree.json')
const APP = () => recorded('screens/centred-defect/portrait.tree.json')
const NO_ALERT = { type: 'application', frame: FRAME, children: [] }

/** The probe app's screen with no probe node. */
function withoutProbe(tree: unknown): unknown {
  type Node = { label?: string; children?: Node[] }
  const strip = (node: Node): Node => ({
    ...node,
    children: (node.children ?? [])
      .filter((child) => !child.label?.startsWith('loupe:'))
      .map(strip),
  })
  return strip(tree as Node)
}

const shot = () => ({
  png: encodePng({
    width: 2,
    height: 2,
    data: new Uint8Array(16).fill(255),
  }).toString('base64'),
})

/**
 * A simulator after `simctl openurl`: Springboard's link alert first (when
 * `alert`), and Expo Go in front once the alert has its answer. Expo Go
 * shows `screens` in order, one for each read, and the last one stays; or
 * what the function gives at each read.
 */
function expoRunner(screens: unknown[] | (() => unknown), alert = false) {
  const requests: RunnerRequest[] = []
  let alertShows = alert
  const runner: RunnerClient = {
    request: async (message) => {
      requests.push(message)
      const inFront = !alertShows
      switch (message.cmd) {
        case 'display':
          return message.app === EXPO_GO && inFront
            ? {
                ok: true,
                orientation: 'portrait',
                state: 'runningForeground',
                frame: FRAME,
                scale: 3,
              }
            : {
                ok: true,
                orientation: 'portrait',
                state: 'notRunning',
                scale: 3,
              }
        case 'tree':
          if (message.app === SPRINGBOARD) {
            return {
              ok: true,
              tree: alertShows
                ? recorded('open/link-alert.springboard.json')
                : NO_ALERT,
            }
          }
          if (typeof screens === 'function')
            return { ok: true, tree: screens() }
          return {
            ok: true,
            tree: screens.length > 1 ? screens.shift() : screens[0],
          }
        case 'tap':
          if (message.app === SPRINGBOARD) alertShows = false
          return { ok: true }
        case 'screenshot':
          return { ok: true, ...shot() }
        default:
          return { ok: true }
      }
    },
    close: () => undefined,
  }
  const taps = () => requests.filter(({ cmd }) => cmd === 'tap')
  return { runner, taps }
}

const simulator = () =>
  fakeContext(
    byCommand({
      [`xcrun simctl openurl ${TARGET.udid} ${LINK}`]: {},
      [`xcrun simctl appinfo ${TARGET.udid} ${EXPO_GO}`]: {
        stdout: '{\n    CFBundleDisplayName = "Expo Go";\n}\n',
      },
    }),
  )

describe('showInExpoGoIos', () => {
  it("answers iOS's link alert, waits through the loading screen, closes the developer menu, and finds the app on its route", async () => {
    const { context } = simulator()
    const { runner, taps } = expoRunner([LOADING(), DEV_MENU(), APP()], true)
    const shown = await showInExpoGoIos(context, runner, TARGET, {
      link: LINK,
      route: '/centred/defect',
      ...FAST,
    })

    expect(shown).toMatchObject({
      opens: 1,
      closed: ['dev-menu'],
      probe: { route: '/centred/defect' },
    })
    expect(taps()).toEqual([
      {
        cmd: 'tap',
        app: SPRINGBOARD,
        x: expect.closeTo(268.67, 1),
        y: expect.closeTo(481.33, 1),
      },
      // The developer menu's Close (xmark) at (350, 387.67) 36 × 36.
      {
        cmd: 'tap',
        app: EXPO_GO,
        x: expect.closeTo(368, 1),
        y: expect.closeTo(405.67, 1),
      },
    ])
  })

  it('takes an app with no probe once its screen keeps still', async () => {
    const { context } = simulator()
    const { runner } = expoRunner([LOADING(), withoutProbe(APP())])
    const shown = await showInExpoGoIos(context, runner, TARGET, {
      link: LINK,
      ...FAST,
    })

    expect(shown.probe).toBeUndefined()
    expect(shown.closed).toEqual([])
  })

  it('opens the link again while the loading screen stays, as round 11 needed after each restart', async () => {
    let opened = 0
    const { context } = fakeContext((call) => {
      if (call.args.join(' ') !== `simctl openurl ${TARGET.udid} ${LINK}`) {
        return undefined
      }
      opened += 1
      return {}
    })
    const { runner } = expoRunner(() => (opened < 2 ? LOADING() : APP()))
    const shown = await showInExpoGoIos(context, runner, TARGET, {
      link: LINK,
      route: '/centred/defect',
      ...FAST,
      openAgain: 20,
    })

    expect(shown).toMatchObject({
      opens: 2,
      reopens: ["Expo Go's loading screen"],
      probe: { route: '/centred/defect' },
    })
  })

  it('reads no Springboard tree while Expo Go runs in front with no window yet', async () => {
    // M3.12 on a busy Mac: Springboard's tree took more than 30 s. Here
    // the first two reads of Expo Go find no window; XCUITest says that
    // it runs in front.
    const { context } = simulator()
    const requests: RunnerRequest[] = []
    let reads = 0
    const runner: RunnerClient = {
      request: async (message) => {
        requests.push(message)
        if (message.cmd === 'state') {
          return { ok: true, state: 'runningForeground' }
        }
        if (message.cmd === 'display') {
          reads += 1
          return reads <= 2
            ? { ok: true, orientation: 'portrait', state: 'notRunning' }
            : {
                ok: true,
                orientation: 'portrait',
                state: 'runningForeground',
                frame: FRAME,
                scale: 3,
              }
        }
        if (message.cmd === 'tree') return { ok: true, tree: APP() }
        return { ok: true }
      },
      close: () => undefined,
    }

    const shown = await showInExpoGoIos(context, runner, TARGET, {
      link: LINK,
      route: '/centred/defect',
      ...FAST,
    })

    expect(shown.probe).toMatchObject({ route: '/centred/defect' })
    expect(
      requests.filter(({ cmd, app }) => cmd === 'tree' && app === SPRINGBOARD),
    ).toEqual([])
  })

  it('waits for the probe when the app had one before the stop', async () => {
    // M3.12: expo-rtl took a screen a moment before the app with its probe
    // as the app. With the probe seen before, a screen with no probe is
    // not the app yet, also when it keeps still.
    const { context } = simulator()
    const noProbe = () => withoutProbe(APP())
    const { runner } = expoRunner([noProbe(), noProbe(), noProbe(), APP()])
    const shown = await showInExpoGoIos(context, runner, TARGET, {
      link: LINK,
      route: '/centred/defect',
      ...FAST,
      probe: true,
    })

    expect(shown.probe).toMatchObject({ route: '/centred/defect' })
  })

  it("waits through Expo Go's blank screen that holds only the app's name", async () => {
    // M3.12, after each restart of a fresh app with no probe: a white
    // screen whose tree has one hidden text, the app's name.
    const blank = {
      type: 'application',
      frame: FRAME,
      children: [
        {
          type: 'window',
          frame: FRAME,
          children: [
            {
              type: 'staticText',
              label: 'my-app',
              frame: { x: 111, y: 425, width: 180.33, height: 24 },
            },
          ],
        },
      ],
    }
    const { context } = simulator()
    const { runner } = expoRunner([blank])
    const open = (appName?: string) =>
      showInExpoGoIos(context, runner, TARGET, {
        link: LINK,
        ...FAST,
        timeout: 300,
        appName,
      })

    await expect(open('my-app')).rejects.toMatchObject({
      code: 'timeout',
      message: expect.stringContaining(
        'The last read: a screen with no text, label or touch yet.',
      ),
    })
    // With no name, the blank screen keeps still and counts as the app.
    expect(await open()).toMatchObject({ opens: 1 })
  })

  it('opens the link again while the blank screen stays', async () => {
    // M3.12: Expo Go kept the blank screen for 257 s with one open.
    let opened = 0
    const { context } = fakeContext((call) => {
      const args = call.args.join(' ')
      if (args === `simctl openurl ${TARGET.udid} ${LINK}`) {
        opened += 1
        return {}
      }
      return undefined
    })
    const blank = {
      type: 'application',
      frame: FRAME,
      children: [{ type: 'other', frame: FRAME }],
    }
    const { runner } = expoRunner(() => (opened < 2 ? blank : APP()))
    const shown = await showInExpoGoIos(context, runner, TARGET, {
      link: LINK,
      route: '/centred/defect',
      ...FAST,
      openAgain: 20,
    })

    expect(shown).toMatchObject({
      opens: 2,
      reopens: ['a screen with no text, label or touch yet'],
    })
  })

  /**
   * The app with no probe, whose screen changes at each screenshot, and a
   * count of each `simctl openurl` of `link`.
   */
  function movingApp(link: string) {
    const opens = { count: 0 }
    const { context } = fakeContext((call) => {
      if (call.args.join(' ') !== `simctl openurl ${TARGET.udid} ${link}`) {
        return undefined
      }
      opens.count += 1
      return {}
    })
    let shots = 0
    const shotOf = (value: number) => ({
      png: encodePng({
        width: 2,
        height: 2,
        data: new Uint8Array(16).fill(value),
      }).toString('base64'),
    })
    const runner: RunnerClient = {
      request: async (message) => {
        if (message.cmd === 'display') {
          return {
            ok: true,
            orientation: 'portrait',
            state: 'runningForeground',
            frame: FRAME,
            scale: 3,
          }
        }
        if (message.cmd === 'tree') {
          return { ok: true, tree: withoutProbe(APP()) }
        }
        if (message.cmd === 'screenshot') {
          shots += 1
          return { ok: true, ...shotOf(shots % 2 ? 0 : 255) }
        }
        return { ok: true }
      },
      close: () => undefined,
    }
    return { context, runner, opens }
  }

  it('gives not_idle when an app with no probe keeps moving, and opens the link again on the way', async () => {
    // M3.12: the fresh app's home screen, whose logo moves, took the whole
    // time limit in one wait, after the link to another route was lost.
    const { context, runner, opens } = movingApp(LINK)

    await expect(
      showInExpoGoIos(context, runner, TARGET, {
        link: LINK,
        ...FAST,
        timeout: 400,
        openAgain: 50,
      }),
    ).rejects.toMatchObject({
      code: 'not_idle',
      message: expect.stringContaining('the app has no probe'),
    })
    expect(opens.count).toBeGreaterThan(1)
  })

  it('takes a moving app with no probe after one pass when the link is to the root', async () => {
    // The home screen of a new Expo app animates a glow for 4 minutes, and
    // each open of the root link only showed it again.
    const root = 'exp://127.0.0.1:8081'
    const { context, runner, opens } = movingApp(root)

    const shown = await showInExpoGoIos(context, runner, TARGET, {
      link: root,
      ...FAST,
      timeout: 400,
      openAgain: 50,
    })

    expect(shown).toMatchObject({ opens: 1, reopens: [], closed: [] })
    expect(shown.probe).toBeUndefined()
    expect(opens.count).toBe(1)
  })

  it('gives timeout with the last screen it saw', async () => {
    const { context } = simulator()
    const { runner } = expoRunner([LOADING()])

    await expect(
      showInExpoGoIos(context, runner, TARGET, {
        link: LINK,
        ...FAST,
        timeout: 50,
      }),
    ).rejects.toMatchObject({
      code: 'timeout',
      message: expect.stringContaining(
        "The last read: Expo Go's loading screen.",
      ),
    })
  })
})

describe("showInExpoGoIos and Expo Go's error page", () => {
  // Written by hand from Expo Go's ErrorScreenView.swift (SDK 58): no run
  // has recorded the page yet. The view before it has the same texts.
  const text = (label: string, y: number) => ({
    type: 'staticText',
    label,
    frame: { x: 16, y, width: 370, height: 30 },
  })
  const button = (label: string, y: number) => ({
    type: 'button',
    label,
    frame: { x: 16, y, width: 370, height: 48 },
    children: [text(label, y)],
  })
  const screen = (texts: string[], buttons: string[]) => ({
    type: 'application',
    frame: FRAME,
    children: [
      {
        type: 'window',
        frame: FRAME,
        children: [
          {
            type: 'scrollView',
            frame: FRAME,
            children: texts.map((label, index) => text(label, 90 + 40 * index)),
          },
          ...buttons.map((label, index) => button(label, 700 + 56 * index)),
        ],
      },
    ],
  })
  const TITLE = 'There was a problem loading "My App".'
  const failed = screen(
    [TITLE, 'Could not connect to the server.'],
    ['Try again', 'Go home'],
  )
  const run = async (screens: unknown[]) => {
    const { context, calls } = fakeContext(
      byCommand({
        [`xcrun simctl openurl ${TARGET.udid} ${LINK}`]: {},
        [`xcrun simctl terminate ${TARGET.udid} ${EXPO_GO}`]: {},
      }),
    )
    const { runner } = expoRunner(screens)
    const count = (word: string) =>
      calls.filter(({ args }) => args.includes(word)).length
    const shown = showInExpoGoIos(context, runner, TARGET, {
      link: LINK,
      ...FAST,
    })
    return {
      shown,
      opens: () => count('openurl'),
      stops: () => count('terminate'),
    }
  }

  it('stops Expo Go and opens the link once more', async () => {
    const { shown, opens, stops } = await run([failed, LOADING(), APP()])

    expect(await shown).toMatchObject({
      opens: 2,
      reopens: [
        `Expo Go's error page: ${JSON.stringify(`${TITLE} Could not connect to the server.`)}`,
      ],
      probe: { route: '/centred/defect' },
    })
    expect([opens(), stops()]).toEqual([2, 1])
  })

  it('gives the text of the page when it comes again', async () => {
    const { shown, opens } = await run([failed])

    await expect(shown).rejects.toMatchObject({
      code: 'tool_failed',
      message: `Expo Go shows its error page, not the app: ${JSON.stringify(`${TITLE} Could not connect to the server.`)}. loupe stopped Expo Go and opened ${LINK} again, and the page came back. Read the log of Metro for the cause.`,
    })
    expect(opens()).toBe(2)
  })

  it('does not try again when the page has no button for it', async () => {
    const { shown, opens, stops } = await run([
      screen(
        ['Project is incompatible with this version of Expo Go', 'Update it.'],
        ['Go home'],
      ),
    ])

    await expect(shown).rejects.toMatchObject({
      code: 'tool_failed',
      message: expect.stringContaining(
        'Project is incompatible with this version of Expo Go Update it.',
      ),
    })
    expect([opens(), stops()]).toEqual([1, 0])
  })

  it("takes an app's own screen with the same buttons for the app", async () => {
    const { shown } = await run([
      screen(['This screen does not exist.'], ['Try again', 'Go home']),
    ])

    expect(await shown).toMatchObject({ opens: 1, reopens: [] })
  })
})

describe('showInExpoGoIos, an app on another route', () => {
  /** The probe app's screen, with its probe on `route`. */
  const onRoute = (route: string): unknown =>
    JSON.parse(
      JSON.stringify(APP()).replace(
        '\\"route\\":\\"/centred/defect\\"',
        `\\"route\\":\\"${route}\\"`,
      ),
    )

  it('stops Expo Go when the link keeps the app on another route, then opens it again', async () => {
    const { context, calls } = fakeContext(
      byCommand({
        [`xcrun simctl openurl ${TARGET.udid} ${LINK}`]: {},
        [`xcrun simctl terminate ${TARGET.udid} ${EXPO_GO}`]: {},
      }),
    )
    const other = onRoute('/typography')
    const { runner } = expoRunner([other, other, other, APP()])

    const shown = await showInExpoGoIos(context, runner, TARGET, {
      link: LINK,
      route: '/centred/defect',
      ...FAST,
      openAgain: 0,
    })

    expect(shown).toMatchObject({ restartedFrom: '/typography', opens: 4 })
    expect(shown.probe?.route).toBe('/centred/defect')
    expect(calls.filter(({ args }) => args.includes('terminate'))).toHaveLength(
      1,
    )
  })

  it('says where the app sends the link when it keeps another route after the stop', async () => {
    const { context } = fakeContext(
      byCommand({
        [`xcrun simctl openurl ${TARGET.udid} ${LINK}`]: {},
        [`xcrun simctl terminate ${TARGET.udid} ${EXPO_GO}`]: {},
      }),
    )
    const { runner } = expoRunner(() => onRoute('/typography'))

    await expect(
      showInExpoGoIos(context, runner, TARGET, {
        link: LINK,
        route: '/centred/defect',
        ...FAST,
        timeout: 300,
        openAgain: 0,
      }),
    ).rejects.toMatchObject({
      code: 'timeout',
      message: expect.stringContaining(
        'loupe stopped Expo Go and opened the link again, and the app still showed /typography: the app can send this link to another route.',
      ),
    })
  })
})

describe('readExpoGoVersionIos', () => {
  it('reads the version of Expo Go', async () => {
    const { context, calls } = fakeContext(
      byCommand({
        [`xcrun simctl get_app_container ${TARGET.udid} ${EXPO_GO}`]: {
          stdout: '/path/Exponent.app\n',
        },
        'plutil -extract CFBundleShortVersionString raw -o - /path/Exponent.app/Info.plist':
          { stdout: '58.0.7\n' },
      }),
    )

    expect(await readExpoGoVersionIos(context, TARGET)).toBe('58.0.7')
    // After a cold boot this step can take more than a tool call's 30 s.
    expect(calls[0]?.options?.timeout).toBe(APP_CONTAINER_TIMEOUT_MS)
  })

  it("gives no version when Info.plist doesn't have one", async () => {
    const { context } = fakeContext(
      byCommand({
        [`xcrun simctl get_app_container ${TARGET.udid} ${EXPO_GO}`]: {
          stdout: '/path/Exponent.app\n',
        },
        'plutil -extract CFBundleShortVersionString raw -o - /path/Exponent.app/Info.plist':
          { code: 1, stderr: 'No value at that key path\n' },
      }),
    )

    expect(await readExpoGoVersionIos(context, TARGET)).toBeUndefined()
  })

  it('gives no_handler with no Expo Go, and how to install it', async () => {
    const { context } = fakeContext(
      byCommand({
        [`xcrun simctl get_app_container ${TARGET.udid} ${EXPO_GO}`]: {
          code: 2,
          stderr: 'No such file or directory',
        },
      }),
    )

    await expect(readExpoGoVersionIos(context, TARGET)).rejects.toMatchObject({
      code: 'no_handler',
      message:
        'Expo Go isn\'t on iPhone 16 Pro. Ask the user to install it: press "i" in "npx expo start", and the Expo CLI installs the Expo Go of the app\'s SDK.',
    })
  })
})
