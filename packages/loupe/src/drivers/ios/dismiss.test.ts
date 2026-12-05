import { describe, expect, it } from 'vitest'
import { recordedIosText } from '../../testing/fixtures'
import { type IosTarget } from '../select'
import { dismissIos } from './dismiss'
import { type RunnerClient, type RunnerRequest } from './runner-client'

const TARGET: IosTarget = {
  udid: 'AAAAAAAA-0000-4000-8000-000000000001',
  name: 'iPhone 16 Pro',
  os: 'iOS 18.6',
}
const EXPO_GO = 'host.exp.Exponent'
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
function layeredRunner(springboard: unknown[], app: unknown[]) {
  const requests: RunnerRequest[] = []
  const alerts = [...springboard]
  const screens = [...app]
  const runner: RunnerClient = {
    request: async (message) => {
      requests.push(message)
      if (message.cmd === 'display') return { ok: true, ...DISPLAY }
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

    it("leaves out the page in another branch, after the scrim's container, as in ui's Menu", async () => {
      // ui/example's /split-button on iOS 18.6: the scrim and the menu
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
