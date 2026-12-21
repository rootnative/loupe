import { describe, expect, it } from 'vitest'
import { type DisplayState } from '../../core/display'
import { recordedIosText } from '../../testing/fixtures'
import { fakeRunner } from '../../testing/ios-runner'
import { type IosTarget } from '../select'
import { waitForLayoutIos } from './layout'

const TARGET: IosTarget = {
  udid: 'AAAAAAAA-0000-4000-8000-000000000001',
  name: 'iPhone 16 Pro',
  os: 'iOS 18.6',
}
const EXPO_GO = 'host.exp.Exponent'

/** A runner answer of round 11 (job `intel`), with the probe's window in it. */
const tree = (orientation: 'portrait' | 'landscapeLeft') => ({
  tree: (
    JSON.parse(
      recordedIosText(
        `intel/b/screens/centred-defect/${orientation}.tree.json`,
      ),
    ) as { tree: unknown }
  ).tree,
})

const LANDSCAPE: DisplayState = {
  orientation: 'landscape-left',
  size: { width: 874, height: 402 },
  pixels: { width: 2622, height: 1206 },
  scale: 3,
  unit: 'pt',
}

const display = {
  orientation: 'landscapeLeft',
  state: 'runningForeground',
  frame: { x: 0, y: 0, width: 874, height: 402 },
  scale: 3,
}

describe('waitForLayoutIos', () => {
  it("waits until the app's probe gives the window of the new orientation", async () => {
    const { runner, requests } = fakeRunner({
      display,
      tree: [tree('portrait'), tree('portrait'), tree('landscapeLeft')],
    })

    const warnings = await waitForLayoutIos(
      runner,
      TARGET,
      EXPO_GO,
      LANDSCAPE,
      {
        interval: 1,
      },
    )

    expect(warnings).toEqual([])
    expect(requests.filter(({ cmd }) => cmd === 'tree')).toHaveLength(3)
  })

  it('reads once when the app has its new layout already', async () => {
    const { runner, requests } = fakeRunner({
      display,
      tree: tree('landscapeLeft'),
    })

    expect(await waitForLayoutIos(runner, TARGET, EXPO_GO, LANDSCAPE)).toEqual(
      [],
    )
    expect(requests.filter(({ cmd }) => cmd === 'tree')).toHaveLength(1)
  })

  it('waits for nothing when the app has no probe', async () => {
    const { runner, requests } = fakeRunner({
      display,
      tree: { tree: { type: 'application', children: [] } },
    })

    expect(await waitForLayoutIos(runner, TARGET, EXPO_GO, LANDSCAPE)).toEqual(
      [],
    )
    expect(requests.filter(({ cmd }) => cmd === 'tree')).toHaveLength(1)
  })

  it('gives a warning when the probe keeps the old window', async () => {
    const { runner } = fakeRunner({ display, tree: tree('portrait') })

    expect(
      await waitForLayoutIos(runner, TARGET, EXPO_GO, LANDSCAPE, {
        timeout: 50,
        interval: 1,
      }),
    ).toEqual([
      "The app's probe still gave the window of the old orientation, 402 × 874 pt, 0.05 s after the turn, so the app can still show its old layout. Read the screen again before you measure.",
    ])
  })
})
