import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import { type ScreenCheck } from './check'
import { type Orientation } from './display'
import { LoupeError } from './errors'
import { decodePng, encodePng, pngSize } from './png'
import {
  type DeviceLook,
  sweep,
  type SweepDriver,
  sweepReportSchema,
} from './sweep'
import { type ElementResult } from './wait'

const out = mkdtempSync(path.join(tmpdir(), 'loupe-sweep-'))
afterAll(() => rmSync(out, { recursive: true, force: true }))

const RED = [211, 47, 47, 255]
const GREY = [117, 117, 117, 255]

function shot(width = 480, height = 960): Buffer {
  const data = new Uint8Array(width * height * 4).fill(255)
  return encodePng({ width, height, data })
}

function checkOf(orientation: Orientation, passed: boolean): ScreenCheck {
  return {
    orientation,
    size: { width: 480, height: 960 },
    pixels: { width: 480, height: 960 },
    scale: 1,
    app: 'com.example.app',
    safeAreaSource: 'dumpsys',
    passed,
    results: [
      {
        rule: 'inset',
        passed,
        checked: 3,
        findings: passed
          ? []
          : [
              {
                element: {
                  type: 'Text',
                  frame: { x: 0, y: 0, width: 1, height: 1 },
                },
                message: 'Under the bar.',
                details: {},
              },
            ],
      },
    ],
    warnings: [],
  }
}

interface Script {
  /** The driver stops the app for a new text size, as on Android. */
  restartForTextSize?: boolean
  /** The links whose screen fails a rule. */
  defects?: string[]
  /** The links that give this error on the wait. */
  errors?: Record<string, LoupeError>
  /** No screenshot after an error. */
  noCapture?: boolean
  restore?: string[]
  /** The links whose screen scrolls. */
  scrolls?: string[]
  /** The links whose screen fails a rule after the scroll. */
  defectsBelow?: string[]
  /** The links that give this error on the scroll. */
  scrollErrors?: Record<string, LoupeError>
  /** What the scroll back gives: warnings, or an error. */
  back?: string[] | LoupeError
  /** The error of each restart. */
  reloadError?: LoupeError
  /** The directions whose switch stops the app. */
  restartFor?: string[]
  /** The error of the switch to each direction. */
  directionErrors?: Record<string, LoupeError>
  /** The warnings that setting each direction gives. */
  directionWarnings?: Record<string, string[]>
  /**
   * What the probe shows at each read after each link opens; the last one
   * stays, and the check sees it too. An error throws.
   */
  probe?: Record<string, (string | undefined | LoupeError)[]>
  /** What the probe shows after a cold open of each link, when it differs. */
  coldProbe?: Record<string, (string | undefined | LoupeError)[]>
  /** The route of the checked tree of each link, when it differs. */
  checkedRoute?: Record<string, string>
  /** The links whose screen doesn't change after they open. */
  unchanged?: string[]
  /** loupe can't take the screen before a link. */
  noBefore?: boolean
  /** The error of the switch to each theme. */
  themeErrors?: Record<string, LoupeError>
  /** The links whose open fails with this error. */
  openErrors?: Record<string, LoupeError>
  /** The links whose app keeps portrait: the turn gives orientation_locked. */
  lockedLinks?: string[]
  /** Each screenshot has the orientation of the screen: 960 × 480 in landscape. */
  turnShots?: boolean
  /** What the wait for the element of each link gives. By default it comes. */
  elements?: Record<string, ElementResult | LoupeError>
}

function fakeDriver(
  {
    defects = [],
    errors = {},
    noCapture,
    restore = [],
    scrolls = [],
    defectsBelow = [],
    scrollErrors = {},
    back = [],
    reloadError,
    restartFor = [],
    directionErrors = {},
    directionWarnings = {},
    probe = {},
    coldProbe = {},
    checkedRoute = {},
    unchanged = [],
    noBefore,
    themeErrors = {},
    openErrors = {},
    lockedLinks = [],
    turnShots,
    restartForTextSize = false,
    elements = {},
  }: Script = {},
  start: DeviceLook = { orientation: 'portrait', theme: 'light' },
) {
  const calls: string[] = []
  const look = { ...start }
  let url = ''
  let openedCold = false
  let below = false
  let reads = 0
  let allReads = 0
  const expectedRoutes: (string | undefined)[] = []
  const watched = { befores: 0, changes: 0 }
  let textScale = 1
  const shotNow = () =>
    turnShots && look.orientation.startsWith('landscape')
      ? shot(960, 480)
      : shot()
  const answersNow = () =>
    (openedCold ? coldProbe[url] : undefined) ?? probe[url] ?? [undefined]
  const shownRoute = () => {
    const last = answersNow().at(-1)
    return typeof last === 'string' ? last : undefined
  }
  const driver: SweepDriver = {
    look: async () => ({ ...start }),
    open: async (link, { cold, direction, probe }) => {
      url = link
      openedCold = cold
      reads = 0
      calls.push(
        `open ${link}${cold ? ' cold' : ''}${cold && direction ? ` ${direction}` : ''}${cold && probe ? ' probe' : ''}`,
      )
      const error = openErrors[link]
      if (error) throw error
    },
    setDirection: async (direction) => {
      calls.push(`direction ${direction}`)
      const error = directionErrors[direction]
      if (error) throw error
      return {
        restarted: restartFor.includes(direction),
        warnings: directionWarnings[direction],
      }
    },
    reload: async () => {
      calls.push('reload')
      if (reloadError) throw reloadError
    },
    rotate: async (orientation) => {
      if (lockedLinks.includes(url) && look.orientation !== orientation) {
        throw new LoupeError('orientation_locked', 'The app keeps portrait.')
      }
      if (look.orientation !== orientation) calls.push(`rotate ${orientation}`)
      look.orientation = orientation
    },
    setTheme: async (theme) => {
      const error = themeErrors[theme]
      if (error) throw error
      if (look.theme !== theme) calls.push(`theme ${theme}`)
      look.theme = theme
      return theme === 'dark' && url.endsWith('/fixed') ? ['Kept light.'] : []
    },
    textSize: async () => textScale,
    setTextSize: async (scale) => {
      calls.push(`text size ${scale}`)
      // As an iOS simulator: 2 is the size of 1.94.
      const changed = textScale !== (scale === 2 ? 1.94 : scale)
      textScale = scale === 2 ? 1.94 : scale
      return { scale: textScale, restarted: restartForTextSize && changed }
    },
    waitForElement: async ({ by, value }) => {
      calls.push(`wait for ${by} ${value}`)
      const answer = elements[url] ?? {
        element: { type: 'Text', frame: { x: 0, y: 0, width: 9, height: 9 } },
        reads: 1,
        ms: 0,
      }
      if (answer instanceof LoupeError) throw answer
      return answer
    },
    waitStill: async () => {
      const error = errors[url]
      if (error) throw error
    },
    screenBefore: async () => {
      watched.befores += 1
      if (noBefore) return undefined
      return {
        changed: async () => {
          watched.changes += 1
          return { changed: !unchanged.includes(url), frames: 1, ms: 250 }
        },
      }
    },
    probeRoute: async (expected) => {
      expectedRoutes.push(expected)
      const answers = answersNow()
      const answer = answers[Math.min(reads, answers.length - 1)]
      reads += 1
      allReads += 1
      if (answer instanceof LoupeError) throw answer
      return answer
    },
    check: async () => ({
      check: checkOf(
        look.orientation,
        !(below ? defectsBelow : defects).includes(url),
      ),
      png: shotNow(),
      route: checkedRoute[url] ?? shownRoute(),
    }),
    capture: async () => {
      if (noCapture) throw new LoupeError('app_not_in_front', 'Not in front.')
      return shotNow()
    },
    scroll: async () => {
      calls.push(`scroll ${url}`)
      const error = scrollErrors[url]
      if (error) throw error
      if (!scrolls.includes(url)) return undefined
      below = true
      return {
        back: async () => {
          calls.push(`back ${url}`)
          below = false
          if (back instanceof LoupeError) throw back
          return back
        },
      }
    },
    restore: async (to, changed) => {
      calls.push(
        `restore ${to.orientation} ${to.theme} ${changed.orientation} ${changed.theme}${changed.direction ? ' direction' : ''}`,
      )
      return restore
    },
  }
  return {
    driver,
    calls,
    probeReads: () => allReads,
    expectedRoutes,
    watched: () => ({ ...watched }),
  }
}

function pixel(file: string, x: number, y: number): number[] {
  const image = decodePng(readFileSync(file))
  return [...image.data.subarray((y * image.width + x) * 4).subarray(0, 4)]
}

const A = 'app://a'
const B = 'app://b'

describe('sweep', () => {
  it('checks each link in the look of the device, and changes nothing', async () => {
    const folder = path.join(out, 'plain')
    const { driver, calls } = fakeDriver({ defects: [B] })

    const report = await sweep(driver, { urls: [A, B], out: folder })

    expect(calls).toEqual([
      `open ${A}`,
      `open ${B}`,
      'restore portrait light false false',
    ])
    expect(report.variants[0]).not.toHaveProperty('scrolledSheet')
    expect(report).toMatchObject({
      out: folder,
      passed: false,
      variants: [
        {
          name: 'portrait-light',
          orientation: 'portrait',
          theme: 'light',
          sheet: path.join(folder, 'portrait-light.png'),
          screens: 2,
          failed: 1,
        },
      ],
      screens: [
        {
          number: 1,
          url: A,
          variant: 'portrait-light',
          passed: true,
          screenshot: path.join(folder, 'portrait-light', '01.png'),
        },
        { number: 2, url: B, passed: false, check: { passed: false } },
      ],
      warnings: [],
    })
    expect(pngSize(readFileSync(report.screens[1]?.screenshot ?? ''))).toEqual({
      width: 480,
      height: 960,
    })
  })

  it('writes the report as report.json', async () => {
    const folder = path.join(out, 'report')
    const { driver } = fakeDriver({ defects: [A] })

    const report = await sweep(driver, { urls: [A], out: folder })
    const saved: unknown = JSON.parse(
      readFileSync(path.join(folder, 'report.json'), 'utf8'),
    )

    expect(sweepReportSchema.parse(saved)).toEqual(report)
    expect(report.screens[0]?.check?.results[0]?.findings).toHaveLength(1)
  })

  it('checks each link at each text size, and puts the size back', async () => {
    const folder = path.join(out, 'text-sizes')
    const { driver, calls } = fakeDriver()

    const report = await sweep(driver, {
      urls: [A, B],
      textSizes: [1, 2],
      out: folder,
    })

    expect(report.variants).toMatchObject([
      { name: 'portrait-light-text-1', textScale: 1, screens: 2 },
      { name: 'portrait-light-text-2', textScale: 1.94, screens: 2 },
    ])
    expect(
      report.screens.map(({ variant, textScale }) => [variant, textScale]),
    ).toEqual([
      ['portrait-light-text-1', 1],
      ['portrait-light-text-1', 1],
      ['portrait-light-text-2', 1.94],
      ['portrait-light-text-2', 1.94],
    ])
    expect(calls).toEqual([
      'text size 1',
      `open ${A}`,
      `open ${B}`,
      'text size 2',
      `open ${A}`,
      `open ${B}`,
      'text size 1',
      'restore portrait light false false',
    ])
    expect(existsSync(path.join(folder, 'portrait-light-text-2.png'))).toBe(
      true,
    )
  })

  it('opens the first link cold after a text size that stopped the app', async () => {
    const { driver, calls } = fakeDriver({ restartForTextSize: true })

    await sweep(driver, {
      urls: [A, B],
      textSizes: [1, 2],
      out: path.join(out, 'text-size-restart'),
    })

    expect(calls).toEqual([
      'text size 1',
      `open ${A}`,
      `open ${B}`,
      'text size 2',
      `open ${A} cold`,
      `open ${B}`,
      'text size 1',
      'restore portrait light false false',
    ])
  })

  it('names no text size, and sets none, in a sweep with no text sizes', async () => {
    const { driver, calls } = fakeDriver()

    const report = await sweep(driver, {
      urls: [A],
      out: path.join(out, 'no-text-sizes'),
    })

    expect(report.variants.map(({ name }) => name)).toEqual(['portrait-light'])
    expect(report.screens[0]).not.toHaveProperty('textScale')
    expect(calls.some((call) => call.startsWith('text size'))).toBe(false)
  })

  it('crosses the orientations with the themes, and puts both back', async () => {
    const folder = path.join(out, 'variants')
    const { driver, calls } = fakeDriver()

    const report = await sweep(driver, {
      urls: [A, B],
      orientations: ['portrait', 'landscape-left'],
      themes: ['light', 'dark'],
      out: folder,
    })

    expect(report.variants.map(({ name }) => name)).toEqual([
      'portrait-light',
      'portrait-dark',
      'landscape-left-light',
      'landscape-left-dark',
    ])
    expect(report.screens).toHaveLength(8)
    expect(report.passed).toBe(true)
    // Each change comes after the first link of its variant is open.
    expect(calls).toEqual([
      `open ${A}`,
      `open ${B}`,
      `open ${A}`,
      'theme dark',
      `open ${B}`,
      `open ${A}`,
      'rotate landscape-left',
      'theme light',
      `open ${B}`,
      `open ${A}`,
      'theme dark',
      `open ${B}`,
      'restore portrait light true true',
    ])
  })

  it('keeps the error of a screen, and goes on with the next one', async () => {
    const folder = path.join(out, 'errors')
    const { driver } = fakeDriver({
      errors: {
        [A]: new LoupeError('timeout', "The screen didn't keep still."),
      },
    })

    const report = await sweep(driver, { urls: [A, B], out: folder })

    expect(report.passed).toBe(false)
    expect(report.screens[0]).toMatchObject({
      passed: false,
      error: { code: 'timeout', message: "The screen didn't keep still." },
      screenshot: path.join(folder, 'portrait-light', '01.png'),
    })
    expect(report.screens[0]?.check).toBeUndefined()
    expect(report.screens[1]).toMatchObject({ number: 2, passed: true })
    expect(report.variants[0]).toMatchObject({ screens: 2, failed: 1 })
  })

  it('draws a red cell for a failed screen, also with no screenshot', async () => {
    const folder = path.join(out, 'sheet')
    const { driver } = fakeDriver({
      errors: { [A]: new LoupeError('no_handler', 'No app opens it.') },
      noCapture: true,
    })

    const report = await sweep(driver, { urls: [A, B], out: folder })
    const sheet = report.variants[0]?.sheet ?? ''

    expect(report.screens[0]?.screenshot).toBeUndefined()
    // Two 240 × 480 thumbnails with a 4 px frame, 8 px apart.
    expect(pngSize(readFileSync(sheet))).toEqual({ width: 520, height: 504 })
    expect(pixel(sheet, 8 + 247, 8 + 487)).toEqual(RED)
    expect(pixel(sheet, 8 + 124, 8 + 244)).toEqual([0, 0, 0, 255])
    expect(pixel(sheet, 264 + 247, 8 + 487)).toEqual(GREY)
    expect(pixel(sheet, 264 + 124, 8 + 244)).toEqual([255, 255, 255, 255])
  })

  it('keeps the warnings of each direction it set, with its name', async () => {
    const { driver } = fakeDriver({
      directionWarnings: { rtl: ['The app has no probe.'] },
    })

    const report = await sweep(driver, {
      urls: ['app://sides/fixed'],
      directions: ['ltr', 'rtl'],
      out: path.join(out, 'direction-warnings'),
    })

    expect(report.warnings).toEqual(['RTL: The app has no probe.'])
  })

  it('keeps the warnings of a screen, and of the restore', async () => {
    const { driver } = fakeDriver({ restore: ['The theme stays dark.'] })

    const report = await sweep(driver, {
      urls: ['app://sides/fixed'],
      themes: ['dark'],
      out: path.join(out, 'warnings'),
    })

    expect(report.screens[0]?.warnings).toEqual(['Kept light.'])
    expect(report.warnings).toEqual(['The theme stays dark.'])
    expect(report.variants[0]?.theme).toBe('dark')
  })

  it('names the variant by a setting that is not a theme', async () => {
    const { driver } = fakeDriver(
      {},
      { orientation: 'landscape-right', theme: 'auto' },
    )

    const report = await sweep(driver, {
      urls: [A],
      out: path.join(out, 'auto'),
    })

    expect(report.variants[0]?.name).toBe('landscape-right-auto')
  })

  it('puts the look back when a call fails with no loupe error', async () => {
    const { driver, calls } = fakeDriver()
    driver.check = async () => {
      throw new TypeError('broken')
    }

    await expect(
      sweep(driver, {
        urls: [A],
        orientations: ['landscape-left'],
        out: path.join(out, 'broken'),
      }),
    ).rejects.toThrow('broken')
    expect(calls.at(-1)).toBe('restore portrait light true false')
  })

  it('numbers the files with 3 digits from 100 links', async () => {
    const folder = path.join(out, 'many')
    const urls = Array.from({ length: 100 }, (_, index) => `app://s/${index}`)
    const { driver } = fakeDriver()
    driver.check = async () => ({
      check: checkOf('portrait', true),
      png: shot(24, 48),
    })

    const report = await sweep(driver, { urls, out: folder })

    expect(report.screens[0]?.screenshot).toBe(
      path.join(folder, 'portrait-light', '001.png'),
    )
    expect(report.screens[99]?.screenshot).toBe(
      path.join(folder, 'portrait-light', '100.png'),
    )
  })

  it('checks each screen again after one scroll down, and scrolls back', async () => {
    const folder = path.join(out, 'scroll')
    const { driver, calls } = fakeDriver({ scrolls: [A], defectsBelow: [A] })

    const report = await sweep(driver, {
      urls: [A, B],
      out: folder,
      scroll: true,
    })

    expect(calls).toEqual([
      `open ${A}`,
      `scroll ${A}`,
      `back ${A}`,
      `open ${B}`,
      `scroll ${B}`,
      'restore portrait light false false',
    ])
    expect(report.screens).toMatchObject([
      {
        number: 1,
        url: A,
        scrolled: false,
        passed: true,
        screenshot: path.join(folder, 'portrait-light', '01.png'),
      },
      {
        number: 1,
        url: A,
        scrolled: true,
        passed: false,
        check: { passed: false },
        screenshot: path.join(folder, 'portrait-light', '01-scrolled.png'),
        warnings: [],
      },
      { number: 2, url: B, scrolled: false, passed: true },
    ])
    expect(report.passed).toBe(false)
    expect(report.variants).toEqual([
      expect.objectContaining({
        sheet: path.join(folder, 'portrait-light.png'),
        scrolledSheet: path.join(folder, 'portrait-light-scrolled.png'),
        screens: 3,
        failed: 1,
      }),
    ])
    // One 240 × 480 thumbnail in a red frame: only link 1 scrolled.
    const sheet = report.variants[0]?.scrolledSheet ?? ''
    expect(pngSize(readFileSync(sheet))).toEqual({ width: 264, height: 504 })
    expect(pixel(sheet, 8 + 247, 8 + 487)).toEqual(RED)
  })

  it('keeps the error of a scroll, and the warnings of the way back', async () => {
    const { driver } = fakeDriver({
      scrolls: [B],
      scrollErrors: {
        [A]: new LoupeError('not_idle', 'The screen never kept still.'),
      },
      back: ['The top did not come back.'],
    })

    const report = await sweep(driver, {
      urls: [A, B],
      out: path.join(out, 'scroll-errors'),
      scroll: true,
    })

    expect(report.screens).toMatchObject([
      { url: A, scrolled: false, passed: true },
      {
        url: A,
        scrolled: true,
        passed: false,
        error: { code: 'not_idle', message: 'The screen never kept still.' },
        screenshot: expect.stringMatching(/01-scrolled\.png$/),
      },
      { url: B, scrolled: false, passed: true },
      {
        url: B,
        scrolled: true,
        passed: true,
        warnings: ['The top did not come back.'],
      },
    ])
  })

  it('warns when loupe could not scroll back to the top', async () => {
    const { driver } = fakeDriver({
      scrolls: [A],
      back: new LoupeError('app_not_in_front', 'Another app is in front.'),
    })

    const report = await sweep(driver, {
      urls: [A],
      out: path.join(out, 'scroll-back'),
      scroll: true,
    })

    expect(report.screens[1]?.warnings).toEqual([
      "loupe couldn't scroll back to the top, so the next check of this link can start lower down: Another app is in front.",
    ])
  })

  it('scrolls no screen that loupe could not open', async () => {
    const { driver, calls } = fakeDriver({
      scrolls: [A],
      errors: {
        [A]: new LoupeError('timeout', "The screen didn't keep still."),
      },
    })

    const report = await sweep(driver, {
      urls: [A],
      out: path.join(out, 'scroll-none'),
      scroll: true,
    })

    expect(calls).not.toContain(`scroll ${A}`)
    expect(report.screens).toHaveLength(1)
    expect(report.variants[0]).not.toHaveProperty('scrolledSheet')
  })
})

describe('sweep, progress and cancel', () => {
  it('stops the app before each N-th link, over the variants', async () => {
    const C = 'app://c'
    const { driver, calls } = fakeDriver()

    const report = await sweep(driver, {
      urls: [A, B, C],
      orientations: ['portrait', 'landscape-left'],
      out: path.join(out, 'reload'),
      reloadEvery: 2,
    })

    expect(calls).toEqual([
      `open ${A}`,
      `open ${B}`,
      'reload',
      `open ${C} cold`,
      `open ${A}`,
      'rotate landscape-left',
      'reload',
      `open ${B} cold`,
      `open ${C}`,
      'restore portrait light true false',
    ])
    expect(report.screens.map((screen) => screen.reloaded)).toEqual([
      false,
      false,
      true,
      false,
      true,
      false,
    ])
  })

  it('keeps a failed restart as the error of its screen, and goes on', async () => {
    const { driver, calls } = fakeDriver({
      reloadError: new LoupeError('tool_failed', 'am force-stop failed.'),
    })

    const report = await sweep(driver, {
      urls: [A, B],
      out: path.join(out, 'reload-error'),
      reloadEvery: 1,
    })

    expect(calls).toEqual([
      `open ${A}`,
      'reload',
      'restore portrait light false false',
    ])
    expect(report.screens[1]).toMatchObject({
      url: B,
      reloaded: true,
      passed: false,
      error: { code: 'tool_failed' },
    })
  })

  it('sets each direction once, before its variants, and opens cold after a switch', async () => {
    const { driver, calls } = fakeDriver({ restartFor: ['rtl'] })

    const report = await sweep(driver, {
      urls: [A, B],
      orientations: ['portrait', 'landscape-left'],
      directions: ['ltr', 'rtl'],
      out: path.join(out, 'directions'),
    })

    expect(calls).toEqual([
      'direction ltr',
      `open ${A}`,
      `open ${B}`,
      `open ${A}`,
      'rotate landscape-left',
      `open ${B}`,
      'direction rtl',
      `open ${A} cold rtl`,
      'rotate portrait',
      `open ${B}`,
      `open ${A}`,
      'rotate landscape-left',
      `open ${B}`,
      'restore portrait light true false direction',
    ])
    expect(
      report.variants.map(({ name, direction }) => [name, direction]),
    ).toEqual([
      ['portrait-light-ltr', 'ltr'],
      ['landscape-left-light-ltr', 'ltr'],
      ['portrait-light-rtl', 'rtl'],
      ['landscape-left-light-rtl', 'rtl'],
    ])
    expect(report.screens.map((screen) => screen.variant)).toContain(
      'landscape-left-light-rtl',
    )
  })

  it('puts the look back and gives the error when a direction fails', async () => {
    const { driver, calls } = fakeDriver({
      directionErrors: {
        rtl: new LoupeError('unsupported', 'No app.json.'),
      },
    })

    await expect(
      sweep(driver, {
        urls: [A],
        directions: ['ltr', 'rtl'],
        out: path.join(out, 'direction-error'),
      }),
    ).rejects.toMatchObject({ code: 'unsupported' })
    expect(calls).toEqual([
      'direction ltr',
      `open ${A}`,
      'direction rtl',
      'restore portrait light false false direction',
    ])
  })

  it('gives the progress after each link of each variant', async () => {
    const { driver } = fakeDriver({ defects: [B], scrolls: [A] })
    const updates: unknown[] = []

    await sweep(
      driver,
      {
        urls: [A, B],
        orientations: ['portrait', 'landscape-left'],
        out: path.join(out, 'progress'),
        scroll: true,
      },
      { progress: (update) => updates.push(update) },
    )

    expect(updates).toEqual([
      {
        progress: 1,
        total: 4,
        message: 'portrait-light, link 1 of 2: passed; scrolled: passed',
      },
      { progress: 2, total: 4, message: 'portrait-light, link 2 of 2: failed' },
      {
        progress: 3,
        total: 4,
        message: 'landscape-left-light, link 1 of 2: passed; scrolled: passed',
      },
      {
        progress: 4,
        total: 4,
        message: 'landscape-left-light, link 2 of 2: failed',
      },
    ])
  })

  it('stops before the next link when the call is cancelled, and puts the look back', async () => {
    const folder = path.join(out, 'cancelled')
    const { driver, calls } = fakeDriver()
    const controller = new AbortController()

    const swept = sweep(
      driver,
      { urls: [A, B], orientations: ['landscape-left'], out: folder },
      { signal: controller.signal, progress: () => controller.abort() },
    )

    await expect(swept).rejects.toMatchObject({
      code: 'cancelled',
      message: expect.stringContaining('after 1 of 2 screens'),
    })
    expect(calls).toEqual([
      `open ${A}`,
      'rotate landscape-left',
      'restore portrait light true false',
    ])
    expect(() => readFileSync(path.join(folder, 'report.json'))).toThrow()
  })

  it('stops at a cancel inside a screen, and keeps it out of the report', async () => {
    const { driver, calls } = fakeDriver({
      errors: { [A]: new LoupeError('cancelled', 'The call was cancelled.') },
    })

    await expect(
      sweep(driver, { urls: [A, B], out: path.join(out, 'cancel-inside') }),
    ).rejects.toMatchObject({ code: 'cancelled' })
    expect(calls).toEqual([`open ${A}`, 'restore portrait light false false'])
  })
})

/** The route of a test link: `/a` for `app://a`, and none for another scheme. */
const routeOf = (link: string) =>
  link.startsWith('app://') ? `/${link.slice('app://'.length)}` : undefined

describe('sweep, the route of each link', () => {
  it('waits until the probe shows the route of the link, and keeps the route in the screen', async () => {
    const { driver, probeReads, expectedRoutes } = fakeDriver({
      probe: { [A]: ['/a'], [B]: ['/a', '/a', '/b'] },
    })

    const report = await sweep(driver, {
      urls: [A, B],
      out: path.join(out, 'route'),
      routeOf,
    })

    expect(report.screens).toMatchObject([
      { number: 1, route: '/a', passed: true },
      { number: 2, route: '/b', passed: true },
    ])
    expect(probeReads()).toBe(4)
    expect(expectedRoutes).toEqual(['/a', '/b', '/b', '/b'])
    expect(report.warnings).toEqual([])
  })

  it('reads again past a screen it cannot read, and past one with no probe after a probe showed', async () => {
    const { driver } = fakeDriver({
      probe: {
        [A]: ['/a'],
        [B]: [new LoupeError('not_idle', 'The screen moves.'), undefined, '/b'],
      },
    })

    const report = await sweep(driver, {
      urls: [A, B],
      out: path.join(out, 'route-not-yet'),
      routeOf,
    })

    expect(report.screens[1]).toMatchObject({ route: '/b', passed: true })
  })

  it('gives timeout to a screen whose route does not come, and goes on', async () => {
    const C = 'app://c'
    const { driver } = fakeDriver({
      probe: { [A]: ['/a'], [B]: ['/a'], [C]: ['/c'] },
    })

    const report = await sweep(driver, {
      urls: [A, B, C],
      out: path.join(out, 'route-timeout'),
      routeOf,
      routeTimeout: 300,
    })

    expect(report.screens[1]).toMatchObject({
      number: 2,
      route: '/a',
      passed: false,
      error: {
        code: 'timeout',
        message: expect.stringContaining(
          "The link opened, but the app didn't show its route /b in",
        ),
      },
    })
    expect(report.screens[1]?.error?.message).toContain('the probe showed /a.')
    expect(report.screens[1]?.error?.message).toContain(
      'In a long sweep, reloadEvery starts the app again each N links',
    )
    expect(report.screens[1]?.check).toBeUndefined()
    expect(report.screens[1]?.screenshot).toBeDefined()
    expect(report.screens[2]).toMatchObject({ route: '/c', passed: true })
  })

  it('names no reloadEvery in that timeout when the sweep has one', async () => {
    const { driver } = fakeDriver({
      probe: { [A]: ['/a'], [B]: ['/a'] },
    })

    const report = await sweep(driver, {
      urls: [A, B],
      out: path.join(out, 'route-timeout-reloads'),
      routeOf,
      routeTimeout: 300,
      reloadEvery: 5,
    })

    expect(report.screens[1]?.error?.code).toBe('timeout')
    expect(report.screens[1]?.error?.message).not.toContain('reloadEvery')
  })

  it('gives no check of a screen whose checked tree shows another route', async () => {
    const { driver } = fakeDriver({
      probe: { [A]: ['/a'] },
      checkedRoute: { [A]: '/b' },
    })

    const report = await sweep(driver, {
      urls: [A],
      out: path.join(out, 'route-moved'),
      routeOf,
    })

    expect(report.screens[0]).toMatchObject({
      route: '/b',
      passed: false,
      error: {
        code: 'timeout',
        message: expect.stringContaining(
          'showed /b when loupe checked the screen, not /a',
        ),
      },
    })
    expect(report.screens[0]?.check).toBeUndefined()
    expect(report.screens[0]?.screenshot).toBeDefined()
  })

  it('waits for no route when the app shows no probe, and names the links it could not confirm', async () => {
    const { driver, probeReads } = fakeDriver()

    const report = await sweep(driver, {
      urls: [A, B],
      out: path.join(out, 'route-no-probe'),
      routeOf,
    })

    expect(report.passed).toBe(true)
    expect(probeReads()).toBe(2)
    expect(report.screens[0]).not.toHaveProperty('route')
    expect(report.warnings).toEqual([
      expect.stringMatching(
        /^The screens of links 1 and 2 showed no probe with a route\. loupe waited only until the screen changed after each link, so it couldn't confirm/,
      ),
    ])
  })

  it('names the links whose route loupe cannot tell', async () => {
    const { driver, probeReads } = fakeDriver({ probe: { [A]: ['/a'] } })

    const report = await sweep(driver, {
      urls: [A, 'https://example.com/'],
      out: path.join(out, 'route-unknown'),
      routeOf,
    })

    expect(probeReads()).toBe(1)
    expect(report.warnings).toEqual([
      expect.stringMatching(
        /^loupe can't tell the route that link 2 opens\. It waited only until the screen changed/,
      ),
    ])
  })

  it('reads no probe with no routeOf', async () => {
    const { driver, probeReads } = fakeDriver({ probe: { [A]: ['/a'] } })

    const report = await sweep(driver, {
      urls: [A],
      out: path.join(out, 'route-none'),
    })

    expect(probeReads()).toBe(0)
    expect(report.screens[0]?.route).toBe('/a')
    expect(report.warnings).toEqual([])
  })
})

describe('sweep, a screen with no probe route', () => {
  it('waits until the screen changes after each link', async () => {
    const { driver, watched } = fakeDriver()

    const report = await sweep(driver, {
      urls: [A, B],
      out: path.join(out, 'change'),
    })

    expect(watched()).toEqual({ befores: 2, changes: 2 })
    expect(report.screens.map(({ warnings }) => warnings)).toEqual([[], []])
    expect(report.warnings).toEqual([])
  })

  it('warns when the screen did not change after the link, and still checks it', async () => {
    const { driver } = fakeDriver({ unchanged: [B] })

    const report = await sweep(driver, {
      urls: [A, B],
      out: path.join(out, 'change-none'),
    })

    expect(report.screens[1]).toMatchObject({
      passed: true,
      check: { passed: true },
      warnings: [
        expect.stringMatching(
          /^The screen didn't change in 250 ms after loupe opened the link, so this check can be of the screen of the link before/,
        ),
      ],
    })
  })

  it('takes no screen before a link once a probe route showed', async () => {
    const { driver, watched } = fakeDriver({
      probe: { [A]: ['/a'], [B]: ['/b'] },
    })

    await sweep(driver, {
      urls: [A, B],
      out: path.join(out, 'change-probe'),
      routeOf,
    })

    // Only before the first link, and the route of that link proved it.
    expect(watched()).toEqual({ befores: 1, changes: 0 })
  })

  it('waits for a change after a link whose route loupe cannot tell', async () => {
    const WEB = 'https://example.com/'
    const { driver, watched } = fakeDriver({ probe: { [A]: ['/a'] } })

    await sweep(driver, {
      urls: [A, WEB],
      out: path.join(out, 'change-unknown'),
      routeOf,
    })

    expect(watched()).toEqual({ befores: 2, changes: 1 })
  })

  it('takes no screen before the same link again, or before a cold open', async () => {
    const again = fakeDriver()
    await sweep(again.driver, {
      urls: [A],
      orientations: ['portrait', 'landscape-left'],
      out: path.join(out, 'change-again'),
    })
    expect(again.watched()).toEqual({ befores: 1, changes: 1 })

    const cold = fakeDriver()
    await sweep(cold.driver, {
      urls: [A, B],
      reloadEvery: 1,
      out: path.join(out, 'change-cold'),
    })
    expect(cold.watched()).toEqual({ befores: 1, changes: 1 })
  })

  it('checks with no wait when loupe cannot take the screen before', async () => {
    const { driver, watched } = fakeDriver({ noBefore: true })

    const report = await sweep(driver, {
      urls: [A, B],
      out: path.join(out, 'change-no-before'),
    })

    expect(watched()).toEqual({ befores: 2, changes: 0 })
    expect(report.passed).toBe(true)
  })
})

describe('sweep, a restart', () => {
  it('opens cold with the probe, and waits longer for the route', async () => {
    const { driver, calls } = fakeDriver({
      probe: { [A]: ['/a'], [B]: [undefined, undefined, undefined, '/b'] },
    })

    const report = await sweep(driver, {
      urls: [A, B],
      out: path.join(out, 'restart'),
      routeOf,
      reloadEvery: 1,
      routeTimeout: 300,
      restartTimeout: 5000,
    })

    expect(calls).toEqual([
      `open ${A}`,
      'reload',
      `open ${B} cold probe`,
      'restore portrait light false false',
    ])
    expect(report.screens[1]).toMatchObject({
      reloaded: true,
      route: '/b',
      passed: true,
    })
  })

  it('gives timeout when the route does not come after a restart', async () => {
    const { driver } = fakeDriver({
      probe: { [A]: ['/a'], [B]: [undefined] },
    })

    const report = await sweep(driver, {
      urls: [A, B],
      out: path.join(out, 'restart-timeout'),
      routeOf,
      reloadEvery: 1,
      restartTimeout: 300,
    })

    expect(report.screens[1]).toMatchObject({
      reloaded: true,
      passed: false,
      error: {
        code: 'timeout',
        message: expect.stringMatching(
          /^The app started again, but it didn't show the route of the link, \/b, in \d+ ms: no read showed the probe with a route\./,
        ),
      },
    })
    expect(report.screens[1]?.check).toBeUndefined()
  })
})

describe('sweep, a theme that the app does not show', () => {
  it('stops that variant, and goes on with the next', async () => {
    const { driver, calls } = fakeDriver({
      themeErrors: {
        dark: new LoupeError('timeout', "The app doesn't show the dark theme."),
      },
    })

    const report = await sweep(driver, {
      urls: [A, B],
      themes: ['dark', 'light'],
      out: path.join(out, 'theme-not-shown'),
    })

    expect(
      report.screens.map(({ variant, number, passed, error }) => [
        variant,
        number,
        passed,
        error?.code,
      ]),
    ).toEqual([
      ['portrait-dark', 1, false, 'timeout'],
      ['portrait-dark', 2, false, 'timeout'],
      ['portrait-light', 1, true, undefined],
      ['portrait-light', 2, true, undefined],
    ])
    expect(report.screens[1]?.error?.message).toBe(
      "loupe checked no screen of portrait-dark: The app doesn't show the dark theme.",
    )
    // Link 2 of the dark variant doesn't open.
    expect(calls.filter((call) => call.startsWith('open'))).toEqual([
      `open ${A}`,
      `open ${A}`,
      `open ${B}`,
    ])
  })
})

describe('sweep, a screen that never keeps still', () => {
  const moving = new LoupeError('timeout', "The screen didn't keep still.")

  it("checks it with a warning when the probe showed the link's route", async () => {
    const { driver } = fakeDriver({
      probe: { [A]: ['/a'] },
      errors: { [A]: moving },
    })

    const report = await sweep(driver, {
      urls: [A],
      out: path.join(out, 'moving'),
      routeOf,
    })

    expect(report.screens[0]).toMatchObject({
      passed: true,
      check: { passed: true },
      warnings: [
        expect.stringMatching(
          /^The screen didn't keep still, but the app's probe showed the route of the link, so loupe checked it/,
        ),
      ],
    })
    expect(report.screens[0]).not.toHaveProperty('error')
  })

  it('keeps the error with no probe route, and for an error that is not timeout', async () => {
    const noRoute = fakeDriver({ errors: { [A]: moving } })
    const notIdle = fakeDriver({
      probe: { [A]: ['/a'] },
      errors: { [A]: new LoupeError('not_idle', 'The tree moved.') },
    })

    for (const { driver } of [noRoute, notIdle]) {
      const report = await sweep(driver, {
        urls: [A],
        out: path.join(out, 'moving-error'),
        routeOf,
      })

      expect(report.screens[0]?.error).toBeDefined()
      expect(report.screens[0]?.check).toBeUndefined()
    }
  })
})

describe('sweep, the orientation of a variant', () => {
  it('turns the screen also when the open of a link fails, before its screenshot', async () => {
    const { driver, calls } = fakeDriver({
      openErrors: {
        [A]: new LoupeError('timeout', "The app didn't show the route."),
      },
      turnShots: true,
    })

    const report = await sweep(driver, {
      urls: [A, B],
      orientations: ['landscape-left'],
      out: path.join(out, 'turn-failed'),
    })

    expect(calls).toEqual([
      `open ${A}`,
      'rotate landscape-left',
      `open ${B}`,
      'restore portrait light true false',
    ])
    expect(report.screens[0]).toMatchObject({ error: { code: 'timeout' } })
    expect(pngSize(readFileSync(report.screens[0]?.screenshot ?? ''))).toEqual({
      width: 960,
      height: 480,
    })
  })

  it('fits a screenshot in the other orientation into the cell of the variant', async () => {
    // The app keeps portrait on link 1, so its screenshot is in portrait.
    const { driver } = fakeDriver({ lockedLinks: [A], turnShots: true })

    const report = await sweep(driver, {
      urls: [A, B],
      orientations: ['landscape-left'],
      out: path.join(out, 'turn-locked'),
    })

    expect(report.screens[0]).toMatchObject({
      error: { code: 'orientation_locked' },
    })
    // Two cells of 240 × 120 px with a 4 px frame, and 8 px gaps.
    expect(pngSize(readFileSync(report.variants[0]?.sheet ?? ''))).toEqual({
      width: 8 + 2 * (248 + 8),
      height: 8 + 128 + 8,
    })
  })
})

describe('sweep, a link to the root', () => {
  const ROOT = 'app://'

  it('stops the app and opens the link cold while the probe shows another route', async () => {
    const { driver, calls } = fakeDriver({
      probe: { [A]: ['/a'], [ROOT]: ['/'] },
    })

    const report = await sweep(driver, {
      urls: [A, ROOT],
      out: path.join(out, 'root'),
      routeOf,
    })

    expect(calls).toEqual([
      `open ${A}`,
      'reload',
      `open ${ROOT} cold probe`,
      'restore portrait light false false',
    ])
    expect(report.screens[1]).toMatchObject({
      url: ROOT,
      route: '/',
      reloaded: true,
      passed: true,
    })
  })

  it('opens it warm when the app shows the root, or no probe route', async () => {
    // Before the first link, the app is on the root.
    const onRoot = fakeDriver({ probe: { '': ['/'], [ROOT]: ['/'] } })
    const noProbe = fakeDriver()

    for (const { driver, calls } of [onRoot, noProbe]) {
      await sweep(driver, {
        urls: [ROOT],
        out: path.join(out, 'root-warm'),
        routeOf,
      })

      expect(calls).not.toContain('reload')
    }
  })
})

describe('sweep, a link that does not move the app', () => {
  const lost = {
    routeOf,
    routeTimeout: 300,
    restartTimeout: 5000,
    restartLostLinks: true,
  }

  it('starts the app again on the link while the probe shows the route from before it', async () => {
    const { driver, calls } = fakeDriver({
      probe: { [A]: ['/a'], [B]: ['/a'] },
      coldProbe: { [B]: ['/b'] },
    })

    const report = await sweep(driver, {
      urls: [A, B],
      out: path.join(out, 'lost'),
      ...lost,
    })

    expect(calls).toEqual([
      `open ${A}`,
      `open ${B}`,
      'reload',
      `open ${B} cold probe`,
      'restore portrait light false false',
    ])
    expect(report.screens[1]).toMatchObject({
      route: '/b',
      reloaded: true,
      passed: true,
      warnings: [
        "The link didn't move the app in 300 ms: its probe still showed /a, the route from before the link. So loupe stopped the app and opened the link again, as a restart of reloadEvery does.",
      ],
    })
  })

  it('reads the route before the first link, so a lost first link gets a restart too', async () => {
    const { driver, calls } = fakeDriver({
      probe: { '': ['/home'], [A]: ['/home'] },
      coldProbe: { [A]: ['/a'] },
    })

    const report = await sweep(driver, {
      urls: [A],
      out: path.join(out, 'lost-first'),
      ...lost,
    })

    expect(calls).toEqual([
      `open ${A}`,
      'reload',
      `open ${A} cold probe`,
      'restore portrait light false false',
    ])
    expect(report.screens[0]).toMatchObject({ route: '/a', reloaded: true })
  })

  it('gives the error of the restart when the route still does not come', async () => {
    const { driver } = fakeDriver({
      probe: { [A]: ['/a'], [B]: ['/a'] },
    })

    const report = await sweep(driver, {
      urls: [A, B],
      out: path.join(out, 'lost-again'),
      ...lost,
      restartTimeout: 300,
    })

    expect(report.screens[1]).toMatchObject({
      reloaded: true,
      passed: false,
      error: {
        code: 'timeout',
        message: expect.stringMatching(
          /^The app started again, but it didn't show the route of the link, \/b, in \d+ ms: the probe showed \/a\./,
        ),
      },
      warnings: [expect.stringMatching(/^The link didn't move the app/)],
    })
  })

  it('gives timeout with no restart when the last read failed or showed no route', async () => {
    // A screen that never keeps still: one early read shows the route from
    // before the link, and each read after the app moved fails.
    const moving = fakeDriver({
      probe: {
        [A]: ['/a'],
        [B]: ['/a', new LoupeError('not_idle', 'The tree moves.')],
      },
      coldProbe: { [B]: ['/b'] },
    })
    const noRoute = fakeDriver({
      probe: { [A]: ['/a'], [B]: ['/a', undefined] },
      coldProbe: { [B]: ['/b'] },
    })

    for (const { driver, calls } of [moving, noRoute]) {
      const report = await sweep(driver, {
        urls: [A, B],
        out: path.join(out, 'lost-stale'),
        ...lost,
      })

      expect(calls).not.toContain('reload')
      expect(report.screens[1]).toMatchObject({
        reloaded: false,
        warnings: [],
        error: { code: 'timeout' },
      })
    }
  })

  it('gives timeout with no restart when the app shows another route, or loupe may not stop it', async () => {
    // The app sent the link to another route: a restart would do the same.
    const elsewhere = fakeDriver({
      probe: { [A]: ['/a'], [B]: ['/c'] },
      coldProbe: { [B]: ['/b'] },
    })
    // With no app, loupe may not stop it.
    const noApp = fakeDriver({
      probe: { [A]: ['/a'], [B]: ['/a'] },
      coldProbe: { [B]: ['/b'] },
    })

    for (const [{ driver, calls }, restartLostLinks] of [
      [elsewhere, true],
      [noApp, false],
    ] as const) {
      const report = await sweep(driver, {
        urls: [A, B],
        out: path.join(out, 'lost-not'),
        ...lost,
        restartLostLinks,
      })

      expect(calls).not.toContain('reload')
      expect(report.screens[1]).toMatchObject({
        reloaded: false,
        error: { code: 'timeout' },
      })
    }
  })
})

describe('sweep, the element that a link must show', () => {
  const waitFor = new Map([[2, { by: 'id', value: 'list' } as const]])

  it('waits for it on that link only, after the turn and the theme', async () => {
    const { driver, calls } = fakeDriver()

    const report = await sweep(driver, {
      urls: [A, B],
      orientations: ['portrait', 'landscape-left'],
      themes: ['dark'],
      out: path.join(out, 'element'),
      waitFor,
    })

    expect(calls).toEqual([
      `open ${A}`,
      'theme dark',
      `open ${B}`,
      'wait for id list',
      `open ${A}`,
      'rotate landscape-left',
      `open ${B}`,
      'wait for id list',
      'restore portrait light true true',
    ])
    expect(report.passed).toBe(true)
  })

  it('gives timeout and no check when it does not come, and goes on', async () => {
    const { driver, calls } = fakeDriver({
      scrolls: [A, B],
      elements: {
        [A]: {
          reads: 4,
          ms: 1000,
          tree: [
            {
              type: 'View',
              id: 'list-skeleton',
              frame: { x: 0, y: 0, width: 9, height: 9 },
            },
          ],
        },
      },
    })

    const report = await sweep(driver, {
      urls: [A, B],
      out: path.join(out, 'no-element'),
      scroll: true,
      waitFor: new Map([[1, { by: 'id', value: 'list' }]]),
    })

    expect(calls).not.toContain(`scroll ${A}`)
    expect(report.screens.map(({ number }) => number)).toEqual([1, 2, 2])
    const [first, second] = report.screens
    expect(first).toMatchObject({
      passed: false,
      screenshot: expect.stringContaining('1.png'),
      error: {
        code: 'timeout',
        message:
          'The link opened, but no element with the id "list" came on the screen in 1000 ms (4 reads). Close ones: id "list-skeleton" at (0, 0) 9 × 9. So loupe didn\'t check the screen. A slow screen can need a longer waitTimeout.',
      },
    })
    expect(first).not.toHaveProperty('check')
    expect(second?.passed).toBe(true)
  })

  it('keeps the warnings of the wait in the screen', async () => {
    const { driver } = fakeDriver({
      elements: {
        [B]: {
          element: { type: 'Text', frame: { x: 0, y: 0, width: 9, height: 9 } },
          reads: 1,
          ms: 0,
          warnings: ['A button of the browser.'],
        },
      },
    })

    const report = await sweep(driver, {
      urls: [A, B],
      out: path.join(out, 'element-warning'),
      waitFor,
    })

    expect(report.screens.map(({ warnings }) => warnings)).toEqual([
      [],
      ['A button of the browser.'],
    ])
  })

  it('stops the sweep when the call is cancelled in the wait', async () => {
    const { driver, calls } = fakeDriver({
      elements: { [B]: new LoupeError('cancelled', 'Cancelled.') },
    })

    await expect(
      sweep(driver, {
        urls: [A, B],
        out: path.join(out, 'element-cancel'),
        waitFor,
      }),
    ).rejects.toMatchObject({ code: 'cancelled' })
    expect(calls.at(-1)).toBe('restore portrait light false false')
  })
})

describe('sweep of web links', () => {
  const PAGE = 'http://localhost:8081/a'
  const HOME = 'http://localhost:8081/'
  const pageRoute = (link: string) =>
    link.startsWith('http') ? new URL(link).pathname : undefined

  // A browser opens each link, the root too: stopping it would close the
  // page for nothing.
  it("doesn't stop the browser for a link to the root", async () => {
    const { driver, calls } = fakeDriver({
      probe: { [PAGE]: ['/a'], [HOME]: ['/'] },
    })

    const report = await sweep(driver, {
      urls: [PAGE, HOME],
      out: path.join(out, 'web-root'),
      routeOf: pageRoute,
    })

    expect(calls).not.toContain('reload')
    expect(report.screens.map((screen) => screen.route)).toEqual(['/a', '/'])
  })

  it("doesn't stop the browser for a page whose path doesn't come", async () => {
    const OTHER = 'http://localhost:8081/b'
    const { driver, calls } = fakeDriver({
      probe: { [PAGE]: ['/a'], [OTHER]: ['/a'] },
    })

    const report = await sweep(driver, {
      urls: [PAGE, OTHER],
      out: path.join(out, 'web-lost'),
      routeOf: pageRoute,
      routeTimeout: 300,
      restartLostLinks: true,
    })

    expect(calls).not.toContain('reload')
    expect(report.screens[1]).toMatchObject({ error: { code: 'timeout' } })
  })
})
