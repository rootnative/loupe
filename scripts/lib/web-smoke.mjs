// The web part of the smoke runs (MW.3i.2): the probe app's web build on
// the Expo dev server, on react-native-web and on @rootnative/web, swept in
// the device's browser (Chrome on the Android emulator, API 36 only, D9;
// Safari on the iOS simulator) through the built CLI.
//
// It fails only on what is known: each page opens, each screen shows the
// route of its link, the rules take the page as the screen (safe area
// "page"), no finding is on the browser's bars, each screenshot holds the
// page only, Chrome keeps its tabs, in Safari's landscape the inset
// defect fails `inset` (round 13c, D8a), on a page that scrolls its
// document the page frame stays whole after a scroll (LT56), and a button
// that is a link gets no `touch-target` finding (LT58). What each pattern gives on each
// browser is a note: the notes of the first runs become the expected
// defects of the MW.n gate.

import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { mkdirSync, openSync, readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import path from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'

// The Expo Go Metro of the smoke runs on 8081: the web server takes another.
const PORT = 8082
export const PAGE = `http://localhost:${PORT}`
const APP_DIR = path.resolve('apps/probe-app')

export const BROWSER_APPS = {
  chrome: 'com.android.chrome',
  safari: 'com.apple.mobilesafari',
}

const RUNTIMES = [
  { name: 'rnw', env: {} },
  { name: 'rootnative', env: { PROBE_APP_WEB: 'rootnative' } },
]

// The probe app's patterns, as in its patterns.tsx.
export const PATTERNS = [
  'inset',
  'sheet',
  'sides',
  'overflow',
  'target',
  'centred',
  'mirrored',
]
export const VARIANTS = ['defect', 'fixed']
const ORIENTATIONS = 'portrait,landscape-left'

// The buttons of the browsers' first-run screens and prompts, as recorder
// round 13 found them, in the order to try.
const FIRST_RUN_TEXTS = [
  'Accept & continue',
  'Use without an account',
  'No thanks',
  'No, thanks',
  'Not now',
  'Not Now',
  'Continue',
]

// The browser's own nodes, by id or label: no finding may be on one.
const BROWSER_NODE =
  /^com\.android\.chrome:id\/|^(BottomBrowserToolbar|TabOverviewButton|TabBarItemTitle|Address|SearchFieldItemView)/

export function startMetro(runtime, logFile) {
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

export async function stopMetro(metro) {
  if (metro.exitCode !== null || metro.signalCode !== null) return
  metro.kill()
  await Promise.race([once(metro, 'exit'), sleep(10_000)])
  if (metro.exitCode === null && metro.signalCode === null)
    metro.kill('SIGKILL')
}

/** Waits for the dev server, then bundles the page once, so the first open is warm. */
export async function warm(limit = 300_000) {
  const end = Date.now() + limit
  while (Date.now() < end) {
    try {
      const status = await fetch(`http://127.0.0.1:${PORT}/status`)
      if ((await status.text()).includes('running')) break
    } catch {
      // not up yet
    }
    await sleep(1000)
  }
  const html = await (
    await fetch(`http://127.0.0.1:${PORT}/inset/defect`)
  ).text()
  const src = /src="([^"]*\.bundle[^"]*)"/
    .exec(html)?.[1]
    ?.replaceAll('&amp;', '&')
  if (!src) throw new Error('the dev server gave no page with a bundle')
  const bundle = await fetch(`http://127.0.0.1:${PORT}${src}`)
  await bundle.arrayBuffer()
  if (!bundle.ok) throw new Error(`the bundle gave HTTP ${bundle.status}`)
}

/** The size in the IHDR chunk, or undefined for a file that isn't a PNG. */
function pngSize(file) {
  try {
    const bytes = readFileSync(file)
    if (bytes.toString('latin1', 1, 4) !== 'PNG') return undefined
    return { width: bytes.readUInt32BE(16), height: bytes.readUInt32BE(20) }
  } catch {
    return undefined
  }
}

function everyNode(nodes = []) {
  return nodes.flatMap((node) => [node, ...everyNode(node.children)])
}

/**
 * The number in the label of Chrome's tab button ("See 3 tabs", "1 open
 * tab"), or undefined. Its "New tab" button has no number.
 */
function tabCount(ui) {
  for (const node of everyNode(ui.data?.nodes)) {
    const number = /\b(\d+)\s+(?:open\s+)?tabs?\b/i.exec(node.label ?? '')?.[1]
    if (number !== undefined) return Number(number)
  }
  return undefined
}

/**
 * Opens the first page, and taps through the browser's first-run screens
 * until the page shows its caption. Gives true when it shows.
 */
export function reachPage({ loupe, app, deviceArgs, note }) {
  const link = `${PAGE}/inset/defect`
  for (let attempt = 1; attempt <= 6; attempt += 1) {
    const opened = loupe('open-url', link, '--app', app, ...deviceArgs)
    for (const warning of opened.data?.warnings ?? [])
      note(`open-url: ${warning}`)
    const shown = loupe(
      'wait',
      '--text',
      'inset · defect',
      '--timeout',
      '30000',
      '--app',
      app,
      ...deviceArgs,
    )
    if (shown.ok) return true
    const ui = loupe('ui', '--app', app, ...deviceArgs)
    const texts = new Set(
      everyNode(ui.data?.nodes).flatMap((node) => [node.text, node.label]),
    )
    const button = FIRST_RUN_TEXTS.find((text) => texts.has(text))
    if (!button) continue
    note(`first run: tapped "${button}"`)
    loupe('tap', '--text', button, '--app', app, ...deviceArgs)
  }
  return false
}

function failedRules(screenCheck) {
  return (screenCheck?.results ?? [])
    .filter((result) => !result.passed)
    .map((result) => result.rule)
}

/** Checks the sweep of one runtime, and notes what each pattern gave. */
function checkSweep({ report, browser, runtime, check, note }) {
  const screens = report?.screens ?? []
  const label = `web ${browser} ${runtime}`
  const expected = PATTERNS.length * VARIANTS.length * 2
  check(
    screens.length === expected,
    `${label}: sweep of ${expected / 2} pages in 2 orientations (${screens.length} screens)`,
  )
  const orientations = Object.fromEntries(
    (report?.variants ?? []).map(({ name, orientation }) => [
      name,
      orientation,
    ]),
  )
  const wrongRoute = []
  const notPage = []
  const onBars = []
  const whole = []
  for (const screen of screens) {
    const route = new URL(screen.url).pathname
    const orientation = orientations[screen.variant]
    const name = `${route} ${orientation}`
    if (screen.error) {
      wrongRoute.push(`${name}: ${screen.error.code}`)
      note(
        `${label} ${name}: error ${screen.error.code}: ${screen.error.message}`,
      )
      continue
    }
    if (screen.route !== route) wrongRoute.push(`${name}: ${screen.route}`)
    if (screen.check?.safeAreaSource !== 'page') {
      notPage.push(`${name}: ${screen.check?.safeAreaSource}`)
    }
    for (const result of screen.check?.results ?? []) {
      for (const finding of result.findings ?? []) {
        const { id = '', label: own = '' } = finding.element ?? {}
        if (BROWSER_NODE.test(id) || BROWSER_NODE.test(own)) {
          onBars.push(`${name}: ${result.rule} on ${id || own}`)
        }
      }
    }
    const size = screen.screenshot && pngSize(screen.screenshot)
    const pixels = screen.check?.pixels
    if (
      !size ||
      !pixels ||
      (size.width >= pixels.width && size.height >= pixels.height)
    ) {
      whole.push(name)
    }
    const failed = failedRules(screen.check)
    note(
      `${label} ${name}: ${failed.length ? `failed ${failed.join(', ')}` : 'passed'}`,
    )
    for (const result of screen.check?.results ?? []) {
      for (const finding of result.findings ?? []) {
        note(`  ${result.rule}: ${finding.message}`)
      }
    }
  }
  check(
    wrongRoute.length === 0,
    `${label}: each screen shows the route of its link${wrongRoute.length ? ` (${wrongRoute.join('; ')})` : ''}`,
  )
  check(
    notPage.length === 0,
    `${label}: the rules take each page as the screen${notPage.length ? ` (${notPage.join('; ')})` : ''}`,
  )
  check(
    onBars.length === 0,
    `${label}: no finding on the browser's bars${onBars.length ? ` (${onBars.join('; ')})` : ''}`,
  )
  check(
    whole.length === 0,
    `${label}: each screenshot holds the page only${whole.length ? ` (${whole.join('; ')})` : ''}`,
  )
  if (browser === 'safari') {
    // Round 13c: in landscape the page reaches the bottom edge, and the
    // texts at its bottom sit in the 21 pt of the home indicator (D8a).
    const defect = screens.find(
      (screen) =>
        new URL(screen.url).pathname === '/inset/defect' &&
        orientations[screen.variant] === 'landscape-left',
    )
    check(
      failedRules(defect?.check).includes('inset'),
      `${label}: the inset defect fails inset in landscape (${failedRules(defect?.check).join(', ') || defect?.error?.code || 'passed'})`,
    )
  }
}

function nodeNamed(ui, name) {
  return everyNode(ui.data?.nodes).find(
    (node) => node.label === name || node.text === name,
  )
}

/**
 * A page that scrolls its document (LT56). A probe that scrolls with the
 * document gave a page a few points tall after a scroll, and `check` saw
 * almost nothing and passed. After a scroll, the page must still come from
 * the probe at the full height of its window, and `check` must see the
 * page's rows.
 */
function checkDocumentScroll({ loupe, app, deviceArgs, label, check, note }) {
  loupe('open-url', `${PAGE}/document-scroll`, '--app', app, ...deviceArgs)
  const shown = loupe(
    'wait',
    '--text',
    'document scroll',
    '--timeout',
    '30000',
    '--app',
    app,
    ...deviceArgs,
  )
  check(shown.ok, `${label}: the document-scroll page shows`)
  if (!shown.ok) return

  const before = loupe('ui', '--app', app, ...deviceArgs)
  note(`${label} /document-scroll before: ${JSON.stringify(before.data?.web)}`)
  // Chrome gives the button's HTML id (its nativeID) as the node's id, and
  // its accessibility label as its text; Safari gives the label. The id
  // comes first: on some reads Chrome also lists the text inside the button,
  // with the same text.
  let tapped
  for (const [selector, value] of [
    ['--id', 'scroll-page'],
    ['--label', 'Scroll the page'],
    ['--text', 'Scroll the page'],
  ]) {
    tapped = loupe(
      'tap',
      selector,
      value,
      '--wait-still',
      '--app',
      app,
      ...deviceArgs,
    )
    if (tapped.error?.code !== 'element_not_found') break
  }
  check(
    tapped?.ok === true,
    `${label}: tap on "Scroll the page"${tapped?.error ? ` (${tapped.error.code}: ${tapped.error.message})` : ''}`,
  )
  const ui = loupe('ui', '--app', app, ...deviceArgs)
  const { web, probe, probeFrame, warnings = [] } = ui.data ?? {}
  note(
    `${label} /document-scroll after: ${JSON.stringify(web)}, probe frame ${JSON.stringify(probeFrame)}`,
  )
  for (const warning of warnings) note(`  ui: ${warning}`)

  const button = nodeNamed(ui, 'Scroll the page')
  const top = web?.page?.y ?? 0
  check(
    !button || button.frame.y + button.frame.height <= top + 1,
    `${label}: the document scrolled (the button ${button ? `at y ${button.frame.y}` : 'left the tree'})`,
  )
  const page = web?.page
  check(
    web?.pageSource === 'probe' &&
      page !== undefined &&
      probe?.window !== undefined &&
      page.height >= probe.window.height - 1,
    `${label}: after the scroll, the page comes from the probe at the height of its window (${page ? `${page.height} for ${probe?.window?.height}` : 'no page'}, ${web?.pageSource})`,
  )
  const offScreen = warnings.filter((warning) =>
    warning.includes('probe is off the screen'),
  )
  check(
    offScreen.length === 0,
    `${label}: the probe stays on the screen${offScreen.length ? ` (${offScreen[0]})` : ''}`,
  )

  const checked = loupe('check', '--app', app, ...deviceArgs)
  const target = checked.data?.results?.find(
    (result) => result.rule === 'touch-target',
  )
  check(
    checked.data?.safeAreaSource === 'page' && (target?.checked ?? 0) > 0,
    `${label}: check after the scroll sees the page's rows (touch-target checked ${target?.checked}, safe area ${checked.data?.safeAreaSource})`,
  )
  // The page's bottom edge cuts a row, and the document scrolls it into
  // view: not a cut (LT63).
  const overflow = checked.data?.results?.find(
    (result) => result.rule === 'overflow',
  )
  check(
    overflow?.passed === true && overflow.checked > 0,
    `${label}: overflow takes no row at the page's edge for a cut after the scroll (checked ${overflow?.checked}${overflow?.findings?.length ? `; ${overflow.findings.map((finding) => finding.message).join('; ')}` : ''})`,
  )
  for (const result of checked.data?.results ?? []) {
    for (const finding of result.findings ?? []) {
      note(`  ${result.rule}: ${finding.message}`)
    }
  }
  for (const warning of checked.data?.warnings ?? []) {
    note(`  check: ${warning}`)
  }
}

/**
 * A button that is a link (LT58). Safari's tree gives a link the frame of
 * its text, so `touch-target` reported a 48 pt button as one line of text.
 * The probe sends the box of each link that is larger than its text, and
 * loupe takes it. A link whose box is its text stays a finding.
 */
function checkLinkButton({
  loupe,
  app,
  browser,
  deviceArgs,
  label,
  check,
  note,
}) {
  loupe('open-url', `${PAGE}/link-button`, '--app', app, ...deviceArgs)
  const shown = loupe(
    'wait',
    '--text',
    'link button',
    '--timeout',
    '30000',
    '--app',
    app,
    ...deviceArgs,
  )
  check(shown.ok, `${label}: the link-button page shows`)
  if (!shown.ok) return

  const ui = loupe('ui', '--app', app, ...deviceArgs)
  const links = ui.data?.probe?.links ?? []
  note(`${label} /link-button: the probe's links ${JSON.stringify(links)}`)
  check(
    links.some((link) => link.text === 'Open the map'),
    `${label}: the probe sends the box of the button that is a link`,
  )
  note(
    `${label}: the probe ${links.some((link) => link.text === 'Small link') ? 'sends' : 'leaves out'} the link whose box is its text`,
  )

  const checked = loupe(
    'check',
    '--rules',
    'touch-target',
    '--app',
    app,
    ...deviceArgs,
  )
  const target = checked.data?.results?.find(
    (result) => result.rule === 'touch-target',
  )
  for (const finding of target?.findings ?? []) {
    note(`  touch-target: ${finding.message}`)
  }
  for (const warning of target?.warnings ?? []) {
    note(`  touch-target warning: ${warning}`)
  }
  const named = (text) =>
    (target?.findings ?? []).some(({ element = {} }) =>
      [element.label, element.text].some((name) => name?.includes(text)),
    )
  check(
    target !== undefined && !named('Open the map'),
    `${label}: touch-target measures the button that is a link by its box (${target ? `${target.findings.length} findings` : JSON.stringify(checked.error)})`,
  )
  if (browser === 'safari') {
    check(
      named('Small link'),
      `${label}: touch-target still finds the link whose box is its text`,
    )
  } else {
    note(
      `${label}: touch-target ${named('Small link') ? 'finds' : "doesn't find"} the link whose box is its text`,
    )
  }
}

/**
 * The web part. `loupe(...args)` runs the built CLI and gives its envelope;
 * `check(passed, what)` counts a check; `note(line)` prints a line that
 * isn't a check; `deviceArgs` names the device for each call.
 */
export async function webSmoke({
  out,
  browser,
  loupe,
  check,
  note = console.log,
  deviceArgs = [],
}) {
  const app = BROWSER_APPS[browser]
  for (const runtime of RUNTIMES) {
    const dir = path.join(out, runtime.name)
    const metro = startMetro(runtime, path.join(dir, 'metro.log'))
    try {
      await warm()
      const reached = reachPage({ loupe, app, deviceArgs, note })
      check(reached, `web ${browser} ${runtime.name}: the first page shows`)
      if (!reached) continue

      const before = tabCount(loupe('ui', '--app', app, ...deviceArgs))
      const links = PATTERNS.flatMap((pattern) =>
        VARIANTS.map((variant) => `${PAGE}/${pattern}/${variant}`),
      )
      const folder = path.join(dir, 'sweep')
      const swept = loupe(
        'sweep',
        ...links.flatMap((link) => ['--url', link]),
        '--orientation',
        ORIENTATIONS,
        '--out',
        folder,
        '--app',
        app,
        ...deviceArgs,
      )
      let report
      try {
        report = JSON.parse(
          readFileSync(path.join(folder, 'report.json'), 'utf8'),
        )
      } catch {
        report = undefined
      }
      check(
        report !== undefined,
        `web ${browser} ${runtime.name}: the sweep wrote its report (exit ${swept.exit}${swept.error ? `, ${swept.error.code}` : ''})`,
      )
      checkSweep({ report, browser, runtime: runtime.name, check, note })

      if (browser === 'chrome') {
        const after = tabCount(loupe('ui', '--app', app, ...deviceArgs))
        check(
          before !== undefined && after === before,
          `web chrome ${runtime.name}: Chrome keeps its tabs through the sweep (${before} tabs, then ${after})`,
        )
      }
      checkDocumentScroll({
        loupe,
        app,
        deviceArgs,
        label: `web ${browser} ${runtime.name}`,
        check,
        note,
      })
      checkLinkButton({
        loupe,
        app,
        browser,
        deviceArgs,
        label: `web ${browser} ${runtime.name}`,
        check,
        note,
      })
    } catch (error) {
      check(
        false,
        `web ${browser} ${runtime.name}: ${error instanceof Error ? error.message : error}`,
      )
    } finally {
      await stopMetro(metro)
    }
  }
}
