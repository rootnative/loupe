import { describe, expect, it } from 'vitest'
import { recordedIos, recordedIosText } from '../../testing/fixtures'
import { locationAlert } from '../../testing/ios-cover'
import { fakeRunner } from '../../testing/ios-runner'
import { type IosTarget } from '../select'
import { measureElementIos, measureShotIos } from './measure'

const TARGET: IosTarget = {
  udid: 'AAAAAAAA-0000-4000-8000-000000000001',
  name: 'iPhone 16 Pro',
  os: 'iOS 18.6',
}
const EXPO_GO = 'host.exp.Exponent'
const SHOTS = 'intel/b/screens/centred-defect'
const TITLE = { by: 'text', value: 'Centred title' } as const

/** The tree of the recorded `/centred/defect` screen in landscape-left. */
const landscapeTree = (): unknown =>
  (
    JSON.parse(recordedIosText(`${SHOTS}/landscapeLeft.tree.json`)) as {
      tree: unknown
    }
  ).tree

interface RawNode {
  label?: string
  children?: RawNode[]
}

/** The tree with the probe's node taken out. */
function withoutProbe(tree: unknown): unknown {
  const strip = (node: RawNode): RawNode => ({
    ...node,
    children: (node.children ?? [])
      .filter((child) => !child.label?.startsWith('loupe:'))
      .map(strip),
  })
  return strip(tree as RawNode)
}

/** A runner that gives the recorded landscape screen. */
function landscapeRunner(tree: unknown = landscapeTree(), cover: object = {}) {
  return fakeRunner({
    display: {
      orientation: 'landscapeLeft',
      state: 'runningForeground',
      frame: { x: 0, y: 0, width: 874, height: 402 },
      scale: 3,
    },
    tree: { tree },
    'tree com.apple.springboard': { tree: cover },
    screenshot: {
      png: recordedIos(`${SHOTS}/landscapeLeft.png`).toString('base64'),
    },
  })
}

describe('measureElementIos', () => {
  it("measures the element against the probe's safe area", async () => {
    const { runner } = landscapeRunner()
    const measured = await measureElementIos(runner, TARGET, EXPO_GO, TITLE)
    const { frame, toScreen, toSafeArea, safeAreaSource } = measured.element

    expect(measured.orientation).toBe('landscape-left')
    expect(safeAreaSource).toBe('probe')
    expect(measured.warnings).toEqual([])
    // The probe's insets in landscape-left: 0, 62, 21, 62.
    expect(toScreen.left).toBe(frame.x)
    expect(toSafeArea.left).toBeCloseTo(frame.x - 62, 5)
    expect(toSafeArea.bottom).toBeCloseTo(toScreen.bottom - 21, 5)
  })

  it('takes the whole screen as the safe area with no probe, and says so', async () => {
    const { runner } = landscapeRunner(withoutProbe(landscapeTree()))
    const measured = await measureElementIos(runner, TARGET, EXPO_GO, TITLE)

    expect(measured.element.safeAreaSource).toBe('none')
    expect(measured.element.toSafeArea).toEqual(measured.element.toScreen)
    expect(measured.warnings[0]).toContain('no probe with insets')
    expect(measured.warnings[0]).toContain(
      "render one more <LoupeProbe /> in the modal's screen",
    )
  })
})

describe('measureElementIos, the ink', () => {
  it('gives where the letters are in the upright screenshot', async () => {
    const { runner } = landscapeRunner()
    const { element, ink } = await measureElementIos(
      runner,
      TARGET,
      EXPO_GO,
      TITLE,
      32,
    )

    // A box of 558 × 24 pt, and the text in it is far smaller.
    expect(ink?.box).toEqual(element.frame)
    expect(ink?.frame?.height).toBeLessThan(24)
    expect(ink?.frame?.width).toBeGreaterThan(80)
    expect(ink?.frame?.width).toBeLessThan(140)
  }, 30_000)
})

describe('measureShotIos', () => {
  it('gives the colour runs along a row of the upright screenshot, across the screen', async () => {
    const { runner } = landscapeRunner()
    const measured = await measureShotIos(
      runner,
      TARGET,
      EXPO_GO,
      { line: { axis: 'row', at: 200 } },
      { tolerance: 8, minLength: 1 },
    )

    expect(measured.orientation).toBe('landscape-left')
    expect(measured.line).toMatchObject({ axis: 'row', at: 200, pixel: 600 })
    const runs = measured.line?.runs
    expect(runs?.[0]?.from).toBe(0)
    expect(runs?.at(-1)?.to).toBeCloseTo(874, 5)
  }, 30_000)
})

describe('measure under an alert of iOS', () => {
  const under = () => landscapeRunner(landscapeTree(), locationAlert()).runner
  const COVERED = {
    code: 'app_not_in_front',
    message: expect.stringContaining(
      "so the screenshot doesn't show the colours of the app.",
    ),
  }

  it('reads no colours and no ink', async () => {
    await expect(
      measureShotIos(
        under(),
        TARGET,
        EXPO_GO,
        { line: { axis: 'row', at: 200 } },
        { tolerance: 8, minLength: 1 },
      ),
    ).rejects.toMatchObject(COVERED)
    await expect(
      measureElementIos(under(), TARGET, EXPO_GO, TITLE, 32),
    ).rejects.toMatchObject(COVERED)
  })

  it('gives the frame of an element as before: the alert moves nothing', async () => {
    const { element } = await measureElementIos(under(), TARGET, EXPO_GO, TITLE)

    expect(element.text).toBe('Centred title')
  })
})
