// Runs the built loupe CLI on a new iOS simulator, and checks each result.
// The CI workflow runs it after the build of the package and of the runner.
// It reads the JSON on a pipe, as an agent does. Each run does one part,
// `system`, `expo` or `web`, so CI runs the three parts at the same time,
// each on its own simulator: `system` in the "iOS runner" job, the other two
// in the "iOS smoke" jobs.
//
// It puts the runner into packages/loupe/dist/ios-runner, as a release does,
// so the CLI finds and starts the runner that the package ships. `system`
// checks:
// `devices` lists the simulator; `screenshot` with no `app` gives
// `invalid_input`; the first `screenshot` of the home screen starts the
// runner and keeps its record; the second one uses that runner; the runner
// takes no request with no token; on a turned device the home screen stays
// in portrait, and Safari's screenshot is in landscape and upright; the home
// screen isn't in front while Safari is; `ui` reads the home screen and
// Safari in landscape; `insets` needs a probe; `wait` sees the home screen
// keep still and finds Safari in the dock; `tap` by label puts Safari's
// address in edit mode in landscape, and opens Safari from the home screen;
// `type` fills the address and `key delete` takes a character away; `hold`
// opens the menu of the Safari icon; `double-tap` runs in Safari; `swipe`
// and `drag` scroll the list of Settings, `scroll-to` finds a row there, and
// `drag --shot` and `pinch` give `unsupported`; `background` and
// `foreground` switch Settings, and `open-url` opens a page in Safari;
// `dismiss` closes its share sheet; `check` runs the rules on Safari with no
// probe, with no finding on Safari's own bars; `measure` reads a row and an
// element there; `sweep` checks Safari
// in two orientations; `theme` sets dark and light; `rotate` turns Safari to
// landscape-right and back, gives `orientation_locked` for the home screen
// and turns the device back, and needs `app`; `sweep --direction` needs
// `app`; `expo-open` gives `no_handler` with no Expo Go on the
// simulator.
//
// `expo` installs Expo Go for the probe app's SDK and starts Metro for
// apps/probe-app on localhost. `expo-open` answers the link alert of iOS,
// closes the developer menu, and shows the probe app on `/` with Expo Go's
// version; `ui` gives the probe's report; `insets` comes from the probe in
// three orientations; `check` takes the safe area from the probe; `theme`
// waits for the probe; `background --for` keeps the app's run on
// `/appstate`; `expo-reload` starts a new run on the same route; `check`
// finds the small tab, radio button and `Pressable` with no role on
// `/presses`, which only the probe reports as a press; on `/fields` it
// finds the small input in no box, not the ones in a box that focuses them;
// and on `/cut-text` it finds each text that the screen cuts with a "…".
//
// The gate: one `sweep` of the patterns, both variants, in portrait and
// landscape-left (each defect fails its rule, each fixed twin passes every
// rule); `ui --out` of the RTL screens in LTR; `expo-rtl on`, `check
// --mirror-of` on each (each defect fails `mirrored`), then `expo-rtl off`
// (app.json byte for byte). Then `sweep --direction ltr,rtl` and `sweep
// --reload-every 2` in Expo Go, and `dismiss` on `/sheets`: the app's
// alert, the share sheet, and the keyboard as `next`. Last, `loupe mcp`
// with the run's runner: the tools, the instructions, the skill, a
// `screenshot` with its image, a `sweep` with its notes and images, `ui`
// with `out`, a `wait` that runs out, and a cancelled `sweep`. A failed
// check of these parts doesn't stop the run; the run fails at its end.
//
// `web` (scripts/lib/web-smoke.mjs) is the probe app's web build in Safari,
// on both web runtimes. A failed check there doesn't stop the run either.
//
// Run it on macOS with Xcode, after `pnpm install` and the build.
// DEVELOPER_DIR picks the Xcode. With `--udid`, it uses the simulator that
// `scripts/boot-ios-simulator.mjs` made, and waits for the end of its boot.
// It deletes the simulator at its end.
//
// Usage: node scripts/ios-smoke.mjs <out-dir> --part <system|expo|web>
//          --runner <runner dir> --ios <version> --device <name>
//          [--udid <udid>]

import { spawnSync } from 'node:child_process'
import {
  existsSync,
  mkdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs'
import { createServer } from 'node:http'
import { connect } from 'node:net'
import path from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import { parseArgs } from 'node:util'
import { SkillsClient } from '@modelcontextprotocol/client/ext/skills'
import {
  PORT,
  PROBE_APP,
  startMetro,
  stopMetro,
  warmMetro,
} from './lib/expo-go.mjs'
import { judgeCutLines } from './lib/cut-lines.mjs'
import { judgeCutText } from './lib/cut-text.mjs'
import { judgeScrollEnd } from './lib/scroll-end.mjs'
import { judgeFields } from './lib/fields.mjs'
import { RUNNER_DIR } from './lib/ios-runner.mjs'
import { connectMcp, firstJson } from './lib/mcp.mjs'
import {
  EXPO_GO_IOS,
  installExpoGoIos,
  iosSimulator,
  toolText,
} from './lib/ios.mjs'
import { webSmoke } from './lib/web-smoke.mjs'

const { positionals, values } = parseArgs({
  allowPositionals: true,
  options: {
    part: { type: 'string' },
    runner: { type: 'string' },
    ios: { type: 'string' },
    device: { type: 'string' },
    udid: { type: 'string' },
  },
})
const [outArg] = positionals
if (
  !outArg ||
  !['system', 'expo', 'web'].includes(values.part) ||
  !values.runner ||
  !values.ios ||
  !values.device
) {
  throw new Error(
    'Usage: node scripts/ios-smoke.mjs <out-dir> --part <system|expo|web> --runner <runner dir> --ios <version> --device <name> [--udid <udid>]',
  )
}

const out = path.resolve(outArg)
const state = path.join(out, 'state')
const BIN = path.resolve('packages/loupe/dist/bin.js')
const SIMULATOR = 'loupe-ios-smoke'
const HOME = 'com.apple.springboard'
const SAFARI = 'com.apple.mobilesafari'
// The defaults key in which Safari records that it showed the intro of
// Safari Suggestions ("Parsec") with its Continue button: a string of
// MobileSafariUI, next to `SearchUIFirstTimeExperienceViewController`.
const SAFARI_INTRO_SHOWN = 'WBSParsecHasShownFirstTimeUserExperience'
const SETTINGS = 'com.apple.Preferences'
const EDGES = ['top', 'right', 'bottom', 'left']
const VARIANTS = ['defect', 'fixed']

// The gate: the rule that the defect of each probe app pattern must fail in
// LTR. Its fixed twin passes every rule. The two `sides` screens differ only
// in RTL, so in LTR both pass.
const GATE_RULES = {
  inset: 'inset',
  sheet: 'inset',
  sides: undefined,
  overflow: 'overflow',
  target: 'touch-target',
  centred: 'centred',
}
// The screens of the RTL part, each against its LTR screen: [orientation,
// pattern]. In RTL, the defect of each must fail `mirrored`.
const MIRROR_SCREENS = [
  ['portrait', 'mirrored'],
  ['landscape-left', 'mirrored'],
  ['landscape-left', 'sides'],
]
mkdirSync(out, { recursive: true })

function check(what, passed, detail = '') {
  console.log(
    `${passed ? 'ok  ' : 'FAIL'} ${what}${detail ? `: ${detail}` : ''}`,
  )
  if (!passed) throw new Error(`${what} failed. ${detail}`)
}

let step = 0
/** One CLI call: its JSON result, and its time in ms. */
function loupe(...args) {
  const start = Date.now()
  const result = spawnSync('node', [BIN, ...args], {
    encoding: 'utf8',
    env: { ...process.env, LOUPE_STATE_DIR: state },
    timeout: 700_000,
    maxBuffer: 64 * 1024 * 1024,
  })
  const ms = Date.now() - start
  const name = `${String(++step).padStart(2, '0')}-${args[0]}`
  writeFileSync(path.join(out, `${name}.json`), result.stdout ?? '')
  if (result.stderr)
    writeFileSync(path.join(out, `${name}.stderr`), result.stderr)
  let json
  try {
    json = JSON.parse(result.stdout)
  } catch {
    throw new Error(`loupe ${args[0]} gave no JSON (exit ${result.status}).`)
  }
  return { ...json, ms, exit: result.status }
}

/** One request to the runner with no loupe between, and its answer. */
function ask(port, message) {
  return new Promise((resolve, reject) => {
    const socket = connect({ host: '127.0.0.1', port })
    let buffer = ''
    socket.setEncoding('utf8')
    socket.setTimeout(30_000, () => socket.destroy(new Error('No answer.')))
    socket.once('error', reject)
    // A runner that stops closes the connection with no answer: with no
    // reject here, the script ends on an await that never settles.
    socket.once('close', () => reject(new Error('Closed with no answer.')))
    socket.on('data', (chunk) => {
      buffer += chunk
      const end = buffer.indexOf('\n')
      if (end >= 0) {
        socket.destroy()
        resolve(JSON.parse(buffer.slice(0, end)))
      }
    })
    socket.once('connect', () => socket.write(`${JSON.stringify(message)}\n`))
  })
}

/** True when `app` runs in front within 60 s, by the runner's `state`. */
async function untilInFront({ port, token }, app) {
  const deadline = Date.now() + 60_000
  while (Date.now() < deadline) {
    const { state } = await ask(port, { id: 1, cmd: 'state', app, token })
    if (state === 'runningForeground') return true
    await sleep(1000)
  }
  return false
}

/** True when the home screen shows within 30 s, by the runner's `display`. */
async function untilHome({ port, token }) {
  const deadline = Date.now() + 30_000
  while (Date.now() < deadline) {
    const { home } = await ask(port, {
      id: 1,
      cmd: 'display',
      app: HOME,
      token,
    })
    if (home === true) return true
    await sleep(1000)
  }
  return false
}

function pngSize(file) {
  const bytes = readFileSync(file)
  return { width: bytes.readUInt32BE(16), height: bytes.readUInt32BE(20) }
}

const sameSize = (a, b) => a.width === b.width && a.height === b.height

const flat = (nodes) =>
  nodes.flatMap((node) => [node, ...flat(node.children ?? [])])

/** Keeps a screenshot of the simulator for a failed check, through simctl. */
function keepScreen(name) {
  spawnSync(
    'xcrun',
    ['simctl', 'io', udid, 'screenshot', path.join(out, name)],
    { timeout: 60_000 },
  )
}

/** The processes and subsystems of a keyboard, for `keepSimulatorLog`. */
const KEYBOARD_LOG = [
  'process == "MobileSafari"',
  'process == "kbd"',
  'process == "SpringBoard"',
  'process == "testmanagerd"',
  'process BEGINSWITH "LoupeRunner"',
  'subsystem CONTAINS[c] "textinput"',
  'subsystem CONTAINS[c] "keyboard"',
].join(' OR ')

/**
 * Keeps the simulator's log of the keyboard since `from` (ms). A log that
 * can't be read gives a note, not a failed check.
 */
function keepSimulatorLog(name, from) {
  const started = Date.now()
  const seconds = Math.ceil((started - from) / 1000) + 2
  const read = spawnSync(
    'xcrun',
    [
      'simctl',
      'spawn',
      udid,
      'log',
      'show',
      '--style',
      'compact',
      '--info',
      '--debug',
      // A number with no unit is seconds.
      '--last',
      String(seconds),
      '--predicate',
      KEYBOARD_LOG,
    ],
    { encoding: 'utf8', timeout: 120_000, maxBuffer: 256 * 1024 * 1024 },
  )
  writeFileSync(
    path.join(out, name),
    `${read.stdout ?? ''}${read.stderr ?? ''}`,
  )
  const lines = (read.stdout ?? '').split('\n').length - 1
  console.log(
    `note: the simulator log in ${name}: ${lines} lines of ${seconds} s, read in ${Date.now() - started} ms`,
  )
  if (read.status !== 0) {
    console.log(
      `note: the simulator log in ${name} is incomplete: exit ${read.status}`,
    )
  }
}

/** The text of the keyboard's slide-to-type intro, which shows a Continue. */
const isKeyboardIntro = (node) => node.text?.startsWith('Speed up your typing')

/** The keys, the slide-to-type intro and the suggestion bar of a keyboard. */
function keyboardState(nodes) {
  const all = flat(nodes)
  const keys = all.filter((node) => node.type === 'key').length
  const intro = all.some(isKeyboardIntro)
  const bar = all
    .filter((node) => node.type === 'menuItem')
    .map((node) => node.label)
  return `${keys} keys, intro ${intro ? 'yes' : 'no'}, suggestion bar ${bar.length > 0 ? bar.join(', ') : 'none'}`
}

/** `check`, with a screenshot kept first when it fails. */
function checkShown(what, passed, detail, shot) {
  if (!passed) keepScreen(shot)
  check(what, passed, detail)
}

/** One CLI call on the simulator, for the app in Expo Go. */
const inExpoGo = (...args) =>
  loupe(...args, '--device', udid, '--app', EXPO_GO_IOS)

/** One Expo command on the simulator, with Metro's port. */
const expoCommand = (...args) =>
  loupe(
    ...args,
    '--port',
    String(PORT),
    '--timeout',
    '180000',
    '--device',
    udid,
  )

/**
 * How many times an Expo command opened the link, what it saw before each
 * new open, and its warnings, for the log.
 */
function opensOf(result) {
  const { opens, reopens = [], warnings = [] } = result.data ?? {}
  return [
    `opened ${opens} times`,
    ...reopens.map((seen) => `again after ${seen}`),
    ...warnings.map((warning) => `warning: ${warning}`),
  ].join('; ')
}

/** What the probe app shows on /appstate: its run, AppStates and links. */
function appState() {
  const read = inExpoGo('ui')
  const nodes = read.ok ? flat(read.data.nodes) : []
  const text = (id) => nodes.find((node) => node.id === id)?.text
  return { run: text('run'), states: text('app-states'), links: text('links') }
}

/**
 * The probe app in Expo Go: Expo Go for its SDK from the Expo versions
 * list, Metro on localhost (the simulator shares the Mac's network), then
 * each part that needs the probe.
 */
async function checkProbeApp() {
  const installed = await installExpoGoIos(udid, path.join(out, 'expo-go'))
  console.log(
    `Expo Go ${installed.version} for SDK ${installed.sdk} is in after ${installed.ms} ms (${installed.archs}).`,
  )
  const metro = startMetro(path.join(out, 'metro.log'))
  try {
    console.log(
      `Metro is warm for iOS after ${await warmMetro(metro, 'ios')} ms.`,
    )
    checkFirstOpen(installed.version)
    await checkProbeInsets()
    checkProbeRules()
    checkProbeTheme()
    await checkAppState()
    checkExpoReload()
    checkErrorPage()
    checkSteps()
    checkScrolledSlop()
    checkPresses()
    checkFields()
    checkKeyboardInset()
    checkCutText()
    checkCutLines()
    checkScrollEnd()
    checkGateSweep()
    checkGateRtl(saveLtrScreens())
    checkSweepDirection()
    checkSweepReload()
    checkSheets()
    checkTextSize()
    checkRunner()
    await checkMcp()
  } finally {
    await stopMetro(metro)
  }
}

/**
 * The first open in a fresh Expo Go: iOS asks "Open in “Expo Go”?" once
 * for each simulator, and Expo Go shows its developer menu once. Expo Go
 * never comes to the front with no answer to the alert, so a pass proves
 * that loupe answered it. `expoGo` proves the version that loupe reads
 * from `simctl appinfo`.
 */
function checkFirstOpen(version) {
  const opened = loupe(
    'expo-open',
    '--port',
    String(PORT),
    '--timeout',
    '300000',
    '--device',
    udid,
  )
  checkShown(
    'expo-open shows the probe app on / in a fresh Expo Go',
    opened.ok &&
      opened.data.probe &&
      opened.data.route === '/' &&
      opened.data.expoGo === version &&
      opened.data.warnings.length === 0,
    opened.ok
      ? `after ${opened.data.ms} ms; Expo Go ${opened.data.expoGo}; closed ${opened.data.closed.join(', ') || 'nothing'}; ${opensOf(opened)}`
      : JSON.stringify(opened.error),
    'expo-open.png',
  )
  const screen = inExpoGo('ui')
  const nodes = screen.ok ? flat(screen.data.nodes) : []
  check(
    'ui gives the report of the probe, with no probe node in the tree',
    screen.ok &&
      screen.data.probe?.route === '/' &&
      !nodes.some((node) => node.label?.startsWith('loupe:')),
    screen.ok
      ? `route ${screen.data.probe?.route}, ${nodes.length} nodes`
      : JSON.stringify(screen.error),
  )
}

/**
 * `insets` from the probe in each orientation. The probe can be a moment
 * behind a rotate: loupe then gives a warning, so the script reads again,
 * 5 times at most.
 */
async function checkProbeInsets() {
  const safeAreas = probeSafeAreas
  for (const orientation of ['portrait', 'landscape-left', 'landscape-right']) {
    const turned = inExpoGo('rotate', orientation)
    let reading
    let reads = 0
    do {
      if (reads > 0) await sleep(1000)
      reading = inExpoGo('insets')
      reads += 1
    } while (reads < 5 && reading.ok && reading.data.warnings.length > 0)
    const area = reading.data?.safeArea
    checkShown(
      `insets in ${orientation} come from the probe`,
      turned.ok &&
        reading.ok &&
        reading.data.orientation === orientation &&
        reading.data.source === 'probe' &&
        reading.data.warnings.length === 0,
      reading.ok
        ? `${EDGES.map((edge) => area[edge]).join('/')} pt after ${reads} reads; ${reading.data.warnings.join('; ') || 'no warning'}`
        : JSON.stringify(reading.error ?? turned.error),
      `insets-${orientation}.png`,
    )
    safeAreas[orientation] = area
  }
  const portrait = safeAreas.portrait
  const left = safeAreas['landscape-left']
  const right = safeAreas['landscape-right']
  const same = (a, b) => Math.abs(a - b) < 0.01
  check(
    'insets: the top and bottom in portrait, and the two landscapes mirror each other',
    portrait.top > 0 &&
      portrait.bottom > 0 &&
      same(portrait.left, 0) &&
      same(portrait.right, 0) &&
      same(left.left, right.right) &&
      same(left.right, right.left) &&
      same(left.top, right.top) &&
      same(left.bottom, right.bottom) &&
      left.left > 0,
    ['portrait', 'landscape-left', 'landscape-right']
      .map(
        (name) =>
          `${name} ${EDGES.map((edge) => safeAreas[name][edge]).join('/')}`,
      )
      .join(', '),
  )
  inExpoGo('rotate', 'portrait')
}

/** `check` on the probe app's safe-area panel: `inset` runs on the probe. */
function checkProbeRules() {
  const checked = inExpoGo('check', '--rules', 'inset')
  const inset = checked.ok ? checked.data.results[0] : undefined
  checkShown(
    'check takes the safe area from the probe, and the panel that fills it passes inset',
    checked.ok &&
      checked.data.safeAreaSource === 'probe' &&
      inset?.rule === 'inset' &&
      inset.passed &&
      inset.checked > 0,
    checked.ok
      ? `${inset?.checked} checked, ${inset?.findings.length} findings`
      : JSON.stringify(checked.error),
    'check-probe.png',
  )
}

/** `theme` dark, then light again, each shown by the probe's colour scheme. */
function checkProbeTheme() {
  const dark = inExpoGo('theme', 'dark')
  const read = loupe('theme', '--device', udid)
  const light = inExpoGo('theme', 'light')
  const shown = (result) =>
    result.ok
      ? `${result.data.source}, ${result.data.ms} ms`
      : result.error.code
  checkShown(
    'theme: dark, then light, each shown by the probe',
    dark.data?.was === 'light' &&
      dark.data.source === 'probe' &&
      read.data?.theme === 'dark' &&
      light.data?.was === 'dark' &&
      light.data.source === 'probe',
    `dark (${shown(dark)}), then light (${shown(light)})`,
    'theme.png',
  )
}

/**
 * `background --for` must bring Expo Go back with the same run of the
 * probe app, more AppStates that end in background, active, and no new
 * link. Round 11 saw "inactive background active" after Home.
 */
async function checkAppState() {
  inExpoGo('open-url', `exp://127.0.0.1:${PORT}/--/appstate`)
  inExpoGo('wait', '--id', 'run')
  const before = appState()
  const away = inExpoGo('background', '--for', '1500')
  let after = appState()
  for (let read = 0; read < 10 && after.states === before.states; read += 1) {
    await sleep(500)
    after = appState()
  }
  checkShown(
    'background --for 1500: the probe app is back in the same run',
    away.data?.back?.way === 'activate' &&
      before.run !== undefined &&
      after.run === before.run &&
      after.links === before.links &&
      after.states?.startsWith(`${before.states} `) &&
      after.states.endsWith(' background active'),
    `${away.data?.back?.way ?? away.error?.code}; ${before.run}, ${before.states} → ${after.run}, ${after.states}; ${after.links}`,
    'background-expo-go.png',
  )
}

/**
 * `expo-reload` with no route, on /appstate: Expo Go stops, and the probe
 * app starts again with a new run, on the same route.
 */
/**
 * Expo Go's error page, from a link to a port where nothing answers: its
 * title and its "Go home" button are what `expo-open` looks for, and
 * `expo-open` then brings the app back.
 */
function checkErrorPage() {
  inExpoGo('open-url', 'exp://127.0.0.1:19999')
  const page = inExpoGo('wait', '--label', 'Go home', '--timeout', '60000')
  const nodes = flat(inExpoGo('ui').data?.nodes ?? [])
  // "running the requested project" with no Metro on the port (Expo Go 58).
  const title = nodes.find(({ text }) =>
    /^There was a problem (loading|running) /.test(text ?? ''),
  )
  if (!page.ok || !title) keepScreen('error-page.png')
  const opened = expoCommand('expo-open', '--route', '/slop')
  checkGate(
    "expo-open after Expo Go's error page: the page is known, and the app comes back",
    page.ok &&
      title !== undefined &&
      opened.ok &&
      opened.data.route === '/slop',
    `${page.ok ? `button ${page.data?.element?.type}; title ${JSON.stringify(title?.text)}` : JSON.stringify(page.error)}; ${opened.ok ? `route ${opened.data.route}, opened ${opened.data.opens} times ${JSON.stringify(opened.data.reopens)}` : JSON.stringify(opened.error)}`,
  )
}

/**
 * The probe app's `/steps` shows five rows, then a 24 pt button, each after
 * a still pause of 500 ms. `expo-open` and `sweep` wait until the screen
 * stays the same for 1 s, so the check after each one sees the button. A
 * check in one of the pauses would pass the screen. `/skeleton` keeps still
 * for 6 s before its button shows, so the sweep waits for that button.
 */
function checkSteps() {
  const labels = (findings = []) =>
    findings.map(({ element }) => element?.label)
  const opened = expoCommand('expo-open', '--route', '/steps')
  const checked = inExpoGo('check', '--rules', 'touch-target')
  const found = labels(checked.data?.results?.[0]?.findings)
  const openedPassed =
    opened.ok &&
    opened.data.route === '/steps' &&
    opened.data.warnings.length === 0 &&
    checked.exit === 1 &&
    found.includes('Late button')
  if (!openedPassed) keepScreen('steps-open.png')
  checkGate(
    'expo-open /steps, then check: the 24 pt button that shows last is found',
    openedPassed,
    `${opened.ok ? `route ${opened.data.route}, warnings: ${opened.data.warnings.join(' | ') || 'none'}` : JSON.stringify(opened.error)}; check exit ${checked.exit}; findings: ${found.join(', ') || 'none'}`,
  )

  const swept = inExpoGo(
    'sweep',
    '--url',
    `exp://127.0.0.1:${PORT}/--/slop`,
    '--url',
    `exp://127.0.0.1:${PORT}/--/steps`,
    '--url',
    `exp://127.0.0.1:${PORT}/--/skeleton`,
    '--wait-label',
    '3=Loaded button',
    '--wait-timeout',
    '20000',
    '--rules',
    'touch-target',
    '--out',
    path.join(out, 'sweep-steps'),
  )
  const failureOf = (link) =>
    (swept.data?.failures ?? []).find(({ number }) => number === link)
  const steps = failureOf(2)
  const late = labels(steps?.findings)
  checkGate(
    'sweep of /slop, then /steps: the 24 pt button that shows last fails touch-target',
    swept.exit === 1 && !steps?.error && late.includes('Late button'),
    `exit ${swept.exit}; link 2: ${steps?.error ? JSON.stringify(steps.error) : late.join(', ') || 'no finding'}`,
  )
  const skeleton = failureOf(3)
  const loaded = labels(skeleton?.findings)
  checkGate(
    'sweep of /skeleton with --wait-label: the check waits for the button that shows after 6 s',
    !skeleton?.error && loaded.includes('Loaded button'),
    `link 3: ${skeleton?.error ? JSON.stringify(skeleton.error) : loaded.join(', ') || 'no finding'}`,
  )
}

/**
 * The probe app's `/scroll/fixed` has a button of 32 pt with a hitSlop to
 * 48 pt below the first screen. The probe reads the views before the scroll,
 * and a scroll makes no commit of React, so the check after it passes only
 * when the probe reports the views outside the window too.
 */
function checkScrolledSlop() {
  const folder = path.join(out, 'sweep-scrolled-slop')
  const swept = inExpoGo(
    'sweep',
    '--url',
    `exp://127.0.0.1:${PORT}/--/scroll/fixed`,
    '--scroll',
    '--rules',
    'touch-target',
    '--out',
    folder,
  )
  let below
  try {
    const { screens } = JSON.parse(
      readFileSync(path.join(folder, 'report.json'), 'utf8'),
    )
    below = screens.find(({ scrolled }) => scrolled)
  } catch {
    below = undefined
  }
  const result = below?.check?.results[0]
  checkGate(
    'sweep --scroll of /scroll/fixed: the hitSlop of a button below the first screen counts after the scroll',
    swept.exit === 0 && result?.checked >= 2,
    `exit ${swept.exit}; touch targets after the scroll: ${result?.checked ?? 'none'}; findings: ${result?.findings.map(({ message }) => message).join(' ') || 'none'}${below?.error ? `; ${JSON.stringify(below.error)}` : ''}`,
  )
}

/**
 * `check --rules touch-target` on the probe app's `/presses`: iOS gives a
 * tab, a radio button and a `Pressable` with no role the type `other`, so
 * the rule knows them only from the probe's `pressables`. The three of 32 pt
 * are the findings; the 48 pt one and the one with a hitSlop pass. The tree
 * must give the tab with no `clickable`: else the check proves nothing.
 */
function checkPresses() {
  const opened = inExpoGo(
    'open-url',
    `exp://127.0.0.1:${PORT}/--/presses`,
    '--wait-id',
    'large-tab',
  )
  const tree = inExpoGo('ui')
  const tab = flat(tree.data?.nodes ?? []).find(({ id }) => id === 'small-tab')
  const checked = inExpoGo('check', '--rules', 'touch-target')
  const [result] = checked.data?.results ?? []
  const found = (result?.findings ?? []).map(({ element }) => element?.id)
  const warnings = result?.warnings ?? []
  const passed =
    checked.exit === 1 &&
    tab !== undefined &&
    !tab.clickable &&
    found.toSorted().join() === 'small-plain,small-radio,small-tab' &&
    result.checked >= 5 &&
    warnings.length === 0
  if (!passed) keepScreen('presses.png')
  checkGate(
    'check on /presses: the small tab, radio button and Pressable with no role are found, the large ones pass',
    passed,
    `${opened.ok ? '' : `open: ${JSON.stringify(opened.error)}; `}tab ${tab ? `${tab.type}, clickable ${tab.clickable ?? false}` : 'not in the tree'}; probe gives ${tree.data?.probe?.pressables?.length ?? 'no'} pressables; exit ${checked.exit}; ${result?.checked} checked; findings: ${found.join(', ') || 'none'}; warnings: ${warnings.join(' | ') || 'none'}`,
  )
}

/** `check --rules touch-target` on the probe app's `/fields` (`judgeFields`). */
function checkFields() {
  const opened = inExpoGo(
    'open-url',
    `exp://127.0.0.1:${PORT}/--/fields`,
    '--wait-id',
    'bare-field',
  )
  const tree = inExpoGo('ui')
  const checked = inExpoGo('check', '--rules', 'touch-target')
  const { passed, detail } = judgeFields(tree, checked)
  if (!passed) keepScreen('fields.png')
  checkGate(
    'check on /fields: the 24 pt input in no box is found, the two in a box that focuses them pass',
    passed,
    `${opened.ok ? '' : `open: ${JSON.stringify(opened.error)}; `}${detail}`,
  )
}

/**
 * On `/fields`, with the keyboard open: `inset` leaves the keys out, though
 * Emoji and Dictate reach into the bottom inset. A tap on the page then
 * closes the keyboard.
 */
function checkKeyboardInset() {
  const tapped = inExpoGo('tap', '--id', 'bare-field', '--wait-still')
  const keyboard = inExpoGo('insets').data?.keyboard
  const checked = inExpoGo('check', '--rules', 'inset')
  const result = checked.data?.results?.[0]
  const passed = keyboard !== undefined && checked.exit === 0
  if (!passed) keepScreen('keyboard-inset.png')
  checkGate(
    'check --rules inset with the keyboard open: no key is a finding',
    passed,
    `${tapped.ok ? '' : `tap: ${JSON.stringify(tapped.error)}; `}keyboard ${keyboard ? `from y ${keyboard.y}` : 'not shown'}; exit ${checked.exit}; findings: ${result?.findings.map(({ message }) => message).join(' ') || 'none'}`,
  )
  inExpoGo('tap', '--id', 'fields-caption', '--wait-still')
}

/** `check` on the probe app's `/cut-text`, with and without the rule (`judgeCutText`). */
function checkCutText() {
  const opened = inExpoGo(
    'open-url',
    `exp://127.0.0.1:${PORT}/--/cut-text`,
    '--wait-id',
    'menu-icon',
  )
  const tree = inExpoGo('ui')
  const named = inExpoGo('check', '--rules', 'truncated')
  const usual = inExpoGo('check')
  const { passed, detail } = judgeCutText(tree, named, usual)
  if (!passed) keepScreen('cut-text.png')
  checkGate(
    'check on /cut-text: the texts with a "…" are findings with --rules truncated, and a warning by default',
    passed,
    `${opened.ok ? '' : `open: ${JSON.stringify(opened.error)}; `}${detail}`,
  )
}

/** `text-size`: a read, a set to the nearest size of iOS, and the size put back. */
function checkTextSize() {
  const before = loupe('text-size', '--device', udid)
  const set = loupe('text-size', '2', '--device', udid)
  const back = loupe(
    'text-size',
    String(before.data?.scale ?? 1),
    '--device',
    udid,
  )
  checkGate(
    'text-size: a scale of 2 sets accessibility-large, and the size before goes back',
    before.ok &&
      set.data?.setting === 'accessibility-large' &&
      set.data?.before?.setting === before.data?.setting &&
      back.data?.setting === before.data?.setting,
    `before: ${JSON.stringify(before.data ?? before.error)}; set: ${JSON.stringify(set.data ?? set.error)}; back: ${JSON.stringify(back.data ?? back.error)}`,
  )
}

/** `runner stop` and `runner start`, with the state that `devices` shows around them. */
function checkRunner() {
  const shown = () =>
    loupe('devices').data?.devices?.find((device) => device.udid === udid)
      ?.runner
  const before = shown()
  const stopped = loupe('runner', 'stop', '--device', udid)
  const after = shown()
  const again = loupe('runner', 'stop', '--device', udid)
  const started = loupe('runner', 'start', '--device', udid)
  const ready = shown()
  // The steps after this one ask the runner by the port of its record.
  if (existsSync(recordFile)) {
    record = JSON.parse(readFileSync(recordFile, 'utf8'))
  }
  checkGate(
    'runner: stop ends the runner, start starts a new one, and devices shows its state',
    before === 'ready' &&
      stopped.data?.stopped === true &&
      after === undefined &&
      again.data?.stopped === false &&
      started.data?.started === true &&
      started.data?.runner === 'ready' &&
      ready === 'ready',
    `devices before: ${before}; stop: ${JSON.stringify(stopped.data ?? stopped.error)}; devices after: ${after}; stop again: ${JSON.stringify(again.data ?? again.error)}; start: ${JSON.stringify(started.data ?? started.error)}; devices at the end: ${ready}`,
  )
}

/** `check --rules truncated` on the probe app's `/cut-lines` (`judgeCutLines`). */
function checkCutLines() {
  const opened = inExpoGo(
    'open-url',
    `exp://127.0.0.1:${PORT}/--/cut-lines`,
    '--wait-id',
    'whole-line',
  )
  const tree = inExpoGo('ui')
  const named = inExpoGo('check', '--rules', 'truncated')
  const { passed, detail } = judgeCutLines(tree, named)
  if (!passed) keepScreen('cut-lines.png')
  checkGate(
    'check on /cut-lines: the texts that the screen cuts at the top or the bottom of a line and a figure that it breaks are findings with --rules truncated',
    passed,
    `${opened.ok ? '' : `open: ${JSON.stringify(opened.error)}; `}${detail}`,
  )
}

/** `inset` at the end of a page that scrolls (`judgeScrollEnd`). */
function checkScrollEnd() {
  const { passed, detail } = judgeScrollEnd(
    inExpoGo,
    (route) => `exp://127.0.0.1:${PORT}/--/${route}`,
  )
  if (!passed) keepScreen('scroll-end.png')
  checkGate(
    'check on /scroll-end: a button that rests under the bottom bar at the end of the page is a finding there, not before',
    passed,
    detail,
  )
}

function checkExpoReload() {
  const before = appState()
  const reloaded = expoCommand('expo-reload')
  inExpoGo('wait', '--id', 'run')
  const after = appState()
  checkShown(
    'expo-reload: the probe app starts again on the same route',
    reloaded.ok &&
      reloaded.data.route === '/appstate' &&
      reloaded.data.warnings.length === 0 &&
      before.run !== undefined &&
      after.run !== undefined &&
      after.run !== before.run,
    reloaded.ok
      ? `after ${reloaded.data.ms} ms; ${opensOf(reloaded)}; ${before.run} → ${after.run}`
      : JSON.stringify(reloaded.error),
    'expo-reload.png',
  )
}

/** The failed checks of the gate parts: the script fails at its end. */
const gateFailures = []

/** The probe's safe area in each orientation, from `checkProbeInsets`. */
const probeSafeAreas = {}

/**
 * Why the defect of a pattern can't show on this device, or undefined. An
 * iPhone in landscape has no top inset, and the same inset on both sides
 * (CI run 46291294494): the sheet defect needs a top inset, and the sides
 * defect a cutout on one side only.
 */
function blindOnDevice(pattern, orientation) {
  const area = probeSafeAreas[orientation]
  if (!area) return undefined
  if (pattern === 'sheet' && area.top === 0) {
    return `the screen has no top inset in ${orientation}`
  }
  if (pattern === 'sides' && Math.abs(area.left - area.right) < 0.01) {
    return `both side insets are ${area.left} pt in ${orientation}, so RTL's swap moves nothing`
  }
  return undefined
}

/**
 * A check that doesn't stop the script, so that one run shows each screen
 * of the gate, and gets past a step that iOS can make fail now and then.
 * The script fails at its end when one failed.
 */
function checkGate(what, passed, detail = '') {
  console.log(
    `${passed ? 'ok  ' : 'FAIL'} ${what}${detail ? `: ${detail}` : ''}`,
  )
  if (!passed) gateFailures.push(what)
}

function patternLink(pattern, variant) {
  return `exp://127.0.0.1:${PORT}/--/${pattern}/${variant}`
}

/** Opens a pattern screen, and waits for its caption. */
function openPattern(pattern, variant) {
  return inExpoGo(
    'open-url',
    patternLink(pattern, variant),
    '--wait-text',
    `${pattern} · ${variant}`,
  )
}

/** The report.json of a sweep, or undefined. */
function readReport(folder) {
  try {
    return JSON.parse(readFileSync(path.join(folder, 'report.json'), 'utf8'))
  } catch {
    return undefined
  }
}

/** The rules that failed, each with its findings, for the log. */
function failedOf(screenCheck) {
  const failed = (screenCheck?.results ?? []).filter(({ passed }) => !passed)
  return {
    rules: failed.map(({ rule }) => rule),
    detail:
      failed
        .map(
          ({ rule, findings }) =>
            `${rule} (${findings.map(({ message }) => message).join(' | ')})`,
        )
        .join('; ') || 'each rule passed',
  }
}

/**
 * One screen of the gate: a fixed twin passes every rule, and a defect
 * fails `rule`. A defect that can't show on this device (`blind` says
 * why) is a note when it passes.
 */
function checkGateScreen(name, variant, rule, { failed, error }, blind) {
  if (error) {
    checkGate(`gate: ${name}`, false, error)
  } else if (variant === 'fixed' || !rule) {
    checkGate(
      `gate: ${name} passes every rule`,
      failed.rules.length === 0,
      failed.detail,
    )
  } else if (!failed.rules.includes(rule) && blind) {
    console.log(
      `note: gate: ${name} doesn't fail ${rule}: ${blind} (${failed.detail})`,
    )
  } else {
    checkGate(
      `gate: ${name} fails ${rule}`,
      failed.rules.includes(rule),
      failed.detail,
    )
  }
}

/**
 * The LTR part of the gate: one `sweep` of each pattern but `mirrored`,
 * both variants, in portrait and landscape-left.
 */
function checkGateSweep() {
  const folder = path.join(out, 'gate')
  const links = Object.keys(GATE_RULES).flatMap((pattern) =>
    VARIANTS.map((variant) => patternLink(pattern, variant)),
  )
  const swept = inExpoGo(
    'sweep',
    ...links.flatMap((link) => ['--url', link]),
    '--orientation',
    'portrait,landscape-left',
    '--out',
    folder,
  )
  const report = readReport(folder)
  const screens = report?.screens ?? []
  checkShown(
    `gate: sweep of ${links.length} links in 2 orientations`,
    swept.exit === 1 && screens.length === links.length * 2,
    `exit ${swept.exit}; ${screens.length} screens${swept.ok ? '' : `; ${JSON.stringify(swept.error)}`}`,
    'gate.png',
  )
  const orientations = Object.fromEntries(
    report.variants.map(({ name, orientation }) => [name, orientation]),
  )
  for (const screen of screens) {
    const [pattern, variant] = screen.url.split('/--/')[1].split('/')
    const orientation = orientations[screen.variant]
    checkGateScreen(
      `${pattern}/${variant} in ${orientation}`,
      variant,
      GATE_RULES[pattern],
      { failed: failedOf(screen.check), error: screen.error?.code },
      blindOnDevice(pattern, orientation),
    )
  }
}

/**
 * Saves `ui --out` of each screen of the RTL part, in LTR, for `check
 * --mirror-of`. Gives each file by `<pattern>/<variant> <orientation>`.
 */
function saveLtrScreens() {
  const files = {}
  for (const [orientation, pattern] of MIRROR_SCREENS) {
    inExpoGo('rotate', orientation)
    for (const variant of VARIANTS) {
      const name = `${pattern}/${variant} ${orientation}`
      const file = path.join(
        out,
        `ltr-${pattern}-${variant}-${orientation}.json`,
      )
      const opened = openPattern(pattern, variant)
      const screen = inExpoGo('ui', '--out', file)
      const probe = screen.data?.probe
      const saved =
        opened.ok &&
        probe?.route === `/${pattern}/${variant}` &&
        probe.direction === 'ltr' &&
        screen.data.orientation === orientation &&
        existsSync(file)
      checkGate(
        `gate: ${name} saved in LTR`,
        saved,
        screen.ok
          ? `${probe?.route} ${probe?.direction} ${screen.data.orientation}`
          : JSON.stringify(screen.error ?? opened.error),
      )
      if (saved) files[name] = file
    }
  }
  inExpoGo('rotate', 'portrait')
  return files
}

/**
 * The RTL part of the gate. `expo-rtl on` writes forcesRTL in the probe
 * app's app.json and opens the app again in RTL. Then `check --mirror-of`
 * on each screen against its LTR file. At the end, also after a failure,
 * `expo-rtl off` must put app.json back byte for byte, delete the record,
 * and show the app in LTR.
 */
function checkGateRtl(files) {
  const appJsonFile = path.join(PROBE_APP, 'app.json')
  const record = path.join(PROBE_APP, '.expo', 'loupe-rtl.json')
  const appJson = readFileSync(appJsonFile, 'utf8')
  const [, firstPattern] = MIRROR_SCREENS[0]
  const route = `/${firstPattern}/defect`
  try {
    const on = expoCommand('expo-rtl', 'on', '--route', route)
    checkShown(
      'expo-rtl on: the probe app in RTL',
      on.ok &&
        on.data.changed &&
        on.data.direction === 'rtl' &&
        on.data.route === route &&
        on.data.warnings.length === 0 &&
        existsSync(record),
      on.ok
        ? `after ${on.data.ms} ms; ${opensOf(on)}`
        : JSON.stringify(on.error),
      'expo-rtl-on.png',
    )
    for (const [orientation, pattern] of MIRROR_SCREENS) {
      inExpoGo('rotate', orientation)
      for (const variant of VARIANTS) {
        const name = `${pattern}/${variant} in ${orientation}, RTL`
        const file = files[`${pattern}/${variant} ${orientation}`]
        if (!file) {
          checkGate(`gate: ${name}`, false, 'no LTR screen to compare')
          continue
        }
        openPattern(pattern, variant)
        const checked = inExpoGo('check', '--mirror-of', file)
        checkGateScreen(
          name,
          variant,
          'mirrored',
          {
            failed: failedOf(checked.data),
            error: checked.ok ? undefined : JSON.stringify(checked.error),
          },
          blindOnDevice(pattern, orientation),
        )
      }
    }
    inExpoGo('rotate', 'portrait')
  } finally {
    const off = expoCommand('expo-rtl', 'off')
    checkShown(
      'expo-rtl off: app.json as before, no record, and the probe app in LTR',
      off.ok &&
        off.data.changed &&
        off.data.direction === 'ltr' &&
        off.data.warnings.length === 0 &&
        readFileSync(appJsonFile, 'utf8') === appJson &&
        !existsSync(record),
      off.ok
        ? `after ${off.data.ms} ms; ${opensOf(off)}`
        : JSON.stringify(off.error),
      'expo-rtl-off.png',
    )
  }
}

/**
 * `sweep --direction ltr,rtl` on the centred pattern in portrait: 4 screens
 * with no error in 2 variants, one per direction. At the end app.json is
 * as before, byte for byte, with no record, and the probe app shows LTR.
 */
function checkSweepDirection() {
  const folder = path.join(out, 'sweep-direction')
  const appJsonFile = path.join(PROBE_APP, 'app.json')
  const record = path.join(PROBE_APP, '.expo', 'loupe-rtl.json')
  const appJson = readFileSync(appJsonFile, 'utf8')
  const swept = inExpoGo(
    'sweep',
    '--url',
    patternLink('centred', 'defect'),
    '--url',
    patternLink('centred', 'fixed'),
    '--direction',
    'ltr,rtl',
    '--port',
    String(PORT),
    '--out',
    folder,
  )
  const report = readReport(folder)
  const screens = report?.screens ?? []
  const after = inExpoGo('ui').data?.probe
  const passed =
    report !== undefined &&
    screens.length === 4 &&
    screens.every(({ error }) => !error) &&
    report.variants.map(({ direction }) => direction).join() === 'ltr,rtl' &&
    report.warnings.length === 0 &&
    readFileSync(appJsonFile, 'utf8') === appJson &&
    !existsSync(record) &&
    after?.direction === 'ltr'
  if (!passed) keepScreen('sweep-direction.png')
  checkGate(
    'sweep --direction ltr,rtl: each screen in both directions, then app.json back',
    passed,
    report
      ? `${screens.map(({ number, variant, error, passed: ok, ms }) => `${number} ${variant} ${error?.code ?? (ok ? 'passed' : 'failed')} ${ms} ms`).join(', ')}; ${report.warnings.join('; ') || 'no warning'}; then ${after?.direction ?? 'no probe'}`
      : JSON.stringify(swept.error),
  )
}

/**
 * `sweep --reload-every 2` on 3 links: loupe stops Expo Go before the
 * third link and opens it cold; no screen has an error.
 */
function checkSweepReload() {
  const folder = path.join(out, 'sweep-reload')
  const swept = inExpoGo(
    'sweep',
    '--url',
    patternLink('centred', 'defect'),
    '--url',
    patternLink('centred', 'fixed'),
    '--url',
    patternLink('centred', 'defect'),
    '--reload-every',
    '2',
    '--out',
    folder,
  )
  const report = readReport(folder)
  const screens = report?.screens ?? []
  const passed =
    screens.length === 3 &&
    screens.map(({ reloaded }) => reloaded).join() === 'false,false,true' &&
    screens.every(({ error }) => !error) &&
    report.warnings.length === 0
  if (!passed) keepScreen('sweep-reload.png')
  checkGate(
    'sweep --reload-every 2: link 3 after a restart, with no error',
    passed,
    report
      ? screens
          .map(
            ({ number, reloaded, passed: ok, error, ms }) =>
              `${number}${reloaded ? ' restarted' : ''} ${error?.code ?? (ok ? 'passed' : 'failed')} ${ms} ms`,
          )
          .join(', ')
      : JSON.stringify(swept.error),
  )
}

/** The status lines of the probe app on /sheets. */
function sheetStatus() {
  const read = inExpoGo('ui')
  const nodes = read.ok ? flat(read.data.nodes) : []
  const text = (id) => nodes.find((node) => node.id === id)?.text
  return { share: text('share'), alert: text('alert') }
}

/** `layer/way label` of each layer that `dismiss` closed. */
const closedOf = (result) =>
  (result.data?.closed ?? [])
    .map(
      ({ layer, way, label }) => `${layer}/${way}${label ? ` ${label}` : ''}`,
    )
    .join(', ')

/**
 * `dismiss` in the probe app on /sheets: the app's alert by its Cancel,
 * the share sheet, and the keyboard, which iOS can't hide with a key, as
 * `next`.
 */
function checkSheets() {
  inExpoGo(
    'open-url',
    `exp://127.0.0.1:${PORT}/--/sheets`,
    '--wait-text',
    'backs 0',
  )
  inExpoGo('tap', '--id', 'open-alert', '--wait-text', 'Probe alert')
  const alertClosed = inExpoGo('dismiss')
  const afterAlert = sheetStatus()
  checkGate(
    "dismiss closes the app's alert with its Cancel",
    closedOf(alertClosed) === 'app-dialog/tap-button Cancel' &&
      afterAlert.alert === 'alert cancel',
    `${closedOf(alertClosed) || JSON.stringify(alertClosed.error)}; ${afterAlert.alert}`,
  )

  inExpoGo('tap', '--id', 'open-share')
  const sheet = inExpoGo(
    'wait',
    '--id',
    'header.closeButton',
    '--timeout',
    '15000',
  )
  const shareClosed = inExpoGo('dismiss')
  const afterShare = sheetStatus()
  if (!shareClosed.ok) keepScreen('share-sheet.png')
  checkGate(
    'dismiss closes the share sheet over the probe app',
    sheet.ok &&
      shareClosed.data?.closed[0]?.layer === 'share-sheet' &&
      afterShare.share === 'share dismissedAction',
    `${closedOf(shareClosed) || JSON.stringify(shareClosed.error ?? sheet.error)}; ${afterShare.share}`,
  )

  inExpoGo('tap', '--id', 'field')
  const keyboard = inExpoGo('dismiss')
  checkGate(
    'dismiss leaves the keyboard, and names it as next',
    keyboard.ok &&
      keyboard.data.closed.length === 0 &&
      keyboard.data.next === 'keyboard',
    keyboard.ok
      ? `next ${keyboard.data.next}; ${(keyboard.data.warnings ?? []).join('; ')}`
      : JSON.stringify(keyboard.error),
  )
  inExpoGo('open-url', `exp://127.0.0.1:${PORT}/--/`)
}

/**
 * `loupe mcp` as an MCP client starts it, with the state folder of this
 * run, so the server takes the runner that the CLI started. In both
 * protocol versions: the tools with object output schemas, the
 * instructions, the skill, and the simulator ready in `devices`. Then in
 * 2025-11-25: `screenshot` gives its PNG as an image block; a `sweep` of
 * the centred pattern sends a progress note after each screen and gives
 * its contact sheets as images; `ui` with `out` writes the tree; a `wait`
 * that runs out is a tool error with its code; and a `sweep` that the
 * client cancels after its first note turns the simulator back to
 * portrait, with no report.
 */
async function checkMcp() {
  const clients = []
  const onSimulator = { device: udid, app: EXPO_GO_IOS }
  try {
    for (const protocol of ['2025-11-25', '2026-07-28']) {
      const client = await connectMcp(
        BIN,
        path.join(out, `mcp-${protocol}.stderr.txt`),
        protocol === '2026-07-28' ? protocol : undefined,
        { LOUPE_STATE_DIR: state },
      )
      clients.push(client)
      const { tools } = await client.listTools()
      const skills = await new SkillsClient(client).list()
      const devices = await client.callTool({ name: 'devices', arguments: {} })
      const names = tools.map((tool) => tool.name)
      const simulator = (devices.structuredContent?.devices ?? []).find(
        (device) => device.udid === udid,
      )
      checkGate(
        `mcp ${protocol}: the tools with their schemas, the instructions, the skill, and the simulator`,
        client.getNegotiatedProtocolVersion() === protocol &&
          ['check', 'screenshot', 'sweep'].every((name) =>
            names.includes(name),
          ) &&
          tools.every((tool) => tool.outputSchema?.type === 'object') &&
          (client.getInstructions() ?? '').includes(
            'Ask the user before you start an emulator',
          ) &&
          skills.skills.map((skill) => skill.frontmatter.name).join() ===
            'loupe' &&
          simulator?.state === 'ready',
        `${tools.length} tools; the simulator ${simulator?.state ?? 'not listed'}`,
      )
    }
    const [client] = clients
    const long = { timeout: 600_000, resetTimeoutOnProgress: true }

    const file = path.join(out, 'mcp-screenshot.png')
    const shot = await client.callTool(
      {
        name: 'screenshot',
        arguments: { out: file, scale: 0.5, ...onSimulator },
      },
      long,
    )
    const image = shot.content.find((block) => block.type === 'image')
    checkGate(
      'mcp screenshot: the result holds the PNG file as an image block',
      !shot.isError &&
        image !== undefined &&
        existsSync(file) &&
        Buffer.from(image.data, 'base64').equals(readFileSync(file)),
      existsSync(file)
        ? `${pngSize(file).width} px wide`
        : JSON.stringify(firstJson(shot)),
    )

    const updates = []
    const swept = await client.callTool(
      {
        name: 'sweep',
        arguments: {
          url: [
            patternLink('centred', 'defect'),
            patternLink('centred', 'fixed'),
          ],
          orientation: 'portrait,landscape-left',
          out: path.join(out, 'mcp-sweep'),
          ...onSimulator,
        },
      },
      { ...long, onprogress: (update) => updates.push(update) },
    )
    const failed = swept.structuredContent?.failures ?? []
    const sheets = (swept.structuredContent?.variants ?? []).map(
      ({ sheet }) => sheet,
    )
    const images = swept.content.filter((block) => block.type === 'image')
    checkGate(
      'mcp sweep: 4 screens, the defect found, the contact sheets as images, and a note after each screen',
      !swept.isError &&
        swept.structuredContent?.screens === 4 &&
        failed.length > 0 &&
        failed.every(
          ({ number, error, findings }) =>
            number === 1 && !error && findings.length > 0,
        ) &&
        images.length === sheets.length &&
        images.every((block, index) =>
          Buffer.from(block.data, 'base64').equals(readFileSync(sheets[index])),
        ) &&
        updates.length === 4 &&
        updates.every(
          (update, index) =>
            update.progress === index + 1 && update.total === 4,
        ),
      swept.isError
        ? JSON.stringify(firstJson(swept))
        : `${failed.length} failed; ${images.length} images; ${updates.map((update) => update.message).join('; ') || 'no notes'}`,
    )

    const kept = path.join(out, 'mcp-ui.json')
    const read = await client.callTool({
      name: 'ui',
      arguments: { out: kept, ...onSimulator },
    })
    let saved
    try {
      saved = JSON.parse(readFileSync(kept, 'utf8'))
    } catch {
      saved = undefined
    }
    checkGate(
      'mcp ui with out: the tree in the file, for check --mirror-of',
      !read.isError &&
        read.structuredContent?.file === kept &&
        saved?.nodes?.length > 0,
      saved
        ? `${saved.nodes.length} top nodes`
        : JSON.stringify(firstJson(read)),
    )

    const missing = await client.callTool({
      name: 'wait',
      arguments: {
        text: 'loupe smoke: no such text',
        timeout: 1000,
        ...onSimulator,
      },
    })
    const code = firstJson(missing)?.error?.code
    checkGate(
      'mcp wait: a wait that runs out is a tool error with its code',
      missing.isError === true && code === 'timeout',
      code,
    )

    const folder = path.join(out, 'mcp-cancel')
    const controller = new AbortController()
    let noted = () => {}
    const firstNote = new Promise((resolve) => (noted = resolve))
    const cancelled = client
      .callTool(
        {
          name: 'sweep',
          arguments: {
            url: [
              patternLink('centred', 'defect'),
              patternLink('centred', 'fixed'),
              patternLink('centred', 'defect'),
            ],
            orientation: 'landscape-left',
            out: folder,
            ...onSimulator,
          },
        },
        { ...long, signal: controller.signal, onprogress: () => noted() },
      )
      .then(
        () => 'answered',
        () => 'rejected',
      )
    // A sweep that ends with no note must not leave the run waiting.
    await Promise.race([firstNote, cancelled])
    controller.abort()
    const outcome = await cancelled
    // The server runs one call at a time, so this call waits until the
    // cancelled sweep has put the look back. The iOS sweep puts back the
    // device orientation, so the runner reads that.
    await client.callTool({ name: 'devices', arguments: {} }, long)
    const { orientation } = await ask(record.port, {
      id: 1,
      cmd: 'orientation',
      token: record.token,
    })
    const passed =
      outcome === 'rejected' &&
      orientation === 'portrait' &&
      !existsSync(path.join(folder, 'report.json'))
    if (!passed) keepScreen('mcp-cancel.png')
    checkGate(
      'mcp sweep, cancelled after its first screen: the simulator in portrait again, with no report',
      passed,
      `the device in ${orientation}; the call ${outcome}`,
    )
  } catch (error) {
    keepScreen('mcp-error.png')
    checkGate('mcp', false, error instanceof Error ? error.message : error)
  } finally {
    for (const client of clients) await client.close().catch(() => undefined)
  }
}

// The package of a release has the runner here.
const packaged = path.resolve('packages/loupe', RUNNER_DIR)
rmSync(packaged, { recursive: true, force: true })
mkdirSync(path.dirname(packaged), { recursive: true })
spawnSync('cp', ['-R', path.resolve(values.runner), packaged])

const { udid, runtime } = iosSimulator({
  name: SIMULATOR,
  device: values.device,
  version: values.ios,
  udid: values.udid,
})
const recordFile = path.join(state, `runner-${udid}.json`)

let record
/**
 * A yes to the question of iOS for the location, on the page of
 * `checkPermissionAlert`. The alert isn't in Safari's tree, so `ui` must name
 * it in a warning, and `check` must give no verdict. A swipe through Safari
 * would refuse the permission, so it must fail. Then Safari asks for the site
 * in an alert of its own. A position that doesn't come (code 2 or 3) also
 * proves the permission; code 1 is a refusal.
 */
async function checkPermissionYes(url) {
  const inSafari = (...args) =>
    loupe(...args, '--device', udid, '--app', SAFARI)
  const position = ['simctl', 'location', udid, 'set', '37.33,-122.03']
  spawnSync('xcrun', position, { timeout: 60_000 })
  inSafari('open-url', url)
  let warning
  for (let attempt = 0; attempt < 10 && !warning; attempt += 1) {
    const { data } = inSafari('ui')
    warning = data?.warnings?.find((line) => /alert of iOS/.test(line))
    if (!warning) await sleep(2000)
  }
  const checked = inSafari('check')
  const swiped = inSafari('swipe', '200', '600', '200', '400')
  const allowed = inSafari('tap', '--label', 'Allow While Using App')
  const tries = []
  let answer
  for (let attempt = 0; attempt < 10 && !answer; attempt += 1) {
    const { data } = inSafari('ui')
    const nodes = flat(data?.nodes ?? [])
    answer = nodes.find((node) =>
      /^(allowed|refused \d)$/.test(node.text ?? ''),
    )
    if (answer) break
    if (nodes.some(({ type }) => type === 'alert')) {
      const site = inSafari('tap', '--label', 'Allow')
      tries.push(site.ok ? 'tapped Allow' : site.error.code)
    } else tries.push('no alert')
    await sleep(1000)
  }
  const passed =
    warning !== undefined &&
    checked.error?.code === 'app_not_in_front' &&
    swiped.error?.code === 'app_not_in_front' &&
    allowed.ok &&
    answer !== undefined &&
    answer.text !== 'refused 1'
  if (!passed) keepScreen('permission-alert-yes.png')
  checkGate(
    'tap answers yes to the permission alert of iOS, and check and swipe refuse under it',
    passed,
    `ui: ${warning ?? 'no warning'}; check ${checked.ok ? 'ran' : checked.error.code}; swipe ${swiped.ok ? 'ran' : swiped.error.code}; tap ${allowed.ok ? 'ran' : JSON.stringify(allowed.error)}; ${tries.join(', ')}; the page says ${answer?.text ?? 'nothing'}`,
  )
}

/**
 * `dismiss` of an iOS permission alert: a page on this Mac asks for
 * the location as it loads, so iOS asks whether Safari may use it. That
 * alert can come on Springboard or in Safari; `dismiss` must close it with
 * a button that refuses, then find nothing open. A gate: each read stays in
 * the output to learn from. Before it, `checkPermissionYes` on the same page.
 */
async function checkPermissionAlert() {
  const page =
    '<!doctype html><meta name="viewport" content="width=device-width"><title>location</title><p id="state">asking</p><script>navigator.geolocation.getCurrentPosition(() => { document.getElementById("state").textContent = "allowed" }, (error) => { document.getElementById("state").textContent = "refused " + error.code })</script>'
  const server = createServer((request, response) => {
    response.writeHead(200, { 'content-type': 'text/html' })
    response.end(page)
  })
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  const { port } = server.address()
  try {
    // So that iOS asks again, as on a new simulator.
    const askAgain = ['simctl', 'privacy', udid, 'reset', 'location', SAFARI]
    spawnSync('xcrun', askAgain)
    await checkPermissionYes(`http://localhost:${port}/yes`)
    spawnSync('xcrun', askAgain)
    // The rest in landscape, where iOS gives the alert in portrait.
    const turned = loupe(
      'rotate',
      'landscape-left',
      '--device',
      udid,
      '--app',
      SAFARI,
    )
    const opened = loupe(
      'open-url',
      `http://localhost:${port}/`,
      '--device',
      udid,
      '--app',
      SAFARI,
    )
    // In run 47521755049 the first `dismiss` gave `timeout` (the alert still
    // showed 5 s after the tap on Don't Allow), and the second closed it.
    const tries = []
    let closed
    for (let attempt = 0; attempt < 10 && !closed; attempt += 1) {
      const dismissed = loupe('dismiss', '--device', udid, '--app', SAFARI)
      const [layer] = dismissed.ok ? dismissed.data.closed : []
      tries.push(
        dismissed.ok
          ? layer
            ? `${layer.layer} "${layer.label}"`
            : 'nothing open'
          : dismissed.error.code,
      )
      if (layer) closed = layer
      else if (dismissed.ok) await sleep(2000)
    }
    if (!closed) keepScreen('permission-alert-missing.png')
    const clear = loupe('dismiss', '--device', udid, '--app', SAFARI)
    checkGate(
      'dismiss closes the permission alert of a page that asks for the location in landscape, then finds nothing open',
      turned.ok &&
        opened.ok &&
        (closed?.layer === 'system-alert' || closed?.layer === 'app-dialog') &&
        /Allow|Cancel|Not Now/.test(closed?.label ?? '') &&
        clear.ok &&
        clear.data.closed.length === 0 &&
        clear.data.next === undefined,
      opened.ok
        ? `rotate ${turned.ok ? 'ran' : turned.error.code}; dismiss gave: ${tries.join('; ')}; then ${clear.ok ? JSON.stringify(clear.data) : JSON.stringify(clear.error)}`
        : JSON.stringify(opened.error),
    )
  } finally {
    loupe('rotate', 'portrait', '--device', udid, '--app', SAFARI)
    server.close()
  }
}

/**
 * Starts the runner, so its start takes no time from the limits of the first
 * checks. The `system` part checks a start with no command for it.
 */
function startRunner() {
  const started = loupe('runner', 'start', '--device', udid)
  check(
    'runner start starts the runner',
    started.ok && started.data.runner === 'ready',
    JSON.stringify(started.data ?? started.error),
  )
  record = JSON.parse(readFileSync(recordFile, 'utf8'))
}

/** The home screen, Safari and Settings, with no probe and no Expo Go. */
async function checkSystem() {
  const devices = loupe('devices')
  const listed = devices.data?.devices.find((device) => device.udid === udid)
  check(
    'devices lists the simulator as ready',
    devices.ok && listed?.state === 'ready' && listed.platform === 'ios',
    JSON.stringify(listed),
  )

  const noApp = loupe(
    'screenshot',
    path.join(out, 'no-app.png'),
    '--device',
    udid,
  )
  check(
    'a screenshot with no app gives invalid_input, and starts no runner',
    noApp.ok === false &&
      noApp.error.code === 'invalid_input' &&
      !existsSync(recordFile),
    noApp.error?.code,
  )

  const portraitFile = path.join(out, 'portrait.png')
  const first = loupe(
    'screenshot',
    portraitFile,
    '--device',
    udid,
    '--app',
    HOME,
  )
  check(
    'the first screenshot starts the runner, and gives the start time',
    first.ok &&
      typeof first.data.runnerStartMs === 'number' &&
      first.data.runnerStartMs > 0 &&
      first.data.runnerStartMs <= first.ms,
    first.ok
      ? `${first.ms} ms, runnerStartMs ${first.data.runnerStartMs}`
      : JSON.stringify(first.error),
  )
  const { data: portrait } = first
  check(
    'the screen is in portrait, with its size in pt',
    portrait.orientation === 'portrait' &&
      portrait.scale > 1 &&
      Math.abs(portrait.size.width * portrait.scale - portrait.pixels.width) <
        1 &&
      portrait.pixels.height > portrait.pixels.width,
    `${portrait.size.width} × ${portrait.size.height} pt, ${portrait.pixels.width} × ${portrait.pixels.height} px, scale ${portrait.scale}`,
  )
  check(
    'the PNG file has the size of the screen',
    sameSize(pngSize(portraitFile), portrait.pixels),
  )

  record = JSON.parse(readFileSync(recordFile, 'utf8'))
  check(
    'the record has the port and the token, and only the user reads it',
    record.port > 0 &&
      /^[0-9a-f]{32}$/.test(record.token) &&
      (statSync(recordFile).mode & 0o077) === 0,
    `port ${record.port}, pid ${record.pid}, loupe ${record.version}`,
  )

  const second = loupe(
    'screenshot',
    path.join(out, 'again.png'),
    '--device',
    udid,
    '--app',
    HOME,
  )
  const after = JSON.parse(readFileSync(recordFile, 'utf8'))
  check(
    'the second screenshot uses the same runner, with no start time',
    second.ok &&
      after.pid === record.pid &&
      after.port === record.port &&
      !('runnerStartMs' in second.data),
    `${second.ms} ms (the first: ${first.ms} ms)`,
  )

  const homeUi = loupe('ui', '--device', udid, '--app', HOME)
  const icons = homeUi.ok
    ? flat(homeUi.data.nodes).filter((node) => node.type === 'icon')
    : []
  check(
    'ui reads the home screen, with its icons, in pt',
    homeUi.ok &&
      homeUi.data.orientation === 'portrait' &&
      homeUi.data.app === HOME &&
      homeUi.data.nodes[0]?.frame.width === portrait.size.width &&
      icons.length > 0,
    homeUi.ok
      ? `${flat(homeUi.data.nodes).length} nodes, ${icons.length} icons, ${homeUi.ms} ms`
      : JSON.stringify(homeUi.error),
  )
  const homeInsets = loupe('insets', '--device', udid, '--app', HOME)
  check(
    'insets gives unsupported for a screen with no probe',
    homeInsets.ok === false && homeInsets.error.code === 'unsupported',
    homeInsets.error?.code,
  )

  const noToken = await ask(record.port, { id: 1, cmd: 'ping' })
  const wrongToken = await ask(record.port, { id: 1, cmd: 'ping', token: 'x' })
  check(
    'the runner takes no request with no token, or with a wrong one',
    noToken.ok === false && wrongToken.ok === false,
    noToken.error,
  )

  const turned = await ask(record.port, {
    id: 1,
    cmd: 'orientation',
    set: 'landscapeLeft',
    token: record.token,
  })
  await sleep(2000)
  const homeFile = path.join(out, 'home-turned.png')
  const home = loupe('screenshot', homeFile, '--device', udid, '--app', HOME)
  check(
    'the home screen stays in portrait on a turned device',
    home.ok &&
      turned.orientation === 'landscapeLeft' &&
      home.data.orientation === 'portrait' &&
      sameSize(home.data.pixels, portrait.pixels) &&
      sameSize(pngSize(homeFile), portrait.pixels),
    home.ok
      ? `${home.data.orientation}, ${home.data.pixels.width} × ${home.data.pixels.height} px`
      : JSON.stringify(home.error),
  )

  spawnSync('xcrun', ['simctl', 'launch', udid, SAFARI])
  const inFront = await untilInFront(record, SAFARI)
  check('Safari comes to the front', inFront, `${SAFARI}`)
  await sleep(2000)
  const landscapeFile = path.join(out, 'landscape-left.png')
  const {
    ok,
    data: landscape,
    error,
  } = loupe('screenshot', landscapeFile, '--device', udid, '--app', SAFARI)
  check(
    'a screenshot of an app in landscape is upright',
    ok &&
      landscape.orientation === 'landscape-left' &&
      landscape.pixels.width === portrait.pixels.height &&
      landscape.pixels.height === portrait.pixels.width &&
      sameSize(pngSize(landscapeFile), landscape.pixels),
    ok
      ? `${landscape.pixels.width} × ${landscape.pixels.height} px`
      : JSON.stringify(error),
  )
  const safariUi = loupe('ui', '--device', udid, '--app', SAFARI)
  check(
    'ui reads Safari in landscape, with frames of the turned screen',
    safariUi.ok &&
      safariUi.data.orientation === 'landscape-left' &&
      safariUi.data.nodes[0]?.frame.width === landscape.size.width &&
      safariUi.data.nodes[0]?.frame.height === landscape.size.height,
    safariUi.ok
      ? `${flat(safariUi.data.nodes).length} nodes, the first window ${safariUi.data.nodes[0]?.frame.width} × ${safariUi.data.nodes[0]?.frame.height} pt`
      : JSON.stringify(safariUi.error),
  )

  // The tap brings up the keyboard, so its log starts here.
  const keyboardFrom = Date.now()
  const address = loupe(
    'tap',
    '--label',
    'Address',
    '--device',
    udid,
    '--app',
    SAFARI,
  )
  let editing = loupe('ui', '--device', udid, '--app', SAFARI)
  // The intro of Safari Suggestions ("Safari search now shows personalized
  // suggestions…") can still come over the field, if Safari stops reading
  // SAFARI_INTRO_SHOWN. Its Continue closes it, and the address needs a tap
  // again. The note says that the key didn't work. The keyboard's
  // slide-to-type intro has a Continue too, in the keyboard's window: in
  // the 4 runs whose artifact shows it (47521755049 among them), that was
  // the Continue found here. The smoke leaves the intro, so the keyboard's
  // note before `type` shows it.
  const popover =
    editing.ok &&
    editing.data.nodes
      .filter((window) => !flat([window]).some(isKeyboardIntro))
      .some((window) =>
        flat([window]).some(
          (node) => node.type === 'button' && node.label === 'Continue',
        ),
      )
  if (popover) {
    loupe('tap', '--label', 'Continue', '--device', udid, '--app', SAFARI)
    loupe('tap', '--label', 'Address', '--device', udid, '--app', SAFARI)
    editing = loupe('ui', '--device', udid, '--app', SAFARI)
    console.log(
      `note: Safari's first-time popover showed, though ${SAFARI_INTRO_SHOWN} is set; loupe closed it`,
    )
  }
  const field = editing.ok
    ? flat(editing.data.nodes).find(
        (node) => node.type === 'textField' && node.label === 'Address',
      )
    : undefined
  check(
    "tap by label in landscape puts Safari's address in edit mode",
    address.ok &&
      address.data.orientation === 'landscape-left' &&
      address.data.points[0].x > portrait.size.width &&
      field !== undefined,
    address.ok
      ? `at (${Math.round(address.data.points[0].x)}, ${address.data.points[0].y}) pt; the address is ${field ? 'a text field' : 'still a button'}`
      : JSON.stringify(address.error),
  )
  /** What Safari's address field holds now. */
  const addressOf = (read) =>
    read.ok
      ? flat(read.data.nodes).find(
          (node) => node.type === 'textField' && node.label === 'Address',
        )?.text
      : undefined
  const addressText = () =>
    addressOf(loupe('ui', '--device', udid, '--app', SAFARI))
  // The checks compare with the text that the field held before `type`, and
  // the detail gives it. After Safari's intro, the field held " hello" (runs
  // 46650394364 and 46693630424), and nothing showed whether the space came
  // before `type` or from it.
  let beforeType = field?.text ?? ''
  // In the 4 runs where `type` lost its keys (47186932687 attempt 1,
  // 47509592366, 47558397195, 47560206747), the keyboard showed only its
  // keys: no slide-to-type intro and no suggestion bar. In each of the 30
  // runs that passed, it showed the intro. The note gives the state of each
  // run, and the screenshots go into the artifact of a failed run.
  const introBefore =
    editing.ok && flat(editing.data.nodes).some(isKeyboardIntro)
  if (editing.ok) {
    console.log(
      `note: the keyboard before type: ${keyboardState(editing.data.nodes)}`,
    )
  }
  keepScreen('type-before.png')
  const typeHello = () =>
    loupe('type', 'hello', '--device', udid, '--app', SAFARI)
  const lostKeys = (result) => !result.ok && result.error?.code === 'timeout'
  const afterRecovery = (name) => (name ? `, after ${name}` : '')
  // When XCUITest loses the keys of a `type`, loupe gives `timeout`. A tap
  // on the field and a second `type` lost them too (runs 47558397195 and
  // 47560206747): the field kept its focus, and the keyboard its state.
  // Safari's trip to the background and back kept that keyboard too, with
  // no intro, and lost the keys again; a new start of Safari gave a new
  // keyboard, with the intro, and the keys came (run 48590071208). So the
  // smoke starts Safari again, taps the field, and types once more. The
  // note names the recovery, and so does the detail.
  const recoveries = [
    {
      name: 'a new start of Safari',
      recover: async () => {
        spawnSync('xcrun', ['simctl', 'terminate', udid, SAFARI])
        spawnSync('xcrun', ['simctl', 'launch', udid, SAFARI])
        await untilInFront(record, SAFARI)
        // On a busy Mac, Safari was in front for 2 s with no address in its
        // tree yet, so the tap found nothing (run 52848558883).
        loupe(
          'wait',
          '--label',
          'Address',
          '--timeout',
          '30000',
          '--device',
          udid,
          '--app',
          SAFARI,
        )
      },
    },
  ]
  let typed = typeHello()
  let recovered
  for (const [index, { name, recover }] of recoveries.entries()) {
    // Only lost keys start the recoveries. After one, a try can also fail
    // in another way, for example when Safari doesn't come back to the
    // front, and the next recovery runs.
    if (typed.ok || (index === 0 && !lostKeys(typed))) break
    console.log(
      `note: type gave ${typed.error?.code}, so the smoke tries ${name}: ${typed.error?.message}`,
    )
    keepScreen(`type-lost-${index + 1}.png`)
    await recover()
    loupe('tap', '--label', 'Address', '--device', udid, '--app', SAFARI)
    const again = loupe('ui', '--device', udid, '--app', SAFARI)
    if (again.ok) {
      console.log(
        `note: the keyboard after ${name}: ${keyboardState(again.data.nodes)}`,
      )
    }
    // A new start can leave other text in the field.
    beforeType = addressOf(again) ?? ''
    typed = typeHello()
    recovered = name
  }
  if (!typed.ok && recovered) {
    keepScreen(`type-lost-${recoveries.length + 1}.png`)
  }
  const afterType = addressText()
  // With the log read on each run, this step took 40 s longer (run
  // 47638241287). So the smoke reads it only for a keyboard with no intro,
  // or after lost keys.
  if (recovered || !introBefore) {
    keepSimulatorLog('type-keyboard.log', keyboardFrom)
  }
  const typedHello =
    typed.ok &&
    typed.data.characters === 5 &&
    afterType === `${beforeType}hello`
  // Safari can lose the keys of each try, and loupe says so. That stopped
  // the run before, and the rest of it didn't run: a gate check notes it,
  // and the run fails at its end.
  checkGate(
    'type puts its text into the field with the focus',
    typedHello,
    typed.ok
      ? `the field held ${JSON.stringify(beforeType)}, then ${JSON.stringify(afterType)}${afterRecovery(recovered)}`
      : `${JSON.stringify(typed.error)}${afterRecovery(recovered)}`,
  )
  if (typedHello) {
    const deleted = loupe('key', 'delete', '--device', udid, '--app', SAFARI)
    const afterDelete = addressText()
    check(
      'key delete takes the last character away',
      deleted.ok && afterDelete === `${beforeType}hell`,
      deleted.ok
        ? `the field holds ${JSON.stringify(afterDelete)}`
        : JSON.stringify(deleted.error),
    )
  } else {
    console.log('note: no key delete check, because type put no text in')
  }

  // On a new simulator, the keyboard can show its intro over the field. A
  // new start puts Safari's start page back.
  spawnSync('xcrun', ['simctl', 'terminate', udid, SAFARI])
  spawnSync('xcrun', ['simctl', 'launch', udid, SAFARI])
  check('Safari starts again', await untilInFront(record, SAFARI))
  await sleep(2000)
  const notHome = loupe(
    'screenshot',
    path.join(out, 'not-home.png'),
    '--device',
    udid,
    '--app',
    HOME,
  )
  check(
    'the home screen gives app_not_in_front while Safari is in front',
    notHome.ok === false && notHome.error.code === 'app_not_in_front',
    notHome.error?.code,
  )

  const right = loupe(
    'rotate',
    'landscape-right',
    '--device',
    udid,
    '--app',
    SAFARI,
  )
  check(
    'rotate turns Safari to landscape-right',
    right.ok &&
      right.data.orientation === 'landscape-right' &&
      right.data.size.width > right.data.size.height,
    right.ok
      ? `${right.data.size.width} × ${right.data.size.height} pt in ${right.ms} ms`
      : JSON.stringify(right.error),
  )
  const rightFile = path.join(out, 'landscape-right.png')
  const rightShot = loupe(
    'screenshot',
    rightFile,
    '--device',
    udid,
    '--app',
    SAFARI,
  )
  check(
    'the screenshot after rotate is in landscape-right, and upright',
    rightShot.ok &&
      rightShot.data.orientation === 'landscape-right' &&
      sameSize(pngSize(rightFile), {
        width: portrait.pixels.height,
        height: portrait.pixels.width,
      }),
    rightShot.ok
      ? `${rightShot.data.pixels.width} × ${rightShot.data.pixels.height} px`
      : JSON.stringify(rightShot.error),
  )
  const back = loupe('rotate', 'portrait', '--device', udid, '--app', SAFARI)
  check(
    'rotate turns Safari back to portrait',
    back.ok && back.data.orientation === 'portrait',
    back.ok ? `${back.ms} ms` : JSON.stringify(back.error),
  )

  await ask(record.port, { id: 1, cmd: 'home', token: record.token })
  check('the home screen comes to the front', await untilHome(record))
  const homeStill = loupe('wait', '--still', '--device', udid, '--app', HOME)
  check(
    'wait --still sees the home screen keep still',
    homeStill.ok && homeStill.data.frames >= 2,
    homeStill.ok
      ? `${homeStill.data.frames} screenshots in ${homeStill.data.ms} ms`
      : JSON.stringify(homeStill.error),
  )
  const dock = loupe(
    'wait',
    '--label',
    'Safari',
    '--device',
    udid,
    '--app',
    HOME,
  )
  check(
    'wait --label finds Safari in the dock',
    dock.ok && dock.data.element?.label === 'Safari',
    dock.ok
      ? `${dock.data.reads} reads in ${dock.data.ms} ms`
      : JSON.stringify(dock.error),
  )
  const locked = loupe(
    'rotate',
    'landscape-left',
    '--device',
    udid,
    '--app',
    HOME,
  )
  const device = await ask(record.port, {
    id: 1,
    cmd: 'orientation',
    token: record.token,
  })
  check(
    'rotate gives orientation_locked for the home screen, and turns the device back',
    locked.ok === false &&
      locked.error.code === 'orientation_locked' &&
      device.orientation === 'portrait',
    `${locked.error?.code}, the device in ${device.orientation}`,
  )
  const noAppRotate = loupe('rotate', 'portrait', '--device', udid)
  check(
    'rotate with no app gives invalid_input',
    noAppRotate.ok === false && noAppRotate.error.code === 'invalid_input',
    noAppRotate.error?.code,
  )

  /** The nodes of the raw tree of `app`; the tree goes to `<name>.json`. */
  const nodesOf = async (app, name) => {
    const { tree } = await ask(record.port, {
      id: 1,
      cmd: 'tree',
      app,
      token: record.token,
    })
    writeFileSync(path.join(out, `${name}.json`), JSON.stringify(tree ?? null))
    return tree ? flat([tree]).length : 0
  }
  const beforeHold = await nodesOf(HOME, 'before-hold.tree')
  const hold = loupe(
    'hold',
    '--label',
    'Safari',
    '--duration',
    '1500',
    '--device',
    udid,
    '--app',
    HOME,
  )
  const afterHold = await nodesOf(HOME, 'after-hold.tree')
  // The icon's menu hides the icons of the home screen from the tree (173 →
  // 59 nodes on iOS 18.5), so the check is a changed tree.
  check(
    "hold on the Safari icon opens the icon's menu",
    hold.ok && hold.data.duration === 1500 && afterHold !== beforeHold,
    hold.ok
      ? `Springboard's tree ${beforeHold} → ${afterHold} nodes`
      : JSON.stringify(hold.error),
  )
  await ask(record.port, { id: 1, cmd: 'home', token: record.token })
  check('the home screen comes back', await untilHome(record))

  const icon = loupe(
    'tap',
    '--label',
    'Safari',
    '--device',
    udid,
    '--app',
    HOME,
  )
  check(
    'tap on the Safari icon of the home screen opens Safari',
    icon.ok && (await untilInFront(record, SAFARI)),
    icon.ok
      ? `at (${icon.data.points[0].x}, ${icon.data.points[0].y}) pt`
      : JSON.stringify(icon.error),
  )

  const doubleTap = () =>
    loupe('double-tap', '201', '437', '--device', udid, '--app', SAFARI)
  let double = doubleTap()
  // Safari can quit on its own right after it opened (run 47529382985):
  // start it again, and try once more.
  if (!double.ok && double.error?.code === 'app_not_in_front') {
    console.log(
      `note: Safari wasn't running for double-tap (${double.error.message}); the smoke starts it again`,
    )
    spawnSync('xcrun', ['simctl', 'launch', udid, SAFARI])
    await untilInFront(record, SAFARI)
    double = doubleTap()
  }
  check(
    'double-tap runs in Safari, with no gap of its own',
    double.ok &&
      double.data.orientation === 'portrait' &&
      double.data.gap === undefined,
    double.ok ? `${double.ms} ms` : JSON.stringify(double.error),
  )

  spawnSync('xcrun', ['simctl', 'launch', udid, SETTINGS])
  check('Settings comes to the front', await untilInFront(record, SETTINGS))
  await sleep(2000)
  /** The y of the "General" row of Settings; undefined when it's gone. */
  const generalY = () => {
    const read = loupe('ui', '--device', udid, '--app', SETTINGS)
    const row = read.ok
      ? flat(read.data.nodes).find(
          (node) => node.label === 'General' || node.text === 'General',
        )
      : undefined
    return row?.frame.y
  }
  const top = generalY()
  const swipe = loupe(
    'swipe',
    '201',
    '700',
    '201',
    '300',
    '--device',
    udid,
    '--app',
    SETTINGS,
  )
  // A swipe flings the list: let it settle.
  await sleep(1500)
  const swiped = generalY()
  check(
    'swipe up scrolls the list of Settings',
    swipe.ok &&
      top !== undefined &&
      (swiped === undefined || swiped < top - 100),
    swipe.ok
      ? `General at y ${top} → ${swiped ?? 'off the screen'}`
      : JSON.stringify(swipe.error),
  )
  const drag = loupe(
    'drag',
    '201',
    '300',
    '201',
    '700',
    '--hold-end',
    '300',
    '--device',
    udid,
    '--app',
    SETTINGS,
  )
  await sleep(1500)
  const dragged = generalY()
  check(
    'drag down brings the row of Settings back, with the holds',
    drag.ok &&
      drag.data.holdStart === 50 &&
      drag.data.holdEnd === 300 &&
      drag.data.moveTime === undefined &&
      dragged !== undefined &&
      (swiped === undefined || dragged > swiped),
    drag.ok
      ? `General at y ${swiped ?? 'off the screen'} → ${dragged ?? 'off the screen'}`
      : JSON.stringify(drag.error),
  )
  // Developer is the last row of Settings on a simulator, below the first
  // screen; Privacy & Security already shows on an iPhone 16 Pro.
  const privacy = loupe(
    'scroll-to',
    '--text',
    'Developer',
    '--device',
    udid,
    '--app',
    SETTINGS,
  )
  check(
    'scroll-to drags the list of Settings until the row shows',
    privacy.ok &&
      privacy.data.scrolls >= 1 &&
      privacy.data.element.text === 'Developer' &&
      privacy.data.element.frame.y >= 0 &&
      privacy.data.element.frame.y < portrait.size.height,
    privacy.ok
      ? `${privacy.data.scrolls} drags, the row at y ${privacy.data.element.frame.y}`
      : JSON.stringify(privacy.error),
  )

  const shotDrag = loupe(
    'drag',
    '201',
    '300',
    '201',
    '700',
    '--shot',
    path.join(out, 'mid-drag.png'),
    '--device',
    udid,
    '--app',
    SETTINGS,
  )
  check(
    'drag with a screenshot gives unsupported on iOS',
    shotDrag.ok === false && shotDrag.error.code === 'unsupported',
    shotDrag.error?.code,
  )

  // The Info.plist of an app, as simctl appinfo prints it: open-url reads
  // the app's name there for the link alert. Safari, a system app, has no
  // version there; expo-open proves the version of Expo Go below.
  const safariInfo = toolText('xcrun', ['simctl', 'appinfo', udid, SAFARI])
  writeFileSync(path.join(out, 'appinfo-safari.txt'), safariInfo)
  const infoLines = safariInfo
    .split('\n')
    .filter((line) => /CFBundle(Display)?Name/.test(line))
  check(
    "simctl appinfo gives the app's name in the form loupe reads",
    /\bCFBundle(?:Display)?Name = (?:"[^"]*"|[^;\s]+);/.test(safariInfo),
    infoLines.join(' | ').trim() || 'no such line',
  )

  const away = loupe(
    'background',
    '--for',
    '1500',
    '--device',
    udid,
    '--app',
    SETTINGS,
  )
  // These checks failed in some runs here: XCUITest's state of Settings
  // said runningForeground while the home screen showed (run
  // 46273087149). They don't stop the run: the Expo part still runs, and
  // the run fails at its end.
  if (!away.ok) keepScreen('background-settings.png')
  checkGate(
    'background --for sends Settings away and brings it back',
    away.ok &&
      away.data.away >= 1500 &&
      away.data.back?.way === 'activate' &&
      (await untilInFront(record, SETTINGS)),
    away.ok
      ? `${away.data.away} ms away, back in ${away.data.back?.ms} ms`
      : JSON.stringify(away.error),
  )
  const gone = loupe('background', '--device', udid, '--app', SETTINGS)
  if (!gone.ok) keepScreen('background-settings-2.png')
  checkGate(
    'background with no --for leaves the home screen in front',
    gone.ok && gone.data.back === undefined && (await untilHome(record)),
    gone.ok ? '' : JSON.stringify(gone.error),
  )
  const returned = loupe('foreground', SETTINGS, '--device', udid)
  const stays = loupe('foreground', SETTINGS, '--device', udid)
  checkGate(
    'foreground brings Settings back, then finds it in front',
    returned.ok &&
      returned.data.way === 'activate' &&
      stays.ok &&
      stays.data.way === 'in-front',
    returned.ok ? `${returned.data.ms} ms` : JSON.stringify(returned.error),
  )
  const link = loupe(
    'open-url',
    'https://example.com',
    '--device',
    udid,
    '--app',
    SAFARI,
  )
  check(
    'open-url opens a web page in Safari, and waits until Safari is in front',
    link.ok && (await untilInFront(record, SAFARI)),
    link.ok ? `${link.ms} ms` : JSON.stringify(link.error),
  )

  // In run 46669707537 the tap on Share passed, but the share sheet didn't
  // show in 15 s. So the tap waits until the page keeps still (its result
  // isn't a check), and a sheet that doesn't show gets a screenshot, the
  // tree, a note and one more tap.
  loupe('wait', '--still', '--device', udid, '--app', SAFARI)
  const tapShare = () =>
    loupe('tap', '--label', 'Share', '--device', udid, '--app', SAFARI)
  // The share sheet shows in Safari's tree only once it has loaded. Its
  // Close by id: while the page loads, Safari's stop button
  // (`StopButton`) has the label Close too (run 46273087149).
  const waitSheet = () =>
    loupe(
      'wait',
      '--id',
      'header.closeButton',
      '--timeout',
      '15000',
      '--device',
      udid,
      '--app',
      SAFARI,
    )
  let share = tapShare()
  let sheet = share.ok ? waitSheet() : undefined
  if (share.ok && !sheet.ok) {
    keepScreen('share-missing.png')
    loupe('ui', '--device', udid, '--app', SAFARI)
    // The sheet can show after the wait, over the toolbar and its Share
    // (run 47529382985): wait once more before the second tap.
    sheet = waitSheet()
    if (!sheet.ok) {
      console.log(
        `note: the share sheet didn't show after a tap on Share (${sheet.error?.code}); loupe taps Share again`,
      )
      share = tapShare()
      sheet = share.ok ? waitSheet() : undefined
    } else {
      console.log('note: the share sheet showed late, after the first wait')
    }
  }
  const dismissed = loupe('dismiss', '--device', udid, '--app', SAFARI)
  const clear = loupe('dismiss', '--device', udid, '--app', SAFARI)
  check(
    'dismiss closes the share sheet, then finds nothing open',
    share.ok &&
      sheet.ok &&
      dismissed.ok &&
      dismissed.data.closed[0]?.layer === 'share-sheet' &&
      clear.ok &&
      clear.data.closed.length === 0,
    !share.ok || !sheet.ok
      ? `the share sheet didn't show: ${JSON.stringify(share.error ?? sheet.error)}`
      : dismissed.ok
        ? JSON.stringify(dismissed.data.closed)
        : JSON.stringify(dismissed.error),
  )

  const themeBefore = loupe('theme', '--device', udid)
  const themeDark = loupe('theme', 'dark', '--device', udid, '--app', SAFARI)
  const themeAfter = loupe('theme', '--device', udid)
  const themeLight = loupe('theme', 'light', '--device', udid, '--app', SAFARI)
  check(
    'theme sets the appearance of the simulator and reads it back',
    themeBefore.ok &&
      themeDark.ok &&
      themeDark.data.theme === 'dark' &&
      themeDark.data.was === themeBefore.data.theme &&
      themeDark.data.source === 'setting' &&
      themeAfter.ok &&
      themeAfter.data.theme === 'dark' &&
      themeLight.ok &&
      themeLight.data.theme === 'light',
    themeDark.ok
      ? `${themeBefore.data?.theme} → ${themeAfter.data?.theme} → ${themeLight.data?.theme}`
      : JSON.stringify(themeDark.error),
  )

  const pinch = loupe('pinch', '201', '437', '--scale', '2', '--device', udid)
  check(
    'pinch gives unsupported on iOS, with the reason',
    pinch.ok === false &&
      pinch.error.code === 'unsupported' &&
      pinch.error.message.includes('XCUITest'),
    pinch.error?.code,
  )

  const key = loupe('key', 'back', '--device', udid, '--app', SAFARI)
  check(
    'key back gives unsupported: iOS has no back key',
    key.ok === false && key.error.code === 'unsupported',
    key.error?.code,
  )
  // With no probe on the page, loupe can't find Safari's page, but the
  // rules take only the nodes in its web views. The tree before the
  // check gives the nodes outside them: Safari's own bars.
  const tree = loupe('ui', '--device', udid, '--app', SAFARI)
  const outsidePage = (nodes) =>
    nodes.flatMap((node) =>
      node.type === 'webView'
        ? []
        : [node, ...outsidePage(node.children ?? [])],
    )
  const keyOf = ({ type, label, id, frame }) =>
    JSON.stringify([type, label, id, frame])
  const bars = new Set(tree.ok ? outsidePage(tree.data.nodes).map(keyOf) : [])
  const checked = loupe('check', '--device', udid, '--app', SAFARI)
  const onBars = checked.ok
    ? checked.data.results.flatMap(({ rule, findings }) =>
        findings
          .filter(({ element }) => bars.has(keyOf(element)))
          .map(({ element }) => `${rule} on ${element.id ?? element.label}`),
      )
    : []
  check(
    "check gives no finding on Safari's own bars, with no probe on the page",
    tree.ok && bars.size > 0 && checked.ok && onBars.length === 0,
    onBars.join('; ') ||
      `${bars.size} nodes outside the page${tree.ok ? '' : `; ui: ${JSON.stringify(tree.error)}`}`,
  )
  const inset = checked.ok
    ? checked.data.results.find(({ rule }) => rule === 'inset')
    : undefined
  check(
    'check runs the rules on Safari, and fails inset, which needs a probe',
    checked.ok &&
      checked.data.safeAreaSource === 'none' &&
      checked.data.results.length === 5 &&
      checked.data.passed === false &&
      inset?.ran === false &&
      inset.checked === 0 &&
      inset.warnings?.length === 1,
    checked.ok
      ? checked.data.results
          .map(({ rule, findings }) => `${rule} ${findings.length}`)
          .join(', ')
      : JSON.stringify(checked.error),
  )
  const rowMeasure = loupe(
    'measure',
    '--row',
    '100',
    '--device',
    udid,
    '--app',
    SAFARI,
  )
  const shareMeasure = loupe(
    'measure',
    '--label',
    'Share',
    '--ink',
    '--device',
    udid,
    '--app',
    SAFARI,
  )
  check(
    'measure gives the colour runs of a row, where an element sits, and its ink',
    rowMeasure.ok &&
      rowMeasure.data.line.runs.length > 0 &&
      rowMeasure.data.line.runs[0].from === 0 &&
      shareMeasure.ok &&
      shareMeasure.data.element.safeAreaSource === 'none' &&
      shareMeasure.data.element.toScreen.left ===
        shareMeasure.data.element.frame.x &&
      shareMeasure.data.ink?.frame?.width > 0 &&
      shareMeasure.data.ink.frame.width <=
        shareMeasure.data.element.frame.width,
    rowMeasure.ok && shareMeasure.ok
      ? `${rowMeasure.data.line.runs.length} runs; Share at x ${shareMeasure.data.element.frame.x}, ${shareMeasure.data.element.frame.width} pt wide, its ink ${shareMeasure.data.ink?.frame?.width ?? 'none'}`
      : JSON.stringify(rowMeasure.error ?? shareMeasure.error),
  )
  const sweepOut = path.join(out, 'sweep')
  const swept = loupe(
    'sweep',
    '--url',
    'https://example.com',
    '--orientation',
    'portrait,landscape-left',
    '--out',
    sweepOut,
    '--device',
    udid,
    '--app',
    SAFARI,
  )
  const afterSweep = await ask(record.port, {
    id: 1,
    cmd: 'orientation',
    token: record.token,
  })
  check(
    'sweep checks Safari in two orientations, writes its files, and turns back',
    swept.ok &&
      swept.data.screens === 2 &&
      existsSync(path.join(sweepOut, 'report.json')) &&
      swept.data.variants.length === 2 &&
      afterSweep.orientation === 'portrait',
    swept.ok
      ? `${swept.data.screens} screens, ${swept.data.failed} failed, the device in ${afterSweep.orientation}`
      : JSON.stringify(swept.error),
  )
  const noAppRtl = loupe(
    'sweep',
    '--url',
    'https://example.com',
    '--direction',
    'rtl',
    '--device',
    udid,
  )
  check(
    'sweep with a direction needs app',
    noAppRtl.ok === false &&
      noAppRtl.error.code === 'invalid_input' &&
      noAppRtl.error.message.includes('direction needs app'),
    JSON.stringify(noAppRtl.error),
  )
  await checkPermissionAlert()
  const expo = loupe('expo-open', '--device', udid)
  check(
    'expo-open gives no_handler with no Expo Go, and how to install it',
    expo.ok === false &&
      expo.error.code === 'no_handler' &&
      expo.error.message.includes('press "i" in "npx expo start"'),
    JSON.stringify(expo.error),
  )
}

try {
  spawnSync('xcrun', ['simctl', 'boot', udid])
  const booted = spawnSync('xcrun', ['simctl', 'bootstatus', udid, '-b'], {
    timeout: 600_000,
  })
  check(
    'the simulator boots',
    booted.status === 0,
    `${values.device}, ${runtime}`,
  )

  // On a new simulator, the first focus of Safari's address shows the intro
  // of Safari Suggestions over the field, and the intro takes the typing.
  // Closing it cost about 30 s of the run. Safari reads this key as it
  // starts, and with it set, it doesn't show the intro.
  const noIntro = spawnSync('xcrun', [
    'simctl',
    'spawn',
    udid,
    'defaults',
    'write',
    SAFARI,
    SAFARI_INTRO_SHOWN,
    '-bool',
    'YES',
  ])
  check(
    "Safari's defaults record its search intro as shown",
    noIntro.status === 0,
    SAFARI_INTRO_SHOWN,
  )

  if (values.part === 'system') {
    await checkSystem()
  } else {
    startRunner()
    if (values.part === 'expo') {
      await checkProbeApp()
    } else {
      await webSmoke({
        out: path.join(out, 'web'),
        browser: 'safari',
        loupe,
        check: (passed, what) => checkGate(what, passed),
        deviceArgs: ['--device', udid],
      })
    }
  }

  const quit = await ask(record.port, {
    id: 1,
    cmd: 'quit',
    token: record.token,
  })
  check('the runner stops on quit', quit.ok === true)
  check(
    'each check that let the run go on passed',
    gateFailures.length === 0,
    gateFailures.join('; '),
  )
  console.log('All checks passed.')
} finally {
  if (record) {
    await ask(record.port, { id: 1, cmd: 'quit', token: record.token }).catch(
      () => undefined,
    )
  }
  spawnSync('xcrun', ['simctl', 'shutdown', udid])
  spawnSync('xcrun', ['simctl', 'delete', udid])
}
