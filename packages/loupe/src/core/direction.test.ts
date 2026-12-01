import { describe, expect, it } from 'vitest'
import { describeRtl, restartInDirection } from './direction'
import { type Reloaded } from './reload'

const shown = (direction?: 'ltr' | 'rtl'): Reloaded => ({
  app: 'com.app',
  link: 'myapp://a',
  ms: 10,
  route: direction ? '/a' : undefined,
  direction,
  probe: direction !== undefined,
  warnings: [],
})

/**
 * A reload that runs `beforeStart`, then shows the next direction of
 * `directions` (the last one repeats). A write changes the flag once.
 */
function fake(directions: ReadonlyArray<'ltr' | 'rtl' | undefined>) {
  let starts = 0
  let writes = 0
  const reload = async (beforeStart: () => Promise<void>) => {
    await beforeStart()
    const direction = directions[Math.min(starts, directions.length - 1)]
    starts += 1
    return shown(direction)
  }
  const write = async () => {
    writes += 1
    return writes === 1
  }
  return { reload, write, starts: () => starts, writes: () => writes }
}

describe('restartInDirection', () => {
  it('starts the app once when it shows the direction', async () => {
    const app = fake(['rtl'])
    const done = await restartInDirection(
      'com.app',
      'on',
      app.reload,
      app.write,
    )
    expect(done).toMatchObject({ changed: true, starts: 1 })
    expect(done.shown.warnings).toEqual([])
  })

  it('writes and starts once more when the first start set the flag back', async () => {
    const app = fake(['ltr', 'rtl'])
    const done = await restartInDirection(
      'com.app',
      'on',
      app.reload,
      app.write,
    )
    expect(done).toMatchObject({ starts: 2, shown: { direction: 'rtl' } })
    expect(app.writes()).toBe(2)
  })

  it('gives unsupported when RTL never shows', async () => {
    const app = fake(['ltr'])
    await expect(
      restartInDirection('com.app', 'on', app.reload, app.write),
    ).rejects.toMatchObject({
      code: 'unsupported',
      message: expect.stringContaining('forcesRTL'),
    })
    expect(app.starts()).toBe(2)
  })

  it('warns when the app stays in RTL after off', async () => {
    const app = fake(['rtl'])
    const done = await restartInDirection(
      'com.app',
      'off',
      app.reload,
      app.write,
    )
    expect(done.shown.warnings).toEqual([
      expect.stringContaining('device language is RTL'),
    ])
  })

  it('warns that it saw no direction with no probe', async () => {
    const app = fake([undefined])
    const done = await restartInDirection(
      'com.app',
      'on',
      app.reload,
      app.write,
    )
    expect(done.starts).toBe(1)
    expect(done.shown.warnings).toEqual([expect.stringContaining('no probe')])
  })
})

describe('describeRtl', () => {
  it('says what changed, and the start', () => {
    expect(
      describeRtl({
        ...shown('rtl'),
        rtl: 'on',
        changed: true,
        setting: 'the flag',
        starts: 2,
      }),
    ).toBe(
      'RTL on: loupe changed the flag, and started the app twice: the first start set the flag back.\nStarted com.app again with myapp://a: it shows /a in RTL after 10 ms.',
    )
  })
})
