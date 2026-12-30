import { describe, expect, it } from 'vitest'
import {
  encodeProbeReport,
  PROBE_FORMAT,
  PROBE_PREFIX,
  type ProbeReport,
} from './report'

const report = {
  insets: { top: 0, right: 59, bottom: 21, left: 59 },
  window: { width: 852, height: 393 },
  scale: 3,
  direction: 'ltr',
  colorScheme: 'dark',
  route: '/settings',
} satisfies ProbeReport

function decode(label: string): unknown {
  return JSON.parse(label.slice(PROBE_PREFIX.length))
}

describe('encodeProbeReport', () => {
  it('starts with the prefix and carries the report as JSON', () => {
    const label = encodeProbeReport(report)

    expect(label.startsWith('loupe:{')).toBe(true)
    expect(decode(label)).toEqual({ v: PROBE_FORMAT, ...report })
  })

  it('leaves the route out when the app does not pass it', () => {
    const { route: _route, ...rest } = report

    expect(decode(encodeProbeReport(rest))).toEqual({
      v: PROBE_FORMAT,
      ...rest,
    })
  })

  it('leaves out the insets and the colour scheme when they are unknown', () => {
    const { insets: _insets, colorScheme: _colorScheme, ...rest } = report

    expect(decode(encodeProbeReport(rest))).toEqual({
      v: PROBE_FORMAT,
      ...rest,
    })
  })

  it('carries the hitSlop of each view, with only its own fields', () => {
    const hitSlops = [
      {
        label: 'Remove tag',
        slop: { top: 12, right: 12, bottom: 12, left: 12 },
      },
    ]
    const larger = [
      {
        label: 'Remove tag',
        onPress: 'secret',
        slop: { top: 12, right: 12, bottom: 12, left: 12, x: 1 },
      },
    ]

    expect(decode(encodeProbeReport({ ...report, hitSlops: larger }))).toEqual({
      v: PROBE_FORMAT,
      ...report,
      hitSlops,
    })
  })

  it('carries where each scroll view ends, with only its own fields', () => {
    const frame = { x: 0, y: 0, width: 400, height: 800 }
    const scrolls = [{ frame, last: [{ id: 'save', height: 48, below: 32 }] }]
    const larger = [
      {
        frame: { ...frame, z: 1 },
        last: [{ id: 'save', height: 48, below: 32, value: 'secret' }],
      },
    ]

    expect(decode(encodeProbeReport({ ...report, scrolls: larger }))).toEqual({
      v: PROBE_FORMAT,
      ...report,
      scrolls,
    })
  })

  it("carries each view's frame and the probe's origin, with only their own fields", () => {
    const frame = { x: 16, y: 120, width: 84, height: 32 }
    const slop = { top: 8, right: 8, bottom: 8, left: 8 }
    const larger = { ...frame, z: 1 }
    const origin = { x: 0, y: 0, width: 1 }

    expect(
      decode(
        encodeProbeReport({
          ...report,
          hitSlops: [{ label: 'Send', slop, frame: larger }],
          origin,
        }),
      ),
    ).toEqual({
      v: PROBE_FORMAT,
      ...report,
      hitSlops: [{ label: 'Send', slop, frame }],
      origin: { x: 0, y: 0 },
    })
  })

  it('says that the hitSlops stopped at the limit only when they did', () => {
    const hitSlops = [
      { label: 'Chip', slop: { top: 8, right: 8, bottom: 8, left: 8 } },
    ]

    expect(
      decode(encodeProbeReport({ ...report, hitSlops, hitSlopsCut: true })),
    ).toEqual({ v: PROBE_FORMAT, ...report, hitSlops, hitSlopsCut: true })
    expect(
      decode(encodeProbeReport({ ...report, hitSlops, hitSlopsCut: false })),
    ).toEqual({ v: PROBE_FORMAT, ...report, hitSlops })
  })

  it('carries the box of each link, with only its own fields', () => {
    const link = { text: 'Open in Maps', width: 224.33, height: 40 }
    const links = [link]
    const larger = [{ ...link, href: 'https://example.com/?token=secret' }]

    expect(decode(encodeProbeReport({ ...report, links: larger }))).toEqual({
      v: PROBE_FORMAT,
      ...report,
      links,
    })
  })

  it('says that the links stopped at the limit only when they did', () => {
    const links = [{ label: 'Help', width: 40, height: 20 }]

    expect(
      decode(encodeProbeReport({ ...report, links, linksCut: true })),
    ).toEqual({ v: PROBE_FORMAT, ...report, links, linksCut: true })
    expect(
      decode(encodeProbeReport({ ...report, links, linksCut: false })),
    ).toEqual({ v: PROBE_FORMAT, ...report, links })
  })

  it('says that a see-through modal is in front only when one is', () => {
    expect(decode(encodeProbeReport({ ...report, seeThrough: true }))).toEqual({
      v: PROBE_FORMAT,
      ...report,
      seeThrough: true,
    })
    expect(
      decode(encodeProbeReport({ ...report, seeThrough: false })),
    ).not.toHaveProperty('seeThrough')
  })

  it('carries the views in turned views, with only their own fields, and says when they stopped at the limit', () => {
    const turnedView = {
      label: 'Add a part',
      frame: { x: 330.22, y: 770.11, width: 71.78, height: 71.78 },
    }
    const turned = [turnedView]
    const larger = [
      {
        ...turnedView,
        style: { transform: [{ rotate: '20deg' }] },
        frame: { ...turnedView.frame, z: 1 },
      },
    ]

    expect(
      decode(encodeProbeReport({ ...report, turned: larger, turnedCut: true })),
    ).toEqual({ v: PROBE_FORMAT, ...report, turned, turnedCut: true })
    expect(
      decode(encodeProbeReport({ ...report, turned, turnedCut: false })),
    ).toEqual({ v: PROBE_FORMAT, ...report, turned })
  })

  it('carries the views that take a press, with only their own fields, and says when they stopped at the limit', () => {
    const tab = {
      id: 'tab-scan',
      text: 'Scan',
      frame: { x: 0, y: 760, width: 80.33, height: 80 },
    }
    const pressables = [tab]
    const larger = [{ ...tab, onClick: 'secret' }]

    expect(
      decode(
        encodeProbeReport({
          ...report,
          pressables: larger,
          pressablesCut: true,
        }),
      ),
    ).toEqual({
      v: PROBE_FORMAT,
      ...report,
      pressables,
      pressablesCut: true,
    })
    expect(
      decode(
        encodeProbeReport({ ...report, pressables: [], pressablesCut: false }),
      ),
    ).toEqual({ v: PROBE_FORMAT, ...report, pressables: [] })
  })

  it('carries only the report fields of a larger object', () => {
    const larger = {
      ...report,
      token: 'secret',
      insets: { ...report.insets, frame: { x: 0 } },
    }

    expect(decode(encodeProbeReport(larger))).toEqual({
      v: PROBE_FORMAT,
      ...report,
    })
  })

  it('gives one line', () => {
    expect(encodeProbeReport(report)).not.toMatch(/\s/)
  })
})
