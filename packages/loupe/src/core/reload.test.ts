import { describe, expect, it } from 'vitest'
import { LoupeError } from './errors'
import { type ProbeReport } from './probe'
import { describeReloaded, type ShownReader, waitForShownApp } from './reload'

const FAST = { interval: 1, timeout: 200 }

const report = (route: string): ProbeReport => ({
  route,
  direction: 'ltr',
  scale: 2.625,
  window: { width: 411, height: 842 },
})

type Read = ProbeReport | undefined | LoupeError

/**
 * A reader that gives `reads` in order (the last one repeats); an error is
 * thrown. Each still wait gives `still`.
 */
function reader(reads: readonly Read[], still = true) {
  let index = 0
  let stills = 0
  const shown: ShownReader = {
    probe: async () => {
      const read = reads[Math.min(index, reads.length - 1)]
      index += 1
      if (read instanceof LoupeError) throw read
      return read
    },
    still: async () => {
      stills += 1
      return { still, frames: 2, ms: 1 }
    },
  }
  return { shown, reads: () => index, stills: () => stills }
}

const notInFront = new LoupeError(
  'app_not_in_front',
  'Another app is in front.',
)

describe('waitForShownApp', () => {
  it('gives the probe once it shows the route', async () => {
    const { shown, reads } = reader([notInFront, report('/a'), report('/b')])
    const app = await waitForShownApp(shown, {
      ...FAST,
      route: '/b',
      expectProbe: true,
    })
    expect(app.report?.route).toBe('/b')
    expect(reads()).toBe(3)
  })

  it('takes any route with no route to wait for', async () => {
    const { shown } = reader([report('/')])
    const app = await waitForShownApp(shown, { ...FAST, expectProbe: false })
    expect(app.report?.route).toBe('/')
  })

  it('waits for the probe of an app that had one, not for a still screen', async () => {
    const { shown, stills } = reader([undefined, undefined, report('/a')])
    const app = await waitForShownApp(shown, { ...FAST, expectProbe: true })
    expect(app.report?.route).toBe('/a')
    expect(stills()).toBe(0)
  })

  it('takes a still screen with no probe when the app had none', async () => {
    const { shown, reads, stills } = reader([undefined])
    const app = await waitForShownApp(shown, {
      ...FAST,
      route: '/a',
      expectProbe: false,
    })
    expect(app.report).toBeUndefined()
    expect(stills()).toBe(1)
    // One read before the still wait, one after it.
    expect(reads()).toBe(2)
  })

  it('takes a probe that shows only after the screen kept still', async () => {
    const { shown } = reader([undefined, report('/a')])
    const app = await waitForShownApp(shown, { ...FAST, expectProbe: false })
    expect(app.report?.route).toBe('/a')
  })

  it('names the route that showed when it never matches', async () => {
    const { shown } = reader([report('/other')])
    await expect(
      waitForShownApp(shown, { ...FAST, route: '/a', expectProbe: true }),
    ).rejects.toMatchObject({
      code: 'timeout',
      message: expect.stringMatching(/showed \/other, not \/a.*give link/),
    })
  })

  it('gives the last read error at the limit', async () => {
    const { shown } = reader([notInFront])
    await expect(
      waitForShownApp(shown, { ...FAST, expectProbe: true }),
    ).rejects.toMatchObject({
      code: 'timeout',
      message: expect.stringContaining('Another app is in front.'),
    })
  })

  it('stops on an error that is not "not yet"', async () => {
    const { shown } = reader([new LoupeError('tool_failed', 'adb failed.')])
    await expect(
      waitForShownApp(shown, { ...FAST, expectProbe: true }),
    ).rejects.toMatchObject({ code: 'tool_failed' })
  })
})

describe('describeReloaded', () => {
  it('says how the app started, and what it shows', () => {
    expect(
      describeReloaded({
        app: 'com.app',
        link: 'myapp://settings',
        ms: 900,
        route: '/settings',
        direction: 'rtl',
        probe: true,
        warnings: ['One.'],
      }),
    ).toBe(
      'Started com.app again with myapp://settings: it shows /settings in RTL after 900 ms.\nWarning: One.',
    )
    expect(
      describeReloaded({ app: 'com.app', ms: 5, probe: false, warnings: [] }),
    ).toBe(
      'Started com.app again from its launcher: it shows after 5 ms (no probe: loupe waited until the screen kept still).',
    )
  })
})
