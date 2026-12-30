import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import { run } from '../cli/run'
import { pngSize } from '../core/png'
import { runCommand } from '../core/run-command'
import { sweepReportSchema } from '../core/sweep'
import { RECORD_PATH } from '../expo/app-config'
import { withCutText } from '../testing/cut-text'
import { byCommand, fakeContext } from '../testing/fake-exec'
import { fakeFetch } from '../testing/fake-fetch'
import {
  liveManifest,
  PROBE_APP_JSON,
  removeExpoProjects,
  tempExpoProject,
} from '../testing/expo-project'
import { recorded } from '../testing/fixtures'
import { metroRoutes } from '../testing/metro'
import {
  CLI_APP,
  cliDump,
  cliEmulator,
  prefsOnDevice,
} from '../testing/cli-app'
import { registry } from './index'
import { failureOf, sweepCommand } from './sweep'

const ADB = 'adb -s emulator-5554'
const STEP = 'api-36/check/ltr/rotation-0'
const out = mkdtempSync(path.join(tmpdir(), 'loupe-sweep-command-'))
afterAll(() => rmSync(out, { recursive: true, force: true }))
afterAll(removeExpoProjects)

const link = (name: string) => `exp://127.0.0.1:8081/--/${name}`

interface Slow {
  /**
   * The tree reads and screenshots after each link that still show the
   * screen before it, as a slow app gives.
   */
  lag?: number
  /** The probe gives no route. */
  noRoute?: boolean
  /** The screenshots show the text "overflow · fixed" with a "…". */
  cutText?: boolean
}

/**
 * The probe app's patterns of recorder round 6 on API 36, in portrait: a
 * link shows the screen of its pattern, and the screenshot never changes,
 * so the screen keeps still. Before the first link, the app is open on
 * `/centred/fixed`.
 */
function emulator({ lag = 0, noRoute = false, cutText = false }: Slow = {}) {
  let shown = 'centred-fixed'
  let before = shown
  let lagging = 0
  const screen = () => {
    if (lagging === 0) return shown
    lagging -= 1
    return before
  }
  const fixed = byCommand({
    'adb devices -l': recorded('api-36/host/adb-devices-l.txt'),
    [`${ADB} shell getprop`]: recorded('api-36/device/getprop.txt'),
    [`${ADB} shell dumpsys window displays`]: recorded(
      `${STEP}/dumpsys-window-displays.txt`,
    ),
    [`${ADB} shell cmd uimode night`]: recorded(
      'api-36/probe/device/uimode-night-at-start.txt',
    ),
  })
  return fakeContext((call) => {
    const args = call.args.slice(2).join(' ')
    const opened = /^shell am start .* -d '.*\/--\/(\S+)'( -p \S+)?$/.exec(args)
    if (opened) {
      before = shown
      shown = opened[1]?.replace('/', '-') ?? ''
      lagging = lag
      return recorded('api-36/extra/am-start-https.txt')
    }
    if (args === 'shell am force-stop host.exp.exponent') return {}
    if (args === 'shell pidof host.exp.exponent') return { code: 1 }
    if (args === 'exec-out uiautomator dump /dev/tty') {
      const dump = recorded(`${STEP}/${screen()}.ui-tty.txt`)
      if (!noRoute) return dump
      const text = dump.stdout?.toString('utf8') ?? ''
      return { ...dump, stdout: text.replace(/,"route":"[^"]*"/, '') }
    }
    if (args === 'exec-out screencap -p') {
      const shot = recorded(`${STEP}/${screen()}.png`)
      return cutText
        ? {
            stdout: withCutText(
              Buffer.from(shot.stdout ?? ''),
              [415, 1174, 665, 1225],
            ),
          }
        : shot
    }
    return fixed(call)
  })
}

/**
 * The probe app in Expo Go in landscape-left (round 6, API 36), with the
 * Metro of the project in `root`: each read shows the RTL screen while the
 * app.json of the project forces RTL, else the LTR one. Before the first
 * link, the app is open on `/centred/fixed`.
 */
function expoGoEmulator(root: string) {
  let shown = 'centred-fixed'
  const folder = () => {
    const config = JSON.parse(readFileSync(path.join(root, 'app.json'), 'utf8'))
    const rtl = config.expo.extra?.forcesRTL === true
    return `api-36/check/${rtl ? 'rtl' : 'ltr'}/rotation-1`
  }
  const fixed = byCommand({
    'adb devices -l': recorded('api-36/host/adb-devices-l.txt'),
    [`${ADB} shell getprop`]: recorded('api-36/device/getprop.txt'),
    [`${ADB} shell cmd uimode night`]: recorded(
      'api-36/probe/device/uimode-night-at-start.txt',
    ),
    [`${ADB} shell am force-stop host.exp.exponent`]: {},
    [`${ADB} shell pidof host.exp.exponent`]: { code: 1 },
  })
  const { context, calls } = fakeContext((call) => {
    const args = call.args.slice(2).join(' ')
    const opened = /^shell am start .* -d '.*\/--\/(\S+)'( -p \S+)?$/.exec(args)
    if (opened) {
      shown = opened[1]?.replace('/', '-') ?? ''
      return recorded('api-36/extra/am-start-https.txt')
    }
    if (args === 'shell dumpsys window displays') {
      return recorded(`${folder()}/dumpsys-window-displays.txt`)
    }
    if (args === 'exec-out uiautomator dump /dev/tty') {
      return recorded(`${folder()}/${shown}.ui-tty.txt`)
    }
    if (args === 'exec-out screencap -p') {
      return recorded(`${folder()}/${shown}.png`)
    }
    return fixed(call)
  })
  const { fetch } = fakeFetch({ ...metroRoutes(), '/': liveManifest(root) })
  return { context: { ...context, fetch }, calls }
}

async function swept(input: object, slow: Slow = {}) {
  const { context, calls } = emulator(slow)
  const result = await runCommand(registry, 'sweep', input, context)
  if (!result.ok) throw new Error(result.error.message)
  return { data: sweepCommand.output.parse(result.data), calls }
}

// Each sweep decodes and checks recorded screenshots of 1080 × 2400 px. That
// takes more than the default 5 s while other test files run at the same time.
describe('sweep', { timeout: 30_000 }, () => {
  it('finds the defects of the patterns, and passes their fixed twins', async () => {
    const folder = path.join(out, 'patterns')
    const { data, calls } = await swept({
      url: [
        link('centred/defect'),
        link('centred/fixed'),
        link('overflow/defect'),
        link('overflow/fixed'),
      ],
      out: folder,
    })

    expect(data).toMatchObject({
      out: folder,
      report: path.join(folder, 'report.json'),
      passed: false,
      screens: 4,
      failed: 2,
      variants: [
        {
          name: 'portrait-light',
          sheet: path.join(folder, 'portrait-light.png'),
          screens: 4,
          failed: 2,
        },
      ],
      failures: [
        {
          number: 1,
          url: link('centred/defect'),
          route: '/centred/defect',
          variant: 'portrait-light',
          screenshot: path.join(folder, 'portrait-light', '01.png'),
          rules: ['centred'],
          findings: [
            {
              rule: 'centred',
              element: { text: expect.any(String) },
              message: expect.stringMatching(/ dp /),
            },
          ],
        },
        {
          number: 3,
          rules: ['overflow'],
          findings: [{ rule: 'overflow', message: expect.any(String) }],
        },
      ],
      warnings: [],
    })
    expect(data.failures.map(({ findings }) => findings.length)).toEqual([1, 1])
    // Over MCP, the contact sheet goes with the result as an image.
    expect(sweepCommand.images?.(data, { url: [] })).toEqual([
      path.join(folder, 'portrait-light.png'),
    ])
    // Nothing written to the device: no rotation, no theme.
    expect(
      calls
        .map((call) => call.args.slice(2).join(' '))
        .filter((args) =>
          /settings put|uimode night \w|user-rotation/.test(args),
        ),
    ).toEqual([])

    const report = sweepReportSchema.parse(
      JSON.parse(readFileSync(data.report, 'utf8')),
    )
    expect(report.screens.map((screen) => screen.passed)).toEqual([
      false,
      true,
      false,
      true,
    ])
    // Each screen showed the route of its link, as the probe gives it.
    expect(report.screens.map((screen) => screen.route)).toEqual([
      '/centred/defect',
      '/centred/fixed',
      '/overflow/defect',
      '/overflow/fixed',
    ])
    expect(report.screens[2]?.check?.results).toContainEqual(
      expect.objectContaining({ rule: 'overflow', passed: false }),
    )
    // 4 thumbnails of 240 × 533 px in one row.
    expect(pngSize(readFileSync(data.variants[0]?.sheet ?? ''))).toEqual({
      width: 8 + 4 * 256,
      height: 8 + 541 + 8,
    })
    expect(pngSize(readFileSync(report.screens[3]?.screenshot ?? ''))).toEqual({
      width: 1080,
      height: 2400,
    })
  })

  it('waits until the probe shows the route of each link, so it checks no screen under the next link', async () => {
    const folder = path.join(out, 'slow')
    const { data } = await swept(
      { url: [link('centred/defect'), link('overflow/defect')], out: folder },
      { lag: 2 },
    )

    expect(data.failures).toMatchObject([
      { number: 1, route: '/centred/defect', rules: ['centred'] },
      { number: 2, route: '/overflow/defect', rules: ['overflow'] },
    ])
    expect(data.warnings).toEqual([])
  })

  it('with no probe route, waits until the screen changes after each link', async () => {
    const folder = path.join(out, 'slow-no-route')
    // Four reads: a still wait alone would end on the screen before.
    const { data } = await swept(
      { url: [link('centred/defect'), link('overflow/defect')], out: folder },
      { lag: 4, noRoute: true },
    )

    expect(data.failures).toMatchObject([
      { number: 1, rules: ['centred'] },
      { number: 2, rules: ['overflow'] },
    ])
    expect(data.failures[0]?.route).toBeUndefined()
    expect(data.warnings).toEqual([
      expect.stringMatching(
        /^The screens of links 1 and 2 showed no probe with a route\. loupe waited only until the screen changed/,
      ),
    ])
  })

  it('lists a screen that passed with a warning about the screen', async () => {
    const folder = path.join(out, 'warned')
    // The app never moves, and it has no probe route: the check passes on
    // the screen before, with the warning that the screen didn't change.
    const { data } = await swept(
      { url: [link('overflow/fixed')], out: folder, waitTimeout: 500 },
      { lag: 1000, noRoute: true },
    )

    expect(data).toMatchObject({ passed: true, failures: [] })
    expect(data.warned).toEqual([
      expect.objectContaining({
        number: 1,
        url: link('overflow/fixed'),
        warnings: [
          expect.stringMatching(
            /^The screen didn't change in \d+ ms after loupe opened the link/,
          ),
        ],
      }),
    ])
  })

  it('fails a cut text only when the rules name it', async () => {
    const sweepOf = (folder: string, rules?: string) =>
      swept(
        { url: [link('overflow/fixed')], rules, out: path.join(out, folder) },
        { cutText: true },
      )

    const usual = await sweepOf('cut-usual')
    const named = await sweepOf('cut-named', 'overflow,truncated')

    expect(usual.data).toMatchObject({ passed: true, warned: [] })
    expect(named.data.failures).toMatchObject([{ rules: ['truncated'] }])
  })

  it('runs only the rules of the list', async () => {
    const { data } = await swept({
      url: [link('centred/defect')],
      rules: 'inset,overflow',
      out: path.join(out, 'rules'),
    })

    expect(data).toMatchObject({ passed: true, screens: 1, failed: 0 })
  })

  it.each([
    [{ rules: 'mirrored' }, 'A sweep checks each screen on its own'],
    [{ orientation: 'portrait,sideways' }, '"sideways" isn\'t an orientation'],
    [{ theme: 'auto' }, '"auto" isn\'t a theme. Use: light, dark.'],
    [{ waitText: ['Stations'] }, 'Give the number of the link'],
    [{ waitId: ['0=list'] }, 'Give the number of the link'],
    [
      { waitId: ['2=list'] },
      '"2=list" names link 2, but the sweep has 1 link.',
    ],
    [
      { waitText: ['1=Stations'], waitLabel: ['1=Map'] },
      'Name one element for link 1',
    ],
  ])('refuses %o before it opens a link', async (input, message) => {
    const { context, calls } = emulator()

    const result = await runCommand(
      registry,
      'sweep',
      {
        url: [link('centred/fixed')],
        out: path.join(out, 'refused'),
        ...input,
      },
      context,
    )

    expect(result).toMatchObject({
      ok: false,
      error: {
        code: 'invalid_input',
        message: expect.stringContaining(message),
      },
    })
    expect(calls).toEqual([])
  })

  it('checks a screen only when it shows the element of its link', async () => {
    const { data } = await swept({
      url: [link('centred/fixed'), link('centred/defect')],
      waitText: ['1=a=b', '2=centred · defect'],
      waitTimeout: 600,
      out: path.join(out, 'wait-text'),
    })

    expect(data?.failures).toMatchObject([
      {
        number: 1,
        rules: [],
        error: {
          code: 'timeout',
          message: expect.stringContaining('no element with the text "a=b"'),
        },
      },
      { number: 2, rules: ['centred'] },
    ])
  })

  it('exits with 1 when a screen fails, and with 0 when each one passes', async () => {
    const lines: string[] = []
    const io = {
      out: (text: string) => lines.push(text),
      err: (text: string) => lines.push(text),
      isTTY: true,
    }
    const args = (name: string) => [
      'sweep',
      '--url',
      link(name),
      '--out',
      path.join(out, 'cli'),
    ]

    expect(
      await run(args('overflow/defect'), io, registry, emulator().context),
    ).toBe(1)
    expect(lines.join('\n')).toContain('1 of 1 screens failed.')
    expect(lines.join('\n')).toContain(
      `  1 portrait-light ${link('overflow/defect')}: overflow\n    overflow: `,
    )
    expect(
      await run(args('overflow/fixed'), io, registry, emulator().context),
    ).toBe(0)
    expect(lines.join('\n')).toContain('1 screens, each one passed.')
  })

  it('checks no screen twice with scroll when no vertical scroll view shows', async () => {
    const { data, calls } = await swept({
      url: [link('overflow/defect'), link('centred/fixed')],
      scroll: true,
      out: path.join(out, 'scroll'),
    })

    // The overflow pattern has a horizontal scroll view only.
    expect(data).toMatchObject({ screens: 2, failed: 1 })
    expect(data.variants[0]).not.toHaveProperty('scrolledSheet')
    expect(
      calls.filter(
        (call) => call.args[2] === 'emu' || call.args[3] === 'input',
      ),
    ).toEqual([])
  })

  it('stops Expo Go before each N-th link, and opens the link cold', async () => {
    const folder = path.join(out, 'reload')
    const { data, calls } = await swept({
      url: [link('centred/defect'), link('centred/fixed')],
      app: 'host.exp.exponent',
      reloadEvery: 1,
      out: folder,
    })

    const args = calls.map((call) => call.args.slice(2).join(' '))
    const stop = args.indexOf('shell am force-stop host.exp.exponent')
    const opens = args
      .map((arg, at) => (arg.startsWith('shell am start') ? at : -1))
      .filter((at) => at >= 0)
    expect(opens).toHaveLength(2)
    expect(stop).toBeGreaterThan(opens[0] ?? Infinity)
    expect(stop).toBeLessThan(opens[1] ?? -1)
    expect(data).toMatchObject({
      failed: 1,
      failures: [{ number: 1, reloaded: false, rules: ['centred'] }],
    })
    const report = sweepReportSchema.parse(
      JSON.parse(readFileSync(path.join(folder, 'report.json'), 'utf8')),
    )
    expect(report.screens.map((screen) => screen.reloaded)).toEqual([
      false,
      true,
    ])
  })

  it('checks each link in LTR, then in RTL, and puts app.json back', async () => {
    const root = tempExpoProject()
    const folder = path.join(out, 'directions')
    const { context, calls } = expoGoEmulator(root)

    const result = await runCommand(
      registry,
      'sweep',
      {
        url: [link('centred/defect'), link('centred/fixed')],
        app: 'host.exp.exponent',
        direction: 'ltr,rtl',
        out: folder,
      },
      context,
    )

    expect(result.ok).toBe(true)
    const report = sweepReportSchema.parse(
      JSON.parse(readFileSync(path.join(folder, 'report.json'), 'utf8')),
    )
    expect(
      report.variants.map(({ name, direction }) => [name, direction]),
    ).toEqual([
      ['landscape-left-light-ltr', 'ltr'],
      ['landscape-left-light-rtl', 'rtl'],
    ])
    expect(report.screens).toHaveLength(4)
    expect(report.screens.filter((screen) => screen.error)).toEqual([])
    expect(report.warnings).toEqual([])
    expect(readFileSync(path.join(root, 'app.json'), 'utf8')).toBe(
      PROBE_APP_JSON,
    )
    expect(existsSync(path.join(root, RECORD_PATH))).toBe(false)
    // One stop for RTL, one for the way back.
    expect(
      calls.filter((call) => call.args.includes('force-stop')),
    ).toHaveLength(2)
  })

  it('needs app for direction', async () => {
    const { context } = emulator()

    const result = await runCommand(
      registry,
      'sweep',
      { url: [link('centred/defect')], direction: 'rtl' },
      context,
    )

    expect(result).toMatchObject({
      ok: false,
      error: {
        code: 'invalid_input',
        message: expect.stringContaining('direction needs app'),
      },
    })
  })

  it('gives unsupported for a direction of a release build, before the first screen', async () => {
    const { context, calls } = cliEmulator(
      36,
      [cliDump(36)],
      {},
      prefsOnDevice(undefined, { notDebuggable: true }).handle,
    )

    const result = await runCommand(
      registry,
      'sweep',
      {
        url: ['loupeprobe://inset/defect'],
        app: CLI_APP,
        direction: 'ltr,rtl',
      },
      context,
    )

    expect(result).toMatchObject({ ok: false, error: { code: 'unsupported' } })
    expect(
      calls.some(
        (call) => call.args.includes('am') || call.args.includes('force-stop'),
      ),
    ).toBe(false)
  })

  it('needs app for reloadEvery', async () => {
    const { context } = emulator()

    const result = await runCommand(
      registry,
      'sweep',
      { url: [link('centred/defect')], reloadEvery: 5 },
      context,
    )

    expect(result).toMatchObject({
      ok: false,
      error: {
        code: 'invalid_input',
        message: expect.stringContaining('reloadEvery needs app'),
      },
    })
  })

  it('names a scrolled screen and its contact sheet in the summary', () => {
    const result = sweepCommand.output.parse({
      out: '/tmp/s',
      report: '/tmp/s/report.json',
      passed: false,
      screens: 3,
      failed: 2,
      variants: [
        {
          name: 'portrait-light',
          orientation: 'portrait',
          theme: 'light',
          sheet: '/tmp/s/portrait-light.png',
          scrolledSheet: '/tmp/s/portrait-light-scrolled.png',
          screens: 3,
          failed: 2,
        },
      ],
      failures: [
        {
          number: 1,
          url: 'app://a',
          variant: 'portrait-light',
          scrolled: true,
          reloaded: false,
          rules: ['touch-target'],
          findings: [
            {
              rule: 'touch-target',
              element: {
                type: 'Button',
                label: 'Close',
                frame: { x: 0, y: 0, width: 24, height: 24 },
              },
              message: 'label "Close" is 24 × 24 dp.',
            },
          ],
          warnings: [],
        },
        {
          number: 2,
          url: 'app://b',
          variant: 'portrait-light',
          scrolled: false,
          reloaded: true,
          rules: [],
          findings: [],
          error: { code: 'timeout', message: 'The screen kept moving.' },
          warnings: ['loupe could not scroll back to the top.'],
        },
      ],
      warned: [
        {
          number: 3,
          url: 'app://c',
          variant: 'portrait-light',
          scrolled: false,
          reloaded: false,
          warnings: ["The screen didn't change after the link."],
        },
      ],
      warnings: [],
    })
    const text = sweepCommand.format?.(result)

    expect(text?.split('\n')[0]).toBe(
      '2 of 3 screens failed. 1 passed with a warning.',
    )
    expect(text).toContain(
      'portrait-light: 2 failed, contact sheet /tmp/s/portrait-light.png, scrolled /tmp/s/portrait-light-scrolled.png',
    )
    expect(text).toContain(
      [
        '  1 portrait-light scrolled app://a: touch-target',
        '    touch-target: label "Close" is 24 × 24 dp.',
        '  2 portrait-light after a restart app://b: timeout: The screen kept moving.',
        '    warning: loupe could not scroll back to the top.',
        '  3 portrait-light app://c: passed, with a warning',
        "    warning: The screen didn't change after the link.",
      ].join('\n'),
    )
    expect(sweepCommand.images?.(result, { url: [] })).toEqual([
      '/tmp/s/portrait-light.png',
      '/tmp/s/portrait-light-scrolled.png',
    ])
  })
})

describe('failureOf', () => {
  it('says why when no finding does: an empty screen, and a rule that did not run', () => {
    const failure = failureOf({
      number: 1,
      url: 'app://a',
      variant: 'portrait-light',
      scrolled: false,
      reloaded: false,
      passed: false,
      ms: 0,
      warnings: [],
      check: {
        orientation: 'portrait',
        size: { width: 402, height: 874 },
        pixels: { width: 1206, height: 2622 },
        scale: 3,
        safeAreaSource: 'none',
        passed: false,
        empty: true,
        results: [
          {
            rule: 'inset',
            passed: false,
            ran: false,
            checked: 0,
            findings: [],
            warnings: ["The inset rule didn't run."],
          },
          { rule: 'overflow', passed: true, checked: 0, findings: [] },
        ],
        warnings: ['No element on the screen has text.'],
      },
    })

    expect(failure).toMatchObject({
      rules: ['inset'],
      findings: [],
      warnings: [
        'No element on the screen has text.',
        "The inset rule didn't run.",
      ],
    })
  })
})
