import { describe, expect, it } from 'vitest'
import { LoupeError } from '../../core/errors'
import { type UiNode } from '../../core/ui'
import {
  byCommand,
  type FakeCall,
  type FakeRun,
  fakeContext,
} from '../../testing/fake-exec'
import {
  chromeDisplays,
  pageServiceRuns,
  settingsChanges,
} from '../../testing/chrome'
import { API_LEVELS, recorded, recordedText } from '../../testing/fixtures'
import { selectAndroidDevice } from './devices'
import { CHROME_PAGE_READS, readAndroidUi, TRANSIENT_RETRIES } from './ui'

const ADB = 'adb -s emulator-5554'
const SCALE = 2.625

// uiautomator gives this while a window changes, often on a busy device.
const NO_ROOT = 'ERROR: null root node returned by UiTestAutomationBridge.\n'

function dumpsOf(calls: readonly FakeCall[]): number {
  return calls.filter((call) => call.args.includes('uiautomator')).length
}

function emulator(
  level: number,
  displayDump: string,
  dump: FakeRun | readonly FakeRun[],
) {
  const api = `api-${level}`
  const { context, calls } = fakeContext(
    byCommand({
      'adb devices -l': recorded(`${api}/host/adb-devices-l.txt`),
      [`${ADB} shell getprop`]: recorded(`${api}/device/getprop.txt`),
      [`${ADB} shell dumpsys window displays`]: recorded(
        `${api}/${displayDump}`,
      ),
      [`${ADB} exec-out uiautomator dump /dev/tty`]: dump,
    }),
  )
  return { calls, target: () => selectAndroidDevice(context) }
}

function settings(level: number) {
  return emulator(
    level,
    'none/rotation-1/settings/dumpsys-window-displays.txt',
    recorded(`api-${level}/none/rotation-1/settings.ui-tty.txt`),
  )
}

function everyNode(nodes: readonly UiNode[]): UiNode[] {
  return nodes.flatMap((node) => [node, ...everyNode(node.children ?? [])])
}

/** The bounds in px of "Network & internet", and the counts in each dump. */
const RECORDED = [
  { level: 30, title: [189, 630, 534, 687], nodes: 49, clickable: 7 },
  { level: 33, title: [317, 759, 753, 830], nodes: 33, clickable: 4 },
  { level: 34, title: [317, 759, 753, 830], nodes: 33, clickable: 4 },
  { level: 35, title: [317, 759, 753, 830], nodes: 33, clickable: 4 },
  { level: 36, title: [338, 605, 774, 676], nodes: 39, clickable: 5 },
] as const

it('has a row for each recorded API level', () => {
  expect(RECORDED.map((row) => row.level)).toEqual(API_LEVELS)
})

describe.each(RECORDED)('readAndroidUi, on API $level', (recording) => {
  it('reads every node, with frames in dp', async () => {
    const { level, nodes, clickable } = recording
    const [left, top, right, bottom] = recording.title
    const { target } = settings(level)

    const ui = await readAndroidUi(await target())
    const all = everyNode(ui.nodes)

    expect(ui.app).toBe('com.android.settings')
    expect(ui.display).toMatchObject({ orientation: 'landscape-left' })
    expect(all).toHaveLength(nodes)
    expect(all.filter((node) => node.clickable)).toHaveLength(clickable)
    expect(all.find((node) => node.text === 'Network & internet')).toEqual({
      type: 'android.widget.TextView',
      text: 'Network & internet',
      id: 'android:id/title',
      frame: {
        x: left / SCALE,
        y: top / SCALE,
        width: (right - left) / SCALE,
        height: (bottom - top) / SCALE,
      },
    })
  })
})

describe('readAndroidUi', () => {
  it('reads a system sheet in place of the app below it', async () => {
    const { target } = emulator(
      36,
      'none/rotation-3/settings/dumpsys-window-displays.txt',
      recorded('api-36/extra/share.ui-tty.txt'),
    )

    const ui = await readAndroidUi(await target())

    expect(ui.app).toBe('android')
    expect(ui.display.orientation).toBe('landscape-right')
  })

  it('fails when the screen turned during the dump', async () => {
    const { target } = emulator(
      36,
      'none/rotation-1/settings/dumpsys-window-displays.txt',
      recorded('api-36/extra/share.ui-tty.txt'),
    )

    await expect(readAndroidUi(await target())).rejects.toMatchObject({
      code: 'tool_failed',
      message: expect.stringContaining('turned'),
    })
  })

  // No recording has these outputs. The lines are the ones that
  // uiautomator's dump command prints.
  it('gives not_idle when the screen never keeps still', async () => {
    const { target } = emulator(
      36,
      'none/rotation-1/settings/dumpsys-window-displays.txt',
      { stdout: 'ERROR: could not get idle state.\n' },
    )

    await expect(readAndroidUi(await target())).rejects.toMatchObject({
      code: 'not_idle',
    })
  })

  it('gives the first line of other output with no tree, after it reads again', async () => {
    const { calls, target } = emulator(
      36,
      'none/rotation-1/settings/dumpsys-window-displays.txt',
      { stdout: `\n${NO_ROOT}` },
    )

    await expect(readAndroidUi(await target())).rejects.toMatchObject({
      code: 'tool_failed',
      message:
        'uiautomator on emulator-5554 gave no tree: ERROR: null root node returned by UiTestAutomationBridge.',
    })
    expect(dumpsOf(calls)).toBe(1 + TRANSIENT_RETRIES)
  })

  it('reads again past a tree that a busy device failed to give', async () => {
    const { calls, target } = emulator(
      36,
      'none/rotation-1/settings/dumpsys-window-displays.txt',
      [
        { stdout: NO_ROOT },
        recorded('api-36/none/rotation-1/settings.ui-tty.txt'),
      ],
    )

    const ui = await readAndroidUi(await target())

    expect(ui.nodes.length).toBeGreaterThan(0)
    expect(dumpsOf(calls)).toBe(2)
  })

  it("doesn't read again after an adb call over its time limit", async () => {
    const table = byCommand({
      'adb devices -l': recorded('api-36/host/adb-devices-l.txt'),
      [`${ADB} shell getprop`]: recorded('api-36/device/getprop.txt'),
      [`${ADB} shell dumpsys window displays`]: recorded(
        'api-36/none/rotation-1/settings/dumpsys-window-displays.txt',
      ),
    })
    const { context, calls } = fakeContext((call) => {
      if (call.args.includes('uiautomator')) {
        throw new LoupeError(
          'timeout',
          "adb didn't finish in 30 s, so loupe stopped it.",
          { transient: true },
        )
      }
      return table(call)
    })

    await expect(
      readAndroidUi(await selectAndroidDevice(context)),
    ).rejects.toMatchObject({ code: 'timeout' })
    expect(dumpsOf(calls)).toBe(1)
  })

  it('says that a screen that never keeps still also stops a tree read, with no dialog in focus', async () => {
    const table = byCommand({
      'adb devices -l': recorded('api-36/host/adb-devices-l.txt'),
      [`${ADB} shell getprop`]: recorded('api-36/device/getprop.txt'),
      [`${ADB} shell dumpsys window displays`]: recorded(
        'api-36/none/rotation-1/settings/dumpsys-window-displays.txt',
      ),
    })
    const { context } = fakeContext((call) => {
      if (call.args.includes('uiautomator')) {
        throw new LoupeError(
          'timeout',
          "adb didn't finish in 30 s, so loupe stopped it.",
          { transient: true },
        )
      }
      return table(call)
    })

    await expect(
      readAndroidUi(await selectAndroidDevice(context)),
    ).rejects.toMatchObject({
      code: 'timeout',
      transient: true,
      message: expect.stringMatching(
        /^adb exec-out uiautomator didn't finish in 30 s, so loupe stopped it\. A device that just booted, or a busy one, can be this slow: a second try often works\. uiautomator also waits for a still screen, .* a second try fails the same way\. Then take a screenshot to see the screen, and touch by point\.$/,
      ),
    })
  })

  it('names an "isn\'t responding" dialog with the focus when a tree read runs out', async () => {
    const displays = recordedText(
      'api-36/none/rotation-1/settings/dumpsys-window-displays.txt',
    ).replace(
      /mCurrentFocus=Window\{(\S+) u0 [^}]+\}/,
      'mCurrentFocus=Window{$1 u0 Application Not Responding: com.android.systemui}',
    )
    const table = byCommand({
      'adb devices -l': recorded('api-36/host/adb-devices-l.txt'),
      [`${ADB} shell getprop`]: recorded('api-36/device/getprop.txt'),
      [`${ADB} shell dumpsys window displays`]: { stdout: displays },
    })
    const { context, calls } = fakeContext((call) => {
      if (call.args.includes('uiautomator')) {
        throw new LoupeError(
          'timeout',
          "adb didn't finish in 30 s, so loupe stopped it.",
          { transient: true },
        )
      }
      return table(call)
    })

    await expect(
      readAndroidUi(await selectAndroidDevice(context)),
    ).rejects.toMatchObject({
      code: 'timeout',
      message: expect.stringContaining(
        'an "isn\'t responding" dialog for com.android.systemui has the focus',
      ),
    })
    expect(calls.at(-1)).toMatchObject({
      args: ['-s', 'emulator-5554', 'shell', 'dumpsys', 'window', 'displays'],
      options: { timeout: 10_000 },
    })
  })

  it.each([
    ['at the end of its content', 0, true],
    ['with more content below', 40, undefined],
  ])('marks a scroll view %s, from the probe', async (_name, below, end) => {
    const report = JSON.stringify({
      v: 1,
      window: { width: 914.29, height: 411.43 },
      scale: 2.625,
      direction: 'ltr',
      origin: { x: 0, y: 0 },
      scrolls: [
        {
          frame: { x: 0, y: 0, width: 914.29, height: 411.43 },
          last: [{ id: 'save', height: 68.57, below }],
        },
      ],
    }).replaceAll('"', '&quot;')
    const { target } = emulator(
      36,
      'none/rotation-1/settings/dumpsys-window-displays.txt',
      {
        stdout: `<hierarchy rotation="1"><node class="android.widget.FrameLayout" package="com.example.app" bounds="[0,0][2400,1080]"><node class="android.widget.ScrollView" scrollable="true" bounds="[0,0][2400,1080]"><node class="android.widget.Button" resource-id="save" bounds="[42,900][2358,1080]" /></node><node class="android.view.View" content-desc="loupe:${report}" bounds="[0,0][3,3]" /></node></hierarchy>`,
      },
    )

    const { nodes } = await readAndroidUi(await target())

    expect(nodes[0]?.children?.[0]?.scrollable).toBe(true)
    expect(nodes[0]?.children?.[0]?.scrolledToEnd).toBe(end)
  })

  it('fails on a tree that is cut short', async () => {
    const { target } = emulator(
      36,
      'none/rotation-1/settings/dumpsys-window-displays.txt',
      {
        stdout: '<hierarchy rotation="1"><node index="0" bounds="[0,0][1,1]">',
      },
    )

    await expect(readAndroidUi(await target())).rejects.toMatchObject({
      code: 'tool_failed',
      message: expect.stringContaining("<node> isn't closed."),
    })
  })

  it('reads nothing while another app is in front', async () => {
    const { calls, target } = settings(36)

    await expect(
      readAndroidUi(await target(), 'com.example.app'),
    ).rejects.toMatchObject({ code: 'app_not_in_front' })
    expect(calls.some((call) => call.args.includes('uiautomator'))).toBe(false)
  })
})

/** The probe app in Expo Go, from the probe recorder (round 5). */
function probeApp(level: number, step: string, dump?: FakeRun) {
  return emulator(
    level,
    `probe/${step}/dumpsys-window-displays.txt`,
    dump ?? recorded(`api-${level}/probe/${step}/last.ui-tty.txt`),
  )
}

/**
 * The safe area in px in landscape-left with the hole cutout on the left.
 * API 30 has the 3-button navigation bar on the right; the later images
 * have the gesture bar at the bottom.
 */
function holeOnTheLeft(level: number): [number, number, number, number] {
  return level === 30 ? [74, 126, 0, 136] : [63, 0, 63, 136]
}

describe.each(API_LEVELS)(
  'readAndroidUi of the probe app, on API %i',
  (level) => {
    it("leaves the probe's node out, and gives its report", async () => {
      const { target } = probeApp(level, 'hole/rotation-1')
      const dump = recordedText(
        `api-${level}/probe/hole/rotation-1/last.ui-tty.txt`,
      )

      const ui = await readAndroidUi(await target())
      const all = everyNode(ui.nodes)

      expect(ui.app).toBe('host.exp.exponent')
      expect(dump.match(/<node /g)).toHaveLength(all.length + 1)
      expect(all.some((node) => node.label?.startsWith('loupe:'))).toBe(false)
      expect(all.some((node) => node.label === 'safe area')).toBe(true)
      expect(ui.probe).toEqual({
        report: {
          insets: expect.any(Object),
          window: expect.any(Object),
          scale: SCALE,
          direction: 'ltr',
          colorScheme: 'light',
          route: '/',
        },
        frame: expect.any(Object),
        warnings: [],
      })
      const insets = ui.probe?.report?.insets
      const [top, right, bottom, left] = holeOnTheLeft(level)
      expect(insets?.top).toBeCloseTo(top / SCALE, 5)
      expect(insets?.right).toBeCloseTo(right / SCALE, 5)
      expect(insets?.bottom).toBeCloseTo(bottom / SCALE, 5)
      expect(insets?.left).toBeCloseTo(left / SCALE, 5)
    })
  },
)

describe('readAndroidUi and the probe', () => {
  it('gives no probe for a screen with none', async () => {
    const { target } = settings(36)

    expect((await readAndroidUi(await target())).probe).toBeUndefined()
  })

  // A compressed dump leaves out the views that aren't important for
  // accessibility, and the probe is one.
  it('gives no probe for the probe app in a compressed dump', async () => {
    const { target } = probeApp(
      36,
      'none/rotation-0',
      recorded('api-36/probe/extra/ui-compressed.txt'),
    )

    const ui = await readAndroidUi(await target())

    expect(ui.probe).toBeUndefined()
    expect(everyNode(ui.nodes).some((node) => node.label === 'safe area')).toBe(
      true,
    )
  })

  it('leaves out a probe node that it cannot read, with a warning', async () => {
    const dump = recordedText('api-36/probe/hole/rotation-3/last.ui-tty.txt')
    const { target } = probeApp(36, 'hole/rotation-3', {
      stdout: dump.replace('"v":1', '"v":2'),
    })

    const ui = await readAndroidUi(await target())

    expect(ui.probe).toEqual({
      frame: expect.any(Object),
      warnings: [expect.stringContaining('format 2')],
    })
    expect(
      everyNode(ui.nodes).some((node) => node.label?.startsWith('loupe:')),
    ).toBe(false)
  })
})

/**
 * The probe app's web build in Chrome on API 36, from recorder round 13:
 * `web/<runtime>/<part>/inset-defect.ui.xml`.
 */
function chrome(runtime: string, part: 'open' | 'landscape') {
  const rotation = part === 'open' ? 0 : 1
  return emulator(
    36,
    `none/rotation-${rotation}/settings/dumpsys-window-displays.txt`,
    recorded(`api-36/web/${runtime}/${part}/inset-defect.ui.xml`),
  )
}

/** The frame in dp of px bounds. */
function dp(left: number, top: number, right: number, bottom: number) {
  return {
    x: left / SCALE,
    y: top / SCALE,
    width: (right - left) / SCALE,
    height: (bottom - top) / SCALE,
  }
}

// Chrome gives the label of the page's probe as the text of a TextView, not
// as its content description.
describe('readAndroidUi of a web page in Chrome', () => {
  it.each(['rnw', 'rootnative'])(
    'reads the probe from its text, on %s',
    async (runtime) => {
      const { target } = chrome(runtime, 'open')

      const ui = await readAndroidUi(await target())
      const all = everyNode(ui.nodes)

      expect(ui.app).toBe('com.android.chrome')
      expect(ui.probe).toEqual({
        report: {
          insets: { top: 0, right: 0, bottom: 0, left: 0 },
          window: { width: 412, height: 786 },
          scale: SCALE,
          direction: 'ltr',
          colorScheme: 'light',
          route: '/inset/defect',
        },
        frame: dp(0, 275, 5, 280),
        warnings: [],
      })
      expect(all.some((node) => node.text?.startsWith('loupe:'))).toBe(false)
      expect(all.some((node) => node.text === 'inset · defect')).toBe(true)
    },
  )

  it.each([
    ['portrait', 'open', dp(0, 275, 5, 280)],
    ['landscape', 'landscape', dp(128, 210, 133, 215)],
  ] as const)(
    "gives the probe's frame at the page's top-left, in %s",
    async (_name, part, frame) => {
      const { target } = chrome('rnw', part)

      const ui = await readAndroidUi(await target())
      const page = everyNode(ui.nodes).find(
        (node) => node.type === 'android.webkit.WebView',
      )

      expect(ui.probe?.frame).toEqual(frame)
      expect(page?.frame.x).toBe(frame.x)
      expect(page?.frame.y).toBe(frame.y)
    },
  )
})

describe('readAndroidUi of a Chrome tab whose tree has no page', () => {
  // After a swipe, Chrome's tree had no node of the page (round 13): with no
  // accessibility service on, Chrome takes the page out (round 14).
  const NO_PAGE = recorded('api-36/web/rnw/bars/after.ui.xml')
  const PAGE = recorded('api-36/web/rnw/open/inset-defect.ui.xml')

  function chromeTab(dump: FakeRun | readonly FakeRun[], kind = 'emulator') {
    const { context, calls } = fakeContext(
      byCommand({
        'adb devices -l': recorded('api-36/host/adb-devices-l.txt'),
        [`${ADB} shell getprop`]: recorded('api-36/device/getprop.txt'),
        [`${ADB} shell dumpsys window displays`]: chromeDisplays(),
        [`${ADB} exec-out uiautomator dump /dev/tty`]: dump,
        ...pageServiceRuns(),
      }),
    )
    const target = async () => ({
      ...(await selectAndroidDevice(context)),
      kind: kind as 'emulator' | 'device',
    })
    return { calls, target }
  }

  function dumpsOf(calls: readonly { args: string[] }[]): number {
    return calls.filter((call) => call.args.includes('uiautomator')).length
  }

  it('turns the service on, reads the page, and puts the settings back', async () => {
    const { target, calls } = chromeTab([NO_PAGE, PAGE])

    const ui = await readAndroidUi(await target())

    expect(ui.probe?.report?.route).toBe('/inset/defect')
    expect(dumpsOf(calls)).toBe(2)
    expect(settingsChanges(calls)).toEqual([
      expect.stringContaining('put secure enabled_accessibility_services'),
      'put secure accessibility_enabled 1',
      'delete secure enabled_accessibility_services',
      'put secure accessibility_enabled 0',
    ])
  })

  it('stops after its last read with no page, with the settings back', async () => {
    const { target, calls } = chromeTab([NO_PAGE])

    const ui = await readAndroidUi(await target())

    expect(ui.probe).toBeUndefined()
    expect(dumpsOf(calls)).toBe(1 + CHROME_PAGE_READS)
    expect(settingsChanges(calls).at(-1)).toBe(
      'put secure accessibility_enabled 0',
    )
  })

  it('changes no setting on a real device, and says why', async () => {
    const { target, calls } = chromeTab([NO_PAGE], 'device')

    const ui = await readAndroidUi(await target(), 'com.android.chrome')

    expect(ui.pageWarning).toContain('turn on an accessibility service')
    expect(dumpsOf(calls)).toBe(1)
    expect(settingsChanges(calls)).toEqual([])
  })

  it('reads once, with no setting, for a page in the tree and for an app', async () => {
    for (const { target, calls } of [chromeTab(PAGE), settings(36)]) {
      await readAndroidUi(await target())

      expect(dumpsOf(calls)).toBe(1)
      expect(settingsChanges(calls)).toEqual([])
    }
  })
})
