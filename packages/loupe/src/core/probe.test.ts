import { describe, expect, it } from 'vitest'
import { recordedIosText } from '../testing/fixtures'
import {
  describeProbe,
  hitSlopsOnScreen,
  isProbeLabel,
  normalRoute,
  pressablesOnScreen,
  type ProbeNode,
  type ProbeReport,
  readProbe,
  turnedOnScreen,
} from './probe'

// The label of the probe app in landscape-right on API 36 (round 5).
const LABEL =
  'loupe:{"v":1,"insets":{"top":24,"right":51.80952453613281,"bottom":24,"left":0},"window":{"width":862.4761904761905,"height":363.42857142857144},"scale":2.625,"direction":"ltr","colorScheme":"light","route":"/"}'

const REPORT: ProbeReport = {
  insets: { top: 24, right: 51.80952453613281, bottom: 24, left: 0 },
  window: { width: 862.4761904761905, height: 363.42857142857144 },
  scale: 2.625,
  direction: 'ltr',
  colorScheme: 'light',
  route: '/',
}

const FRAME = { x: 0, y: 0, width: 0.38, height: 0.38 }

/** A probe node at FRAME for each label. */
function nodes(...labels: string[]): ProbeNode[] {
  return labels.map((label) => ({ label, frame: FRAME }))
}

/** The label with its JSON changed by `change`. */
function changed(change: (report: Record<string, unknown>) => void): string {
  const report = JSON.parse(LABEL.slice('loupe:'.length)) as Record<
    string,
    unknown
  >
  change(report)
  return `loupe:${JSON.stringify(report)}`
}

describe('isProbeLabel', () => {
  it.each([
    [LABEL, true],
    ['loupe:', true],
    ['Loupe: a lens', false],
    ['safe area', false],
    [undefined, false],
  ])('gives %j: %s', (label, result) => {
    expect(isProbeLabel(label)).toBe(result)
  })
})

describe('normalRoute', () => {
  it.each([
    ['settings', '/settings'],
    ['/settings/', '/settings'],
    ['/settings?tab=1', '/settings'],
    ['', '/'],
  ])('normalRoute(%j) is %j', (route, normal) => {
    expect(normalRoute(route)).toBe(normal)
  })
})

describe('readProbe', () => {
  it('reads the report, with no format number', () => {
    expect(readProbe(nodes(LABEL))).toEqual({
      report: REPORT,
      frame: FRAME,
      warnings: [],
    })
  })

  it('gives undefined with no label', () => {
    expect(readProbe([])).toBeUndefined()
  })

  it('reads the hitSlop of each view', () => {
    const hitSlops = [
      {
        label: 'Remove tag',
        slop: { top: 12, right: 12, bottom: 12, left: 12 },
      },
      {
        id: 'chip',
        text: 'Filter',
        slop: { top: 8, right: 8, bottom: 8, left: 8 },
      },
    ]
    const label = changed((report) => {
      report.hitSlops = hitSlops
    })

    expect(readProbe(nodes(label))?.report?.hitSlops).toEqual(hitSlops)
  })

  it('reads the box of each link of a web page', () => {
    const links = [
      { text: 'Open in Maps', width: 224.33, height: 40 },
      { label: 'Settings', width: 48, height: 48 },
    ]
    const label = changed((report) => {
      report.links = links
      report.linksCut = true
    })

    expect(readProbe(nodes(label))?.report).toMatchObject({
      links,
      linksCut: true,
    })
  })

  it('reads the views in turned views', () => {
    const turned = [
      {
        label: 'Add a part',
        frame: { x: 330.22, y: 770.11, width: 71.78, height: 71.78 },
      },
      { id: 'badge' },
    ]
    const label = changed((report) => {
      report.turned = turned
      report.turnedCut = true
    })

    expect(readProbe(nodes(label))?.report).toMatchObject({
      turned,
      turnedCut: true,
    })
  })

  it('reads the report of a newer probe, and leaves out the fields that this loupe has no use for', () => {
    const label = changed((report) => {
      report.later = [{ label: 'A field of a later probe' }]
    })

    expect(readProbe(nodes(label))).toEqual({
      report: REPORT,
      frame: FRAME,
      warnings: [],
    })
  })

  it('reads a report with only the fields that the probe always sends', () => {
    const label = changed((report) => {
      delete report.insets
      delete report.colorScheme
      delete report.route
    })

    expect(readProbe(nodes(label))).toEqual({
      report: {
        window: REPORT.window,
        scale: 2.625,
        direction: 'ltr',
      },
      frame: FRAME,
      warnings: [],
    })
  })

  it('reads the last of two probes, the top screen, with a warning when the routes differ', () => {
    const second = changed((report) => {
      report.route = '/settings'
    })

    const frame = { x: 10, y: 20, width: 1, height: 1 }

    const reading = readProbe([...nodes(LABEL), { label: second, frame }])

    expect(reading?.report?.route).toBe('/settings')
    expect(reading?.frame).toEqual(frame)
    expect(reading?.warnings).toEqual([
      expect.stringContaining('shows 2 probes with different routes'),
    ])
  })

  it('gives no warning for a second probe with the same route: the one in a native modal', () => {
    const frame = { x: 10, y: 20, width: 1, height: 1 }

    const reading = readProbe([...nodes(LABEL), { label: LABEL, frame }])

    expect(reading?.frame).toEqual(frame)
    expect(reading?.warnings).toEqual([])
  })

  it.each([
    ['a label that is not JSON', 'loupe:{"v":1,', "isn't JSON"],
    [
      'a report with no format number',
      changed((report) => {
        delete report.v
      }),
      'no format number',
    ],
    [
      'a report of a later format',
      changed((report) => {
        report.v = 2
      }),
      'format 2, but this loupe reads only format 1',
    ],
    ['a label that is a number', 'loupe:7', 'no format number'],
    [
      'a report with a wrong field',
      changed((report) => {
        report.direction = 'up'
      }),
      'direction:',
    ],
  ])('gives a warning and no report for %s', (_name, label, words) => {
    expect(readProbe(nodes(label))).toEqual({
      frame: FRAME,
      warnings: [expect.stringContaining(words)],
    })
  })
})

describe('hitSlopsOnScreen', () => {
  const slop = { top: 8, right: 8, bottom: 8, left: 8 }
  const reading = (origin?: { x: number; y: number }) => ({
    report: {
      ...REPORT,
      hitSlops: [
        {
          label: 'Send',
          slop,
          frame: { x: 16, y: 120, width: 84, height: 32 },
        },
        { label: 'Back', slop },
      ],
      origin,
    },
    // The probe's node on the screen, 24 dp below the window's corner.
    frame: { x: 0, y: 24, width: 0.38, height: 0.38 },
    warnings: [],
  })

  it("moves each frame from the app's window to the screen by the probe's own step", () => {
    expect(hitSlopsOnScreen(reading({ x: 0, y: 0 }))).toEqual([
      { label: 'Send', slop, frame: { x: 16, y: 144, width: 84, height: 32 } },
      { label: 'Back', slop },
    ])
  })

  it('scales the frames of a zoomed page', () => {
    expect(hitSlopsOnScreen(reading({ x: 0, y: 0 }), 0.5)?.[0]?.frame).toEqual({
      x: 8,
      y: 84,
      width: 42,
      height: 16,
    })
  })

  it('leaves the frames out with no origin, and gives none with no hitSlops', () => {
    expect(hitSlopsOnScreen(reading())).toEqual([
      { label: 'Send', slop },
      { label: 'Back', slop },
    ])
    expect(hitSlopsOnScreen(undefined)).toBeUndefined()
    expect(
      hitSlopsOnScreen({ report: REPORT, frame: FRAME, warnings: [] }),
    ).toBeUndefined()
  })
})

describe('turnedOnScreen', () => {
  it('moves each frame to the screen, and gives none with no turned views', () => {
    const reading = {
      report: {
        ...REPORT,
        origin: { x: 0, y: 0 },
        turned: [
          { label: 'Add', frame: { x: 16, y: 120, width: 72, height: 72 } },
        ],
      },
      frame: { x: 0, y: 24, width: 0.38, height: 0.38 },
      warnings: [],
    }

    expect(turnedOnScreen(reading)).toEqual([
      { label: 'Add', frame: { x: 16, y: 144, width: 72, height: 72 } },
    ])
    expect(
      turnedOnScreen({ report: REPORT, frame: FRAME, warnings: [] }),
    ).toBeUndefined()
  })
})

describe('pressablesOnScreen', () => {
  it('moves each frame to the screen, and tells none on the screen from a probe that gives none', () => {
    const reading = (pressables: ProbeReport['pressables']) => ({
      report: { ...REPORT, origin: { x: 0, y: 0 }, pressables },
      frame: { x: 0, y: 24, width: 0.38, height: 0.38 },
      warnings: [],
    })

    expect(
      pressablesOnScreen(
        reading([
          { id: 'tab', frame: { x: 16, y: 120, width: 80, height: 32 } },
        ]),
      ),
    ).toEqual([{ id: 'tab', frame: { x: 16, y: 144, width: 80, height: 32 } }])
    expect(pressablesOnScreen(reading([]))).toEqual([])
    expect(pressablesOnScreen(reading(undefined))).toBeUndefined()
    expect(pressablesOnScreen(undefined)).toBeUndefined()
  })
})

describe('describeProbe', () => {
  it('gives one line', () => {
    expect(describeProbe(REPORT)).toBe(
      'Probe: route "/", ltr, light, window 862.48 × 363.43 dp, safe area top 24, right 51.81, bottom 24, left 0 dp',
    )
  })

  it('says when the probe gives no safe area', () => {
    expect(
      describeProbe({
        window: { width: 400, height: 800 },
        scale: 2,
        direction: 'rtl',
      }),
    ).toBe('Probe: rtl, window 400 × 800 dp, no safe area')
  })

  it('gives pt for an iOS screen', () => {
    expect(describeProbe(REPORT, 'pt')).toBe(
      'Probe: route "/", ltr, light, window 862.48 × 363.43 pt, safe area top 24, right 51.81, bottom 24, left 0 pt',
    )
  })
})

describe('the probe in the recorded XCUITest tree of an iOS simulator', () => {
  interface RunnerNode {
    type: string
    label?: string
    frame: { x: number; y: number; width: number; height: number }
    children?: RunnerNode[]
  }

  function probeNodes(file: string): RunnerNode[] {
    const { tree } = JSON.parse(
      recordedIosText(`intel/b/screens/centred-defect/${file}`),
    ) as { tree: RunnerNode }
    const found: RunnerNode[] = []
    const walk = (node: RunnerNode): void => {
      if (node.label !== undefined && isProbeLabel(node.label)) found.push(node)
      node.children?.forEach(walk)
    }
    walk(tree)
    return found
  }

  /** The runner nodes as loupe's probe nodes. */
  function probesOf(found: readonly RunnerNode[]): ProbeNode[] {
    return found.map(({ label, frame }) => ({ label: label ?? '', frame }))
  }

  it('is one node of 1 × 1 pt at the corner, with the whole report in its label', () => {
    const found = probeNodes('portrait.tree.json')

    expect(found).toHaveLength(1)
    expect(found[0]).toMatchObject({
      type: 'other',
      frame: { x: 0, y: 0, width: 1, height: 1 },
    })
    expect(readProbe(probesOf(found))).toEqual({
      report: {
        insets: { top: 62, right: 0, bottom: 34, left: 0 },
        window: { width: 402, height: 874 },
        scale: 3,
        direction: 'ltr',
        colorScheme: 'light',
        route: '/centred/defect',
      },
      frame: { x: 0, y: 0, width: 1, height: 1 },
      warnings: [],
    })
  })

  it('gives the insets and the window of the landscape screen', () => {
    const found = probeNodes('landscapeLeft.tree.json')

    expect(readProbe(probesOf(found))?.report).toMatchObject({
      insets: { top: 0, right: 62, bottom: 21, left: 62 },
      window: { width: 874, height: 402 },
    })
  })
})
