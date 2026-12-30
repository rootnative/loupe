import { describe, expect, it } from 'vitest'
import { recordedIosText } from '../../testing/fixtures'
import { landscapeAlert, passcodeSheet } from '../../testing/ios-cover'
import { fakeRunner } from '../../testing/ios-runner'
import { type IosTarget } from '../select'
import { dismissIos } from './dismiss'
import { type RunnerClient, type RunnerRequest } from './runner-client'

const TARGET: IosTarget = {
  udid: 'AAAAAAAA-0000-4000-8000-000000000001',
  name: 'iPhone 16 Pro',
  os: 'iOS 18.6',
}
const EXPO_GO = 'host.exp.Exponent'
const SAFARI = 'com.apple.mobilesafari'
const SPRINGBOARD = 'com.apple.springboard'
const FAST = { limit: 50, interval: 1 }
const FRAME = { x: 0, y: 0, width: 402, height: 874 }

const DISPLAY = {
  orientation: 'portrait',
  state: 'runningForeground',
  frame: FRAME,
  scale: 3,
}

/** A tree that round 11 recorded (job `intel`). */
const recorded = (file: string): unknown =>
  (JSON.parse(recordedIosText(`intel/b/${file}`)) as { tree: unknown }).tree

const APP_SCREEN = () => recorded('screens/centred-defect/portrait.tree.json')
const NO_ALERT = { type: 'application', frame: FRAME, children: [] }

/** A tree with one window that holds these nodes. */
const windowWith = (...children: unknown[]) => ({
  type: 'application',
  frame: FRAME,
  children: [{ type: 'window', frame: FRAME, children }],
})

/**
 * A runner over a stack of layers: Springboard's alerts on top, then the
 * app's trees, the last of which is the app's own screen. A tap closes the
 * top layer. It keeps the requests.
 */
function layeredRunner(
  springboard: unknown[],
  app: unknown[],
  display: object = DISPLAY,
) {
  const requests: RunnerRequest[] = []
  const alerts = [...springboard]
  const screens = [...app]
  const runner: RunnerClient = {
    request: async (message) => {
      requests.push(message)
      if (message.cmd === 'display') return { ok: true, ...display }
      if (message.cmd === 'tree') {
        const tree =
          message.app === SPRINGBOARD ? (alerts[0] ?? NO_ALERT) : screens[0]
        return { ok: true, tree }
      }
      if (message.cmd === 'tap') {
        if (alerts.length > 0) alerts.shift()
        else if (screens.length > 1) screens.shift()
      }
      return { ok: true }
    },
    close: () => undefined,
  }
  const taps = () => requests.filter(({ cmd }) => cmd === 'tap')
  return { runner, taps }
}

/** A runner whose layers never close: a tap does nothing. */
function stuckRunner(app: unknown) {
  const runner: RunnerClient = {
    request: async (message) => {
      if (message.cmd === 'display') return { ok: true, ...DISPLAY }
      if (message.cmd === 'tree') {
        return { ok: true, tree: message.app === SPRINGBOARD ? NO_ALERT : app }
      }
      return { ok: true }
    },
    close: () => undefined,
  }
  return { runner }
}

describe('dismissIos', () => {
  it('closes nothing when nothing is open', async () => {
    const { runner, taps } = layeredRunner([], [APP_SCREEN()])

    expect(await dismissIos(runner, TARGET, EXPO_GO, FAST)).toEqual({
      app: EXPO_GO,
      closed: [],
    })
    expect(taps()).toEqual([])
  })

  it("closes iOS's recorded link alert with Cancel, on Springboard", async () => {
    const { runner, taps } = layeredRunner(
      [recorded('open/link-alert.springboard.json')],
      [APP_SCREEN()],
    )
    const result = await dismissIos(runner, TARGET, EXPO_GO, FAST)

    expect(result).toMatchObject({
      closed: [{ layer: 'system-alert', label: 'Cancel', way: 'tap-button' }],
    })
    expect(taps()).toEqual([
      {
        cmd: 'tap',
        app: SPRINGBOARD,
        x: expect.closeTo(133.5, 1),
        y: expect.closeTo(481.33, 1),
      },
    ])
  })

  it.each([
    ['', '\n'],
    // The keyboard has its cancel key only while the field is empty.
    ['•••', '\b\b\b\n'],
  ])(
    'closes the passcode sheet that holds "%s" with its cancel key',
    async (value, text) => {
      const { runner, requests } = fakeRunner({
        display: DISPLAY,
        focus: { focus: true, value },
        tree: { tree: APP_SCREEN() },
        [`tree ${SPRINGBOARD}`]: [{ tree: passcodeSheet() }, { tree: {} }],
      })

      expect(await dismissIos(runner, TARGET, EXPO_GO, FAST)).toMatchObject({
        closed: [{ layer: 'passcode-sheet', way: 'cancel-key' }],
      })
      expect(
        requests.filter(({ cmd }) => cmd === 'type' || cmd === 'tap'),
      ).toEqual([{ cmd: 'type', app: SPRINGBOARD, text }])
    },
  )

  it('taps the button of an alert of iOS where it is in landscape', async () => {
    const { runner, requests } = fakeRunner({
      display: {
        ...DISPLAY,
        orientation: 'landscapeRight',
        frame: { x: 0, y: 0, width: 874, height: 402 },
      },
      tree: { tree: NO_ALERT },
      [`tree ${SPRINGBOARD}`]: [
        { tree: landscapeAlert('landscape-right') },
        { tree: {} },
      ],
    })

    expect(await dismissIos(runner, TARGET, SAFARI, FAST)).toMatchObject({
      closed: [{ layer: 'system-alert', label: 'Don’t Allow' }],
    })
    expect(requests.find(({ cmd }) => cmd === 'tap')).toEqual({
      cmd: 'tap',
      app: SPRINGBOARD,
      x: 437,
      y: expect.closeTo(298.67, 1),
    })
  })

  it("closes the app's recorded alert with Cancel", async () => {
    const { runner, taps } = layeredRunner(
      [],
      [recorded('touch/alert.tree.json'), APP_SCREEN()],
    )
    const result = await dismissIos(runner, TARGET, EXPO_GO, FAST)

    expect(result.closed).toMatchObject([
      { layer: 'app-dialog', label: 'Cancel', way: 'tap-button' },
    ])
    expect(taps()).toMatchObject([{ app: EXPO_GO, x: 133.5 }])
  })

  it('closes the recorded share sheet with its Close button', async () => {
    const { runner, taps } = layeredRunner(
      [],
      [recorded('screens/sheets/share-closed.tree.json'), APP_SCREEN()],
    )
    const result = await dismissIos(runner, TARGET, EXPO_GO, FAST)

    expect(result.closed).toMatchObject([
      { layer: 'share-sheet', label: 'Close', way: 'tap-button' },
    ])
    expect(taps()).toEqual([{ cmd: 'tap', app: EXPO_GO, x: 372.5, y: 438 }])
  })

  it('taps above a share sheet with no Close button', async () => {
    const sheet = windowWith(
      { type: 'other', identifier: 'ActivityListView', frame: FRAME },
      {
        type: 'collectionView',
        identifier: 'activityCollectionView',
        frame: { x: 0, y: 410, width: 402, height: 464 },
      },
    )
    const { runner, taps } = layeredRunner([], [sheet, APP_SCREEN()])
    const result = await dismissIos(runner, TARGET, EXPO_GO, FAST)

    expect(result.closed).toMatchObject([
      { layer: 'share-sheet', way: 'tap-outside' },
    ])
    expect(taps()).toEqual([{ cmd: 'tap', app: EXPO_GO, x: 201, y: 205 }])
  })

  describe("the app's own overlay", () => {
    // A menu of a component library: a full-screen scrim, a button with a
    // label, and the menu's surface with its items over it.
    const scrim = {
      type: 'button',
      label: 'Close menu',
      frame: FRAME,
    }
    const item = (label: string, y: number) => ({
      type: 'button',
      label,
      frame: { x: 100, y, width: 200, height: 48 },
    })
    const menu = {
      type: 'other',
      frame: { x: 100, y: 300, width: 200, height: 200 },
      children: [item('Save as', 300), item('Save all', 348)],
    }

    it('taps its scrim where no item is, and names its label', async () => {
      const open = windowWith(scrim, menu)
      const { runner, taps } = layeredRunner([], [open, APP_SCREEN()])
      const result = await dismissIos(runner, TARGET, EXPO_GO, FAST)

      expect(result.closed).toMatchObject([
        { layer: 'app-overlay', way: 'tap-outside', label: 'Close menu' },
      ])
      expect(result).not.toHaveProperty('next')
      const [tap] = taps()
      expect(tap).toMatchObject({ cmd: 'tap', app: EXPO_GO, y: 437 })
      expect(tap?.x).toBeCloseTo(60.3)
    })

    it('leaves out the page under the scrim: it comes before the scrim in the tree', async () => {
      // A Menu of a component library over a page of rows that fill the
      // screen: the rows lie under the scrim.
      const rows = {
        type: 'scrollView',
        frame: { x: 0, y: 126, width: 402, height: 714 },
        children: [0, 1, 2, 3, 4, 5, 6].map((index) => ({
          type: 'button',
          label: `Row ${index}`,
          frame: { x: 0, y: 126 + index * 100, width: 402, height: 100 },
        })),
      }
      const open = windowWith(rows, scrim, menu)
      const { runner, taps } = layeredRunner([], [open, APP_SCREEN()])
      const result = await dismissIos(runner, TARGET, EXPO_GO, FAST)

      expect(result.closed).toMatchObject([
        { layer: 'app-overlay', way: 'tap-outside', label: 'Close menu' },
      ])
      expect(taps()).toHaveLength(1)
    })

    it("leaves out the page in another branch, after the scrim's container, as in a library's menu", async () => {
      // A menu of a component library on iOS 18.6: the scrim and the menu
      // share a container, and the page's branch comes after it.
      const page = {
        type: 'other',
        frame: FRAME,
        children: [
          {
            type: 'scrollView',
            frame: { x: 0, y: 126, width: 402, height: 714 },
            children: [0, 1, 2, 3, 4, 5, 6].map((index) => ({
              type: 'button',
              label: `Row ${index}`,
              frame: { x: 0, y: 126 + index * 100, width: 402, height: 100 },
            })),
          },
        ],
      }
      const layer = { type: 'other', frame: FRAME, children: [scrim, menu] }
      const { runner, taps } = layeredRunner(
        [],
        [windowWith(layer, page), APP_SCREEN()],
      )
      const result = await dismissIos(runner, TARGET, EXPO_GO, FAST)

      expect(result.closed).toMatchObject([
        { layer: 'app-overlay', way: 'tap-outside', label: 'Close menu' },
      ])
      expect(taps()).toHaveLength(1)
    })

    it("taps beside a side sheet whose panel sits in the next wrapper of the scrim's", async () => {
      // A side sheet on iOS 18.6: the scrim sits alone in a wrapper of its
      // frame, the panel in the next wrapper, and the page's branch comes
      // after the sheet's container.
      const sideScrim = {
        type: 'button',
        label: 'Close side sheet',
        frame: FRAME,
      }
      const panel = {
        type: 'other',
        label: 'Filters',
        frame: { x: 146, y: 0, width: 256, height: 874 },
        children: [
          {
            type: 'button',
            label: 'Close',
            frame: { x: 346, y: 78, width: 40, height: 40 },
          },
        ],
      }
      const sheet = {
        type: 'other',
        frame: FRAME,
        children: [
          { type: 'other', frame: FRAME, children: [sideScrim] },
          { type: 'other', frame: FRAME, children: [panel] },
        ],
      }
      const page = {
        type: 'other',
        frame: { x: 0, y: 126, width: 402, height: 714 },
        children: [
          // Under the scrim: it must not move the tap.
          {
            type: 'button',
            label: 'Row 3',
            frame: { x: 0, y: 400, width: 402, height: 100 },
          },
        ],
      }
      const { runner, taps } = layeredRunner(
        [],
        [windowWith(sheet, page), APP_SCREEN()],
      )
      const result = await dismissIos(runner, TARGET, EXPO_GO, FAST)

      expect(result.closed).toMatchObject([
        {
          layer: 'app-overlay',
          way: 'tap-outside',
          label: 'Close side sheet',
        },
      ])
      const [tap] = taps()
      expect(tap).toMatchObject({ cmd: 'tap', app: EXPO_GO, y: 437 })
      expect(tap?.x).toBeCloseTo(120.6)
    })

    it('taps nothing when items cover each point that it tries', async () => {
      const sheet = {
        type: 'other',
        frame: { x: 0, y: 0, width: 402, height: 870 },
        children: [item('Save as', 300)],
      }
      const { runner, taps } = layeredRunner(
        [],
        [windowWith(scrim, sheet), APP_SCREEN()],
      )
      const result = await dismissIos(runner, TARGET, EXPO_GO, FAST)

      expect(result).toMatchObject({
        closed: [],
        next: 'app-overlay',
        warnings: [expect.stringContaining('"Close menu"')],
      })
      expect(taps()).toEqual([])
    })
  })

  describe("Safari's search intro", () => {
    // CI run 46669707537 (iOS 18.5, iPhone 16 Pro), in landscape-left, cut
    // down: the intro is a popover over the address field, in a region that
    // closes it. The keyboard's window comes last, and gives its nodes in
    // portrait: its keyboard is (75, 221, 724, 179) on the screen.
    const SCREEN = { x: 0, y: 0, width: 874, height: 402 }
    const LANDSCAPE = {
      ...DISPLAY,
      orientation: 'landscapeLeft',
      frame: SCREEN,
    }
    const continueButton = {
      type: 'button',
      label: 'Continue',
      frame: { x: 388.67, y: 335, width: 96, height: 34.33 },
    }
    const page = (...popover: unknown[]) => ({
      type: 'window',
      frame: SCREEN,
      children: [
        {
          type: 'other',
          frame: SCREEN,
          children: [
            ...popover,
            {
              type: 'other',
              frame: { x: 217.33, y: 7, width: 439.33, height: 36 },
              children: [
                {
                  type: 'textField',
                  label: 'Address',
                  frame: { x: 217.33, y: 7, width: 439.33, height: 36 },
                },
              ],
            },
          ],
        },
      ],
    })
    const region = {
      type: 'other',
      identifier: 'PopoverDismissRegion',
      label: 'dismiss popup',
      frame: SCREEN,
    }
    const popover = (...buttons: unknown[]) => ({
      type: 'popover',
      frame: { x: 148, y: 50, width: 577, height: 321 },
      children: [
        {
          type: 'scrollView',
          identifier: 'UniversalSearchFirstTimeExperienceView',
          frame: { x: 148, y: 50, width: 577, height: 308 },
          children: [
            {
              type: 'textView',
              value:
                'Safari search now shows personalized suggestions from the web',
              frame: { x: 267, y: 148.33, width: 339, height: 156.67 },
            },
            ...buttons,
          ],
        },
      ],
    })
    const keyboardWindow = {
      type: 'window',
      frame: SCREEN,
      children: [
        {
          type: 'other',
          frame: { x: 0, y: 0, width: 402, height: 874 },
          children: [
            {
              type: 'keyboard',
              frame: { x: 2, y: 75, width: 179, height: 724 },
            },
          ],
        },
      ],
    }
    const app = (...windows: unknown[]) => ({
      type: 'application',
      frame: SCREEN,
      children: windows,
    })
    const recordedIntro = () =>
      app(page(region, popover(continueButton)), keyboardWindow)
    const keyboardOnly = () => app(page(), keyboardWindow)

    it('taps the region beside the popover when the keyboard covers its Continue', async () => {
      const { runner, taps } = layeredRunner(
        [],
        [recordedIntro(), keyboardOnly()],
        LANDSCAPE,
      )
      const result = await dismissIos(runner, TARGET, SAFARI, FAST)

      expect(result).toMatchObject({
        app: SAFARI,
        closed: [{ layer: 'app-dialog', way: 'tap-outside' }],
        next: 'keyboard',
        warnings: [expect.stringContaining('iOS has no key')],
      })
      expect(result.closed[0]).not.toHaveProperty('label')
      const [tap] = taps()
      expect(tap).toMatchObject({ cmd: 'tap', app: SAFARI, y: 201 })
      expect(tap?.x).toBeCloseTo(131.1)
    })

    it('taps Continue where the keyboard leaves it free', async () => {
      const { runner, taps } = layeredRunner(
        [],
        [app(page(region, popover(continueButton))), app(page())],
        LANDSCAPE,
      )
      const result = await dismissIos(runner, TARGET, SAFARI, FAST)

      expect(result.closed).toMatchObject([
        { layer: 'app-dialog', label: 'Continue', way: 'tap-button' },
      ])
      expect(taps()).toMatchObject([{ x: 436.67, y: 352.165 }])
    })

    it('taps a Close button of the sheet before Continue', async () => {
      const close = {
        type: 'button',
        label: 'Close',
        frame: { x: 700, y: 55, width: 20, height: 20 },
      }
      const { runner, taps } = layeredRunner(
        [],
        [
          app(page(popover(continueButton, close)), keyboardWindow),
          keyboardOnly(),
        ],
        LANDSCAPE,
      )
      const result = await dismissIos(runner, TARGET, SAFARI, FAST)

      expect(result.closed).toMatchObject([
        { layer: 'app-dialog', label: 'Close', way: 'tap-button' },
      ])
      expect(taps()).toMatchObject([{ x: 710, y: 65 }])
    })

    it('taps nothing with no free button and no region, and names the buttons', async () => {
      const icon = {
        type: 'button',
        frame: { x: 700, y: 55, width: 20, height: 20 },
      }
      const { runner, taps } = layeredRunner(
        [],
        [app(page(popover(continueButton, icon)), keyboardWindow)],
        LANDSCAPE,
      )
      const result = await dismissIos(runner, TARGET, SAFARI, FAST)

      expect(result).toEqual({
        app: SAFARI,
        closed: [],
        next: 'app-dialog',
        warnings: [
          `Safari's search intro shows, and loupe found no button of it that it can tap: "Continue" at (436.67, 352.17), under the keyboard; a button with no label at (710, 65). Its close button can be out of the tree. Take a screenshot, then tap the close button at the top of the intro, or the dimmed area around it, by its point.`,
        ],
      })
      expect(taps()).toEqual([])
    })

    // iOS 18.6 on a simulator, landscape-left: the keyboard has its bar of
    // suggestions, (75, 183, 724, 38) on the screen, over the keys.
    const withBar = {
      type: 'window',
      frame: SCREEN,
      children: [
        {
          type: 'other',
          frame: { x: 0, y: 0, width: 402, height: 874 },
          children: [
            {
              type: 'other',
              identifier: 'SystemInputAssistantView',
              frame: { x: 181, y: 75, width: 38, height: 724 },
            },
            {
              type: 'keyboard',
              frame: { x: 2, y: 75, width: 179, height: 724 },
            },
          ],
        },
      ],
    }

    it('taps the region above the bar of suggestions, not on it', async () => {
      const lower = {
        ...continueButton,
        frame: { x: 388.67, y: 373.33, width: 96, height: 40.33 },
      }
      const { runner, taps } = layeredRunner(
        [],
        [app(page(region, popover(lower)), withBar), keyboardOnly()],
        LANDSCAPE,
      )
      const result = await dismissIos(runner, TARGET, SAFARI, FAST)

      expect(result.closed).toMatchObject([
        { layer: 'app-dialog', way: 'tap-outside' },
      ])
      const [tap] = taps()
      expect(tap?.x).toBeCloseTo(131.1)
      expect(tap?.y).toBeCloseTo(120.6)
    })
  })

  describe("Safari's search intro in portrait", () => {
    // iOS 18.6 on a simulator: the intro fills the screen, with no dismiss
    // region. Its close button, which the screen shows at the top right,
    // isn't in the tree. Safari's address bar, in a later branch, lies
    // over Continue. A tap on Continue's centre reached the address field.
    const intro = {
      type: 'other',
      frame: FRAME,
      children: [
        {
          type: 'scrollView',
          identifier: 'UniversalSearchFirstTimeExperienceView',
          frame: FRAME,
          children: [
            {
              type: 'button',
              label: 'Continue',
              frame: { x: 153, y: 476.33, width: 96, height: 40.33 },
            },
          ],
        },
      ],
    }
    const addressBar = {
      type: 'other',
      identifier: 'CapsuleViewController',
      frame: FRAME,
      children: [
        {
          type: 'other',
          frame: { x: 16, y: 490, width: 370, height: 45 },
          children: [
            {
              type: 'textField',
              label: 'Address',
              frame: { x: 28, y: 490, width: 270, height: 45 },
            },
          ],
        },
      ],
    }
    const keyboard = {
      type: 'window',
      frame: FRAME,
      children: [
        {
          type: 'other',
          identifier: 'SystemInputAssistantView',
          frame: { x: 0, y: 538, width: 402, height: 45 },
        },
        { type: 'keyboard', frame: { x: 0, y: 583, width: 402, height: 233 } },
      ],
    }
    const safari = (...main: unknown[]) => ({
      type: 'application',
      frame: FRAME,
      children: [{ type: 'window', frame: FRAME, children: main }, keyboard],
    })

    it('taps nothing when the address bar covers Continue, and says so', async () => {
      const { runner, taps } = layeredRunner([], [safari(intro, addressBar)])
      const result = await dismissIos(runner, TARGET, SAFARI, FAST)

      expect(result).toEqual({
        app: SAFARI,
        closed: [],
        next: 'app-dialog',
        warnings: [
          `Safari's search intro shows, and loupe found no button of it that it can tap: "Continue" at (201, 496.5), under another element. Its close button can be out of the tree. Take a screenshot, then tap the close button at the top of the intro, or the dimmed area around it, by its point.`,
        ],
      })
      expect(taps()).toEqual([])
    })

    it('taps Continue when nothing covers it', async () => {
      const { runner, taps } = layeredRunner(
        [],
        [safari(intro), safari(addressBar)],
      )
      const result = await dismissIos(runner, TARGET, SAFARI, FAST)

      expect(result.closed).toMatchObject([
        { layer: 'app-dialog', label: 'Continue', way: 'tap-button' },
      ])
      expect(taps()).toMatchObject([{ x: 201, y: 496.495 }])
    })
  })

  it('taps no button of an alert with no closer, and names its buttons', async () => {
    const alert = windowWith({
      type: 'alert',
      label: 'Delete the photo?',
      frame: { x: 66, y: 389, width: 270, height: 124 },
      children: [
        {
          type: 'button',
          label: 'Keep',
          frame: { x: 66, y: 469, width: 135, height: 44 },
        },
        {
          type: 'button',
          label: 'Delete',
          frame: { x: 201, y: 469, width: 135, height: 44 },
        },
      ],
    })
    const { runner, taps } = layeredRunner([], [alert])
    const result = await dismissIos(runner, TARGET, EXPO_GO, FAST)

    expect(result).toEqual({
      app: EXPO_GO,
      closed: [],
      next: 'app-dialog',
      warnings: [
        `The app's dialog "Delete the photo?" has no button that closes it with no answer, so loupe taps none: "Keep" at (133.5, 491), "Delete" at (268.5, 491). Choose one, and tap it by its point.`,
      ],
    })
    expect(taps()).toEqual([])
  })

  it('stops at the keyboard: iOS has no key that hides it', async () => {
    const keyboard = windowWith({
      type: 'keyboard',
      frame: { x: 0, y: 583, width: 402, height: 291 },
    })
    const { runner, taps } = layeredRunner([], [keyboard])
    const result = await dismissIos(runner, TARGET, EXPO_GO, FAST)

    expect(result).toMatchObject({ closed: [], next: 'keyboard' })
    expect(result.warnings?.[0]).toContain(
      'iOS has no key that hides the keyboard',
    )
    expect(taps()).toEqual([])
  })

  it('stops at the recorded keyboard of the probe app', async () => {
    const { runner, taps } = layeredRunner(
      [],
      [recorded('touch/keyboard.tree.json')],
    )
    const result = await dismissIos(runner, TARGET, EXPO_GO, FAST)

    expect(result).toMatchObject({ closed: [], next: 'keyboard' })
    expect(taps()).toEqual([])
  })

  it('closes one layer, and names the next; with all, each', async () => {
    const trees = () => ({
      springboard: [recorded('open/link-alert.springboard.json')],
      app: [recorded('touch/alert.tree.json'), APP_SCREEN()],
    })
    const one = trees()
    const first = layeredRunner(one.springboard, one.app)
    expect(await dismissIos(first.runner, TARGET, EXPO_GO, FAST)).toMatchObject(
      { closed: [{ layer: 'system-alert' }], next: 'app-dialog' },
    )

    const each = trees()
    const second = layeredRunner(each.springboard, each.app)
    const result = await dismissIos(second.runner, TARGET, EXPO_GO, {
      ...FAST,
      all: true,
    })
    expect(result.closed.map(({ layer }) => layer)).toEqual([
      'system-alert',
      'app-dialog',
    ])
    expect(result.next).toBeUndefined()
  })

  it('gives timeout when the layer stays after the tap', async () => {
    const { runner } = stuckRunner(recorded('touch/alert.tree.json'))

    await expect(
      dismissIos(runner, TARGET, EXPO_GO, FAST),
    ).rejects.toMatchObject({
      code: 'timeout',
      message:
        "The app's dialog still shows 50 ms after loupe tried to close it with a tap on its button.",
    })
  })
})
