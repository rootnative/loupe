// Recorder round 13: what loupe must handle for the web build of a React
// Native app in a mobile browser: Chrome (or the browser that opens the
// link) on a clean emulator, Safari on a clean simulator. The page is the
// web dev server of apps/probe-app (`expo start`) on localhost, once for
// each web runtime: react-native-web, then @rootnative/web
// (PROBE_APP_WEB=rootnative). The "Web fixtures" workflow runs it after
// `pnpm install` and the build.
//
// For each runtime, in <out>/<runtime>/:
// - metro/: the dev server: `/status`, the page's HTML, and its bundle:
//   time, size, type and SHA-256. metro.log holds the server's log.
// - open/: the first link, /inset/defect: loupe's `open-url`, which app
//   shows it, and each screen before the page (a first-run screen of the
//   browser), with what the recorder tapped to pass it.
// - tree/: /inset/defect: whether the tree has web nodes (the caption
//   "inset · defect") and the probe's label (`loupe:`), and what loupe's
//   `insets` and `check` give on the page.
// - bars/: /scroll/defect before and after a swipe up: the frames of the
//   browser's bars.
// - landscape/: /inset/defect in landscape-left.
// - cover/: /inset/defect?cover=1, a page with viewport-fit=cover, and
//   loupe's `insets` there.
// - keyboard/: /sheets with the keyboard over its field.
// - second/: /centred/defect, a second link while the page shows.
//
// Each screen keeps the tree (Android: the raw uiautomator dump too), a
// screenshot of the full screen, and a line in summary.txt. Each wait
// writes a line per read to its log.txt. A part that doesn't work is data.
// The script fails when a part can't run, or when the gate fails: on each
// runtime, the first page shows its caption in the tree.
//
// Android: one booted emulator with a clean system image (set
// ANDROID_SERIAL when more devices run). iOS: macOS with Xcode
// (DEVELOPER_DIR), and the runner in packages/loupe/dist/ios-runner; the
// script makes its own simulator, and deletes it at the end.
//
// Usage: node scripts/record-web.mjs android <out> --api <level>
//        node scripts/record-web.mjs ios <out> --ios <version> --device <name>

import { spawn, spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { once } from 'node:events'
import { mkdirSync, openSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import path from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import { parseArgs } from 'node:util'
import { iosRuntime, simctl, toolText } from './lib/ios.mjs'
import {
  ADB,
  adbText,
  capture,
  dumpUi,
  focus,
  probeOf,
} from './lib/recorder.mjs'

const { positionals, values } = parseArgs({
  allowPositionals: true,
  options: {
    api: { type: 'string' },
    ios: { type: 'string' },
    device: { type: 'string' },
  },
})
const [platformName, outArg] = positionals
const usable =
  outArg &&
  ((platformName === 'android' && values.api) ||
    (platformName === 'ios' && values.ios && values.device))
if (!usable) {
  console.error(
    'Usage: node scripts/record-web.mjs android <out> --api <level>\n' +
      '       node scripts/record-web.mjs ios <out> --ios <version> --device <name>',
  )
  process.exit(2)
}
const out = path.resolve(outArg)
mkdirSync(out, { recursive: true })

const BIN = path.resolve('packages/loupe/dist/bin.js')
const APP_DIR = path.resolve('apps/probe-app')
const PORT = 8081
const BASE = `http://127.0.0.1:${PORT}`
// The page's address in the browser: localhost is a secure context, on the
// emulator through `adb reverse`, and on the simulator, which shares the
// Mac's network.
const PAGE = `http://localhost:${PORT}`
const SAFARI = 'com.apple.mobilesafari'
const MAX_BUFFER = 64 * 1024 * 1024
// The first page of a runtime: a cold bundle, and on the first runtime the
// browser's first-run screens.
const FIRST_LIMIT_MS = 180_000
const LIMIT_MS = 60_000

const RUNTIMES = [
  { name: 'rnw', env: {} },
  { name: 'rootnative', env: { PROBE_APP_WEB: 'rootnative' } },
]

// The buttons of a browser's first-run screens and prompts that the
// recorder taps to reach the page, in this order. Each tap is logged.
const FIRST_RUN_TEXTS = [
  'Accept & continue',
  'Use without an account',
  'No thanks',
  'No, thanks',
  'No Thanks',
  'Not now',
  'Not Now',
  'Skip',
  'Got it',
  'Continue',
  "Don't allow",
  'Don’t allow',
  "Don't Allow",
  'Don’t Allow',
]

// The nodes that are likely the browser's own bars, by id, label or type.
const BAR =
  /toolbar|url_bar|location_bar|control_container|bottom|address|tab|web ?view/i

const summary = []
const gate = []

/** Writes the lines to `file`, adds them to the summary, and prints them. */
function report(file, title, lines) {
  mkdirSync(path.dirname(file), { recursive: true })
  writeFileSync(file, `${lines.join('\n')}\n`)
  summary.push(`== ${title}`, ...lines)
  for (const line of lines) console.log(line)
}

function writeLog(dir, log) {
  mkdirSync(dir, { recursive: true })
  writeFileSync(path.join(dir, 'log.txt'), `${log.join('\n')}\n`)
}

/** One loupe call, as an agent makes it. Its JSON goes to `file`. */
function loupe(file, ...args) {
  const start = Date.now()
  const result = spawnSync(
    process.execPath,
    [BIN, ...args, ...platform.loupeArgs, '--json'],
    {
      encoding: 'utf8',
      timeout: 300_000,
      maxBuffer: MAX_BUFFER,
      env: { ...process.env, LOUPE_STATE_DIR: path.join(out, 'state') },
    },
  )
  let envelope
  try {
    envelope = JSON.parse(result.stdout)
  } catch {
    envelope = {
      ok: false,
      error: { code: 'no_json', message: `exit ${result.status}` },
    }
  }
  envelope.ms = Date.now() - start
  if (file) {
    mkdirSync(path.dirname(file), { recursive: true })
    writeFileSync(file, `${JSON.stringify(envelope, null, 2)}\n`)
    if (result.stderr) writeFileSync(`${file}.stderr`, result.stderr)
  }
  return envelope
}

const outcome = (envelope) =>
  envelope.ok
    ? `ok in ${envelope.ms} ms`
    : `${envelope.error.code} (${envelope.error.message})`

function everyNode(nodes) {
  return (nodes ?? []).flatMap((node) => [node, ...everyNode(node.children)])
}

const frameText = (frame) =>
  frame ? `${frame.x},${frame.y} ${frame.width}×${frame.height}` : 'no frame'

/** The nodes of loupe's `ui` that look like the browser's bars. */
/**
 * The browser's tab count, from the label of its tab button (Chrome: "See
 * 3 tabs"): since MW.3g, Chrome should keep one tab for loupe's links.
 */
function tabsOf(ui) {
  if (!ui?.ok) return []
  const labels = everyNode(ui.data.nodes)
    .map((node) => node.label ?? '')
    .filter((label) => /\btabs?\b/i.test(label))
  return [`tabs: ${labels.length ? labels.join(' | ') : 'no tab button found'}`]
}

function barsOf(ui) {
  if (!ui?.ok) return [`bars: no ui (${ui?.error?.code ?? 'none'})`]
  const bars = everyNode(ui.data.nodes).filter((node) =>
    BAR.test(`${node.id ?? ''} ${node.label ?? ''} ${node.type ?? ''}`),
  )
  return bars.length
    ? bars
        .slice(0, 12)
        .map(
          (node) =>
            `bar: ${node.type ?? '?'} ${node.id ?? node.label ?? ''} ${frameText(node.frame)}`,
        )
    : ['bars: none found by name']
}

const sides = (insets) =>
  insets
    ? ['top', 'right', 'bottom', 'left']
        .map((side) => insets[side] ?? '?')
        .join('/')
    : 'none'

/** loupe's `insets`: where they come from, and each kind. */
const insetsText = ({ source, safeArea, systemBars, cutout, warnings }) =>
  `source ${source}, safe area ${sides(safeArea)}, system bars ${sides(systemBars)}, cutout ${sides(cutout)}${warnings?.length ? `; warnings: ${warnings.join(' | ')}` : ''}`

/** loupe's `check`: each rule with its result and the elements it checked. */
const checkText = ({ passed, results, warnings }) =>
  `passed ${passed}; ${results.map(({ rule, passed: ok, checked }) => `${rule} ${ok ? 'pass' : 'fail'} (${checked})`).join(', ')}${warnings?.length ? `; warnings: ${warnings.join(' | ')}` : ''}`

const describeProbe = (probe) =>
  probe
    ? `${probe.route} ${probe.direction}, insets ${sides(probe.insets)}, window ${probe.window?.width ?? '?'}×${probe.window?.height ?? '?'}`
    : 'none'

/** The frame of the probe's node in loupe's `ui` (MW.3a), or why there's none. */
const describeProbeFrame = (frame) =>
  frame ? `${frame.x},${frame.y} ${frame.width}×${frame.height}` : 'none'

/** The web page in loupe's `ui` (MW.3c): the browser and the page frame. */
const describeWeb = (web) =>
  web
    ? `${web.browser}, page ${describeProbeFrame(web.page)} from ${web.pageSource ?? 'none'}`
    : 'none'

// Android: the emulator's browser through adb and the built CLI.

function androidPlatform() {
  let browser = ''
  const platform = {
    name: 'android',
    loupeArgs: [],
    prepare() {
      const dir = path.join(out, 'device')
      capture(path.join(dir, 'reverse.txt'), [
        'reverse',
        `tcp:${PORT}`,
        `tcp:${PORT}`,
      ])
      const resolved = capture(path.join(dir, 'resolve.txt'), [
        'shell',
        'cmd',
        'package',
        'resolve-activity',
        '--brief',
        '-a',
        'android.intent.action.VIEW',
        '-d',
        `${PAGE}/`,
      ])
        .stdout.toString('utf8')
        .trim()
        .split('\n')
        .at(-1)
      const browsers = capture(path.join(dir, 'packages.txt'), [
        'shell',
        'pm',
        'list',
        'packages',
      ])
        .stdout.toString('utf8')
        .split('\n')
        .map((line) => line.replace('package:', '').trim())
        .filter((name) => /chrome|browser|webview/i.test(name))
      const versions = browsers.map((name) => {
        const dump = adbText(['shell', 'dumpsys', 'package', name])
        return `${name} ${/versionName=(\S+)/.exec(dump)?.[1] ?? '?'}`
      })
      return [
        `API ${values.api}, ${adbText(['shell', 'getprop', 'ro.product.model']).trim()}`,
        `A web link resolves to: ${resolved ?? 'none'}`,
        `Browsers and web views: ${versions.join(', ') || 'none'}`,
      ]
    },
    open(file, url) {
      return loupe(file, 'open-url', url)
    },
    read() {
      const dump = dumpUi()
      return {
        raw: dump,
        probe: probeOf(dump),
        hasLabel: dump.includes('loupe:'),
        front: focus(),
      }
    },
    keep(file, read) {
      writeFileSync(`${file}.ui.xml`, read.raw)
      capture(`${file}.png`, ['exec-out', 'screencap', '-p'])
      return loupe(`${file}.ui.json`, 'ui')
    },
    tapText(file, text) {
      return loupe(file, 'tap', '--text', text)
    },
    tapField(file) {
      const byHint = loupe(`${file}.hint.json`, 'tap', '--text', 'Field')
      return byHint.ok
        ? byHint
        : loupe(`${file}.label.json`, 'tap', '--label', 'Field')
    },
    hideKeyboard(file) {
      return loupe(file, 'key', 'back')
    },
    unblock(read, log) {
      if (read.raw.includes('resource-id="android:id/aerr_wait"')) {
        log.push('tap: "Wait" of an isn\'t-responding dialog')
        loupe(undefined, 'tap', '--id', 'android:id/aerr_wait')
        return true
      }
      return false
    },
    browserApp(read) {
      browser = read.front.split('/')[0] ?? ''
      return browser
    },
    cleanUp() {
      spawnSync(ADB, ['reverse', '--remove', `tcp:${PORT}`])
    },
  }
  return platform
}

// iOS: Safari on a new simulator, through the built CLI and its runner.

function iosPlatform() {
  let udid = ''
  const platform = {
    name: 'ios',
    loupeArgs: [],
    prepare() {
      const dir = path.join(out, 'device')
      mkdirSync(dir, { recursive: true })
      const host = [
        toolText('sw_vers', ['-productVersion']).trim(),
        toolText('uname', ['-m']).trim(),
        toolText('xcodebuild', ['-version']).split('\n')[0],
      ]
      const list = JSON.parse(toolText('xcrun', ['simctl', 'list', '--json']))
      const runtime = iosRuntime(list, values.ios)
      if (!runtime) throw new Error(`No available iOS ${values.ios} runtime.`)
      udid = toolText('xcrun', [
        'simctl',
        'create',
        'loupe-web-fixtures',
        values.device,
        runtime.identifier,
      ]).trim()
      if (!udid) throw new Error('simctl create failed.')
      platform.loupeArgs = ['--device', udid]
      const bootStart = Date.now()
      simctl(path.join(dir, 'boot.txt'), ['boot', udid])
      const booted = simctl(
        path.join(dir, 'bootstatus.txt'),
        ['bootstatus', udid, '-b'],
        900_000,
      )
      if (booted.status !== 0) throw new Error("The simulator didn't boot.")
      const safari = toolText('xcrun', ['simctl', 'appinfo', udid, SAFARI])
      return [
        `macOS ${host[0]} on ${host[1]}, ${host[2]}`,
        `Simulator: ${values.device}, ${runtime.name}, booted in ${Date.now() - bootStart} ms`,
        `Safari: ${/CFBundleShortVersionString = "?([^";]+)/.exec(safari)?.[1] ?? '?'}`,
      ]
    },
    open(file, url) {
      return loupe(file, 'open-url', url, '--app', SAFARI)
    },
    read() {
      const ui = loupe(undefined, 'ui', '--app', SAFARI)
      const raw = ui.ok ? JSON.stringify(ui.data.nodes) : ''
      return {
        raw,
        ui,
        probe: ui.ok ? ui.data.probe : undefined,
        hasLabel: raw.includes('loupe:') || Boolean(ui.data?.probe),
        front: ui.ok ? (ui.data.app ?? SAFARI) : `no ui: ${ui.error.code}`,
      }
    },
    keep(file) {
      simctl(`${file}.screenshot.txt`, [
        'io',
        udid,
        'screenshot',
        `${file}.png`,
      ])
      return loupe(`${file}.ui.json`, 'ui', '--app', SAFARI)
    },
    tapText(file, text) {
      return loupe(file, 'tap', '--label', text, '--app', SAFARI)
    },
    tapField(file) {
      const byLabel = loupe(
        `${file}.label.json`,
        'tap',
        '--label',
        'Field',
        '--app',
        SAFARI,
      )
      return byLabel.ok
        ? byLabel
        : loupe(`${file}.text.json`, 'tap', '--text', 'Field', '--app', SAFARI)
    },
    hideKeyboard(file) {
      return loupe(file, 'dismiss', '--app', SAFARI)
    },
    unblock() {
      return false
    },
    browserApp() {
      return SAFARI
    },
    cleanUp() {
      if (!udid) return
      spawnSync('xcrun', ['simctl', 'shutdown', udid])
      spawnSync('xcrun', ['simctl', 'delete', udid])
    },
  }
  return platform
}

const platform = platformName === 'android' ? androidPlatform() : iosPlatform()

// The web dev server of the probe app.

function startMetro(runtime, logFile) {
  mkdirSync(path.dirname(logFile), { recursive: true })
  const log = openSync(logFile, 'w')
  const cli = createRequire(path.join(APP_DIR, 'package.json')).resolve(
    'expo/bin/cli',
  )
  return spawn(process.execPath, [cli, 'start', '--port', String(PORT)], {
    cwd: APP_DIR,
    env: { ...process.env, ...runtime.env, CI: '1' },
    stdio: ['ignore', log, log],
  })
}

async function stopMetro(metro) {
  if (metro.exitCode !== null || metro.signalCode !== null) return
  metro.kill()
  await Promise.race([once(metro, 'exit'), sleep(10_000)])
}

async function untilMetroRuns(metro) {
  const start = Date.now()
  for (;;) {
    if (metro.exitCode !== null)
      throw new Error('Metro stopped. See metro.log.')
    const status = await fetch(`${BASE}/status`)
      .then((response) => response.text())
      .catch(() => '')
    if (status.includes('packager-status:running')) {
      return { status, ms: Date.now() - start }
    }
    if (Date.now() - start > 180_000) {
      throw new Error("Metro didn't start in 3 minutes. See metro.log.")
    }
    await sleep(1000)
  }
}

async function fetchBody(url, headers = {}) {
  const start = performance.now()
  const response = await fetch(url, {
    headers,
    signal: AbortSignal.timeout(600_000),
  })
  const body = Buffer.from(await response.arrayBuffer())
  return {
    status: response.status,
    ms: Math.round(performance.now() - start),
    bytes: body.length,
    type: response.headers.get('content-type') ?? 'none',
    sha256: createHash('sha256').update(body).digest('hex'),
    body,
  }
}

const bodyLine = (name, { status, ms, bytes, type, sha256 }) =>
  `${name}: HTTP ${status}, ${bytes} bytes, ${type}, ${ms} ms, sha256 ${sha256.slice(0, 16)}`

/** The dev server's status, page and bundle, cold then warm. */
async function recordMetro(dir, status) {
  const page = await fetchBody(`${BASE}/inset/defect`, { accept: 'text/html' })
  writeFileSync(path.join(dir, 'page.html'), page.body)
  const html = page.body.toString('utf8')
  const viewport = /<meta name="viewport" content="([^"]*)"/.exec(html)?.[1]
  const script = /<script src="([^"]+)"/.exec(html)?.[1]
  const lines = [
    `/status: ${status.status.trim()} after ${status.ms} ms`,
    bodyLine('page /inset/defect', page),
    `viewport: ${viewport ?? 'none'}`,
    `script: ${script ?? 'none'}`,
  ]
  if (script) {
    const url = new URL(script, BASE).href
    lines.push(bodyLine('bundle cold', await fetchBody(url)))
    lines.push(bodyLine('bundle warm', await fetchBody(url)))
  }
  return lines
}

// The pages.

/**
 * Reads the screen until the tree has `marker`, for up to `limit` ms. On
 * the way it taps the buttons of the browser's first-run screens, and keeps
 * each screen it taps on. Gives the time (undefined after the limit), the
 * last read and what it tapped.
 */
async function untilPage(dir, marker, limit, log) {
  const start = Date.now()
  const tapped = []
  let read
  while (Date.now() - start < limit) {
    read = platform.read()
    const ms = Date.now() - start
    const found = read.raw.includes(marker)
    log.push(
      `${ms} ms: ${found ? 'page' : 'no page'}; probe ${describeProbe(read.probe)}; front ${read.front}`,
    )
    if (found) return { ms, read, tapped }
    if (!platform.unblock(read, log)) {
      const text = FIRST_RUN_TEXTS.find(
        (candidate) =>
          read.raw.includes(`"${candidate}"`) ||
          read.raw.includes(`"${candidate.replaceAll('&', '&amp;')}"`),
      )
      if (text) {
        const name = `before-${tapped.length + 1}`
        platform.keep(path.join(dir, name), read)
        const tap = platform.tapText(path.join(dir, `${name}.tap.json`), text)
        tapped.push(`"${text}" (${tap.ok ? 'tapped' : tap.error.code})`)
        log.push(`${ms} ms: tap "${text}": ${outcome(tap)}`)
      }
    }
    await sleep(1000)
  }
  return { ms: undefined, read, tapped }
}

const timeOf = ({ ms }) => (ms === undefined ? 'not in time' : `${ms} ms`)

/**
 * Opens `route` (with `query`) and waits for `marker`. Keeps the screen as
 * `name` in `dir`, and gives the lines of the summary.
 */
async function showPage(dir, name, route, marker, limit, query = '') {
  const log = []
  const opened = platform.open(
    path.join(dir, `${name}.open-url.json`),
    `${PAGE}${route}${query}`,
  )
  log.push(`open-url ${route}${query}: ${outcome(opened)}`)
  const shown = await untilPage(dir, marker, limit, log)
  writeLog(path.join(dir, name), log)
  const ui = platform.keep(path.join(dir, name), shown.read)
  const lines = [
    `${name}: open-url ${outcome(opened)}; page ${timeOf(shown)}`,
    `${name}: front ${shown.read?.front ?? 'none'}; probe ${describeProbe(shown.read?.probe)}; label "loupe:" in the tree: ${shown.read?.hasLabel ? 'yes' : 'no'}; ui ${outcome(ui)}`,
  ]
  if (ui.ok) {
    lines.push(
      `${name}: ${everyNode(ui.data.nodes).length} nodes, ${ui.data.orientation}, ${ui.data.size?.width}×${ui.data.size?.height}; ui's probe ${describeProbe(ui.data.probe)}; probe frame ${describeProbeFrame(ui.data.probeFrame)}; web ${describeWeb(ui.data.web)}`,
    )
  }
  if (shown.tapped.length)
    lines.push(`${name}: tapped ${shown.tapped.join(', ')}`)
  return { lines, shown, ui }
}

async function recordRuntime(runtime, first) {
  const base = path.join(out, runtime.name)
  const metroDir = path.join(base, 'metro')
  const metro = startMetro(runtime, path.join(metroDir, 'metro.log'))
  try {
    const status = await untilMetroRuns(metro)
    report(
      path.join(metroDir, 'summary.txt'),
      `${runtime.name}: metro`,
      await recordMetro(metroDir, status),
    )

    const openDir = path.join(base, 'open')
    const opened = await showPage(
      openDir,
      'inset-defect',
      '/inset/defect',
      'inset · defect',
      first ? FIRST_LIMIT_MS : LIMIT_MS,
    )
    const browser = opened.shown.read
      ? platform.browserApp(opened.shown.read)
      : ''
    report(path.join(openDir, 'summary.txt'), `${runtime.name}: open`, [
      ...opened.lines,
      `browser: ${browser || 'none'}`,
    ])
    gate.push(`${runtime.name}: first page ${timeOf(opened.shown)}`)
    if (opened.shown.ms === undefined) return

    const treeDir = path.join(base, 'tree')
    const insets = loupe(
      path.join(treeDir, 'insets.json'),
      'insets',
      ...appArgs(browser),
    )
    const check = loupe(
      path.join(treeDir, 'check.json'),
      'check',
      ...appArgs(browser),
    )
    report(path.join(treeDir, 'summary.txt'), `${runtime.name}: tree`, [
      `caption in the tree: yes; probe ${describeProbe(opened.shown.read.probe)}`,
      `label "loupe:" in the tree: ${opened.shown.read.hasLabel ? 'yes' : 'no'}`,
      `insets: ${outcome(insets)}${insets.ok ? `, ${insetsText(insets.data)}` : ''}`,
      `check: ${outcome(check)}${check.ok ? `, ${checkText(check.data)}` : ''}`,
      ...barsOf(opened.ui),
    ])

    const barsDir = path.join(base, 'bars')
    const before = await showPage(
      barsDir,
      'before',
      '/scroll/defect',
      'Row 1',
      LIMIT_MS,
    )
    const size = before.ui.ok ? before.ui.data.size : undefined
    const x = Math.round((size?.width ?? 400) / 2)
    const height = size?.height ?? 800
    const swipe = loupe(
      path.join(barsDir, 'swipe.json'),
      'swipe',
      String(x),
      String(Math.round(height * 0.75)),
      String(x),
      String(Math.round(height * 0.3)),
      ...appArgs(browser),
    )
    await sleep(1500)
    const afterRead = platform.read()
    const after = platform.keep(path.join(barsDir, 'after'), afterRead)
    report(path.join(barsDir, 'summary.txt'), `${runtime.name}: bars`, [
      ...before.lines,
      ...barsOf(before.ui).map((line) => `before ${line}`),
      `swipe up: ${outcome(swipe)}`,
      `after: probe ${describeProbe(afterRead.probe)}; ui ${outcome(after)}`,
      ...barsOf(after).map((line) => `after ${line}`),
    ])

    const landscapeDir = path.join(base, 'landscape')
    const turn = loupe(
      path.join(landscapeDir, 'rotate.json'),
      'rotate',
      'landscape-left',
      ...appArgs(browser),
    )
    const landscape = await showPage(
      landscapeDir,
      'inset-defect',
      '/inset/defect',
      'inset · defect',
      LIMIT_MS,
    )
    const back = loupe(
      path.join(landscapeDir, 'rotate-back.json'),
      'rotate',
      'portrait',
      ...appArgs(browser),
    )
    report(
      path.join(landscapeDir, 'summary.txt'),
      `${runtime.name}: landscape`,
      [
        `rotate landscape-left: ${outcome(turn)}`,
        ...landscape.lines,
        ...barsOf(landscape.ui),
        `rotate portrait: ${outcome(back)}`,
      ],
    )

    const coverDir = path.join(base, 'cover')
    const cover = await showPage(
      coverDir,
      'inset-defect',
      '/inset/defect',
      'inset · defect',
      LIMIT_MS,
      '?cover=1',
    )
    const coverInsets = loupe(
      path.join(coverDir, 'insets.json'),
      'insets',
      ...appArgs(browser),
    )
    report(path.join(coverDir, 'summary.txt'), `${runtime.name}: cover`, [
      ...cover.lines,
      `insets: ${outcome(coverInsets)}${coverInsets.ok ? `, ${insetsText(coverInsets.data)}` : ''}`,
    ])

    const keyboardDir = path.join(base, 'keyboard')
    const sheets = await showPage(
      keyboardDir,
      'sheets',
      '/sheets',
      'backs 0',
      LIMIT_MS,
    )
    const tap = platform.tapField(path.join(keyboardDir, 'tap-field'))
    await sleep(1500)
    const typingRead = platform.read()
    const typing = platform.keep(path.join(keyboardDir, 'keyboard'), typingRead)
    const hide = platform.hideKeyboard(path.join(keyboardDir, 'hide.json'))
    report(path.join(keyboardDir, 'summary.txt'), `${runtime.name}: keyboard`, [
      ...sheets.lines,
      `tap the field: ${outcome(tap)}`,
      `with the keyboard: probe ${describeProbe(typingRead.probe)}; ui ${outcome(typing)}`,
      ...barsOf(typing).map((line) => `keyboard ${line}`),
      `hide the keyboard: ${outcome(hide)}`,
    ])

    const secondDir = path.join(base, 'second')
    const second = await showPage(
      secondDir,
      'centred-defect',
      '/centred/defect',
      'centred · defect',
      LIMIT_MS,
    )
    report(
      path.join(secondDir, 'summary.txt'),
      `${runtime.name}: second link`,
      [...second.lines, ...tabsOf(second.ui), ...barsOf(second.ui)],
    )
  } finally {
    await stopMetro(metro)
  }
}

/** On iOS, each call names Safari; on Android, the emulator has one front app. */
const appArgs = (browser) =>
  platform.name === 'ios' && browser ? ['--app', browser] : []

let failed = false
try {
  report(
    path.join(out, 'device', 'summary.txt'),
    'device',
    await platform.prepare(),
  )
  for (const [index, runtime] of RUNTIMES.entries()) {
    await recordRuntime(runtime, index === 0)
  }
} catch (error) {
  failed = true
  console.error(error)
  summary.push(`== error`, String(error?.stack ?? error))
} finally {
  await platform.cleanUp()
}

const passed =
  gate.length === RUNTIMES.length &&
  gate.every((line) => !line.endsWith('not in time'))
summary.push('== gate', ...gate, passed ? 'gate: passed' : 'gate: failed')
writeFileSync(path.join(out, 'summary.txt'), `${summary.join('\n')}\n`)
console.log(passed ? 'gate: passed' : 'gate: failed')
if (failed || !passed) process.exit(1)
