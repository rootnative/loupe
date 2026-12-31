// Runs the built loupe CLI on the React Native CLI fixture
// (apps/probe-app-cli), as an agent does with an app outside Expo Go: the
// gate of milestone MR. The "Probe app CLI smoke" jobs of CI run it after
// the fixture's build, with Metro from `react-native start`.
//
// It checks, in order:
// - iOS only: runner start, so a slow start takes no time from the limits of
//   the checks after it.
// - warm: Metro gives no Expo manifest, so loupe warms index.bundle of the
//   platform.
// - reload of the stopped app: it starts from its launcher, on /, with its
//   probe.
// - the LTR gate: one sweep of six patterns, both variants, in portrait and
//   landscape-left. Each defect fails its rule, and each fixed twin passes
//   every rule. A defect that the device can't show is a note: on API 30 in
//   landscape the tree ends short; an iPhone in landscape has no top inset
//   and the same inset on both sides.
// - reload keeps the route that the probe shows.
// - the RTL gate: `ui` of the mirrored and sides screens in LTR, `rtl on`
//   (React Native's forceRTL flag), `check --mirror-of` of each screen in
//   RTL (each defect fails `mirrored`, each twin passes every rule), then
//   `rtl off`: no flag, and the app in LTR.
// - sweep --direction ltr,rtl on the centred pattern in portrait: 4
//   screens, one variant for each direction, no warning; at the end no
//   flag, and the app in LTR.
//
// A failed check doesn't stop the script, so one run shows each result. The
// script fails at its end when a check failed.
//
// Usage: node scripts/cli-app-smoke.mjs android <out> --apk <apk> --api <level>
//        node scripts/cli-app-smoke.mjs ios <out> --app <ProbeAppCli.app>
//          --runner <runner dir> --ios <version> --device <name>
//          [--udid <udid>]
// Android: one booted emulator. iOS: macOS with Xcode (DEVELOPER_DIR); the
// script makes its own simulator, or with `--udid` uses the one that
// `scripts/boot-ios-simulator.mjs` made and waits for the end of its boot.
// It deletes the simulator at the end.

import { spawnSync } from 'node:child_process'
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { parseArgs } from 'node:util'
import {
  CLI_APP_ID as APP,
  CLI_APP_SCHEME as SCHEME,
  startCliMetro,
  stopCliMetro,
  untilCliMetroRuns,
} from './lib/cli-app.mjs'
import { iosSimulator, toolText } from './lib/ios.mjs'
import { RUNNER_DIR } from './lib/ios-runner.mjs'
import { ADB, adbText } from './lib/recorder.mjs'
import { settle } from './lib/settle.mjs'

const { positionals, values } = parseArgs({
  allowPositionals: true,
  options: {
    apk: { type: 'string' },
    api: { type: 'string' },
    app: { type: 'string' },
    runner: { type: 'string' },
    ios: { type: 'string' },
    device: { type: 'string' },
    udid: { type: 'string' },
  },
})
const [platform, outArg] = positionals
const usable =
  outArg &&
  ((platform === 'android' && values.apk && values.api) ||
    (platform === 'ios' &&
      values.app &&
      values.runner &&
      values.ios &&
      values.device))
if (!usable) {
  console.error(
    'Usage: node scripts/cli-app-smoke.mjs android <out> --apk <apk> --api <level>\n' +
      '       node scripts/cli-app-smoke.mjs ios <out> --app <ProbeAppCli.app> --runner <dir> --ios <version> --device <name> [--udid <udid>]',
  )
  process.exit(2)
}
const out = path.resolve(outArg)
mkdirSync(out, { recursive: true })

const BIN = path.resolve('packages/loupe/dist/bin.js')
const VARIANTS = ['defect', 'fixed']
const EDGES = ['top', 'right', 'bottom', 'left']
// The rule that the defect of each pattern must fail in LTR. Its fixed twin
// passes every rule. The two `sides` screens differ only in RTL.
const GATE_RULES = {
  inset: 'inset',
  sheet: 'inset',
  sides: undefined,
  overflow: 'overflow',
  target: 'touch-target',
  centred: 'centred',
}
// On API 30 in landscape the uiautomator tree ends short of the screen, and
// loupe can't see these defects past that cut (round 6).
const API_30_BLIND = new Set(['overflow', 'target', 'centred', 'sides'])
// The screens of the RTL part: [orientation, pattern]. In RTL, the defect of
// each must fail `mirrored`.
const MIRROR_SCREENS = [
  ['portrait', 'mirrored'],
  ['landscape-left', 'mirrored'],
  ['landscape-left', 'sides'],
]
const PREFS = 'shared_prefs/com.facebook.react.modules.i18nmanager.I18nUtil.xml'

const failures = []
let udid = ''
let step = 0

function check(passed, what, detail = '') {
  console.log(
    `${passed ? 'ok  ' : 'FAIL'} ${what}${detail ? `: ${detail}` : ''}`,
  )
  if (!passed) failures.push(what)
}

/** One CLI call, as an agent makes it. Its JSON goes to the output folder. */
function loupe(...args) {
  const extra = platform === 'ios' ? ['--device', udid] : []
  const result = spawnSync(
    process.execPath,
    [BIN, ...args, ...extra, '--json'],
    {
      encoding: 'utf8',
      timeout: 1_200_000,
      maxBuffer: 64 * 1024 * 1024,
      env: { ...process.env, LOUPE_STATE_DIR: path.join(out, 'state') },
    },
  )
  const name = `${String(++step).padStart(2, '0')}-${args[0]}`
  writeFileSync(path.join(out, `${name}.json`), result.stdout ?? '')
  if (result.stderr)
    writeFileSync(path.join(out, `${name}.stderr`), result.stderr)
  try {
    return { ...JSON.parse(result.stdout), exit: result.status }
  } catch {
    return { ok: false, error: { code: 'no_json' }, exit: result.status }
  }
}

const linkOf = (route) => `${SCHEME}://${route.replace(/^\/+/, '')}`
const patternLink = (pattern, variant) => linkOf(`/${pattern}/${variant}`)

/** Opens a pattern screen, and waits for its caption. */
function openPattern(pattern, variant) {
  return loupe(
    'open-url',
    patternLink(pattern, variant),
    '--app',
    APP,
    '--wait-text',
    `${pattern} · ${variant}`,
  )
}

const probeOf = () => loupe('ui', '--app', APP).data?.probe

function readReport(folder) {
  try {
    return JSON.parse(readFileSync(path.join(folder, 'report.json'), 'utf8'))
  } catch {
    return undefined
  }
}

const failedRules = (screenCheck) =>
  (screenCheck?.results ?? [])
    .filter((result) => !result.passed)
    .map((result) => result.rule)

/** The safe area of the probe in each orientation, for the iOS blind spots. */
const safeAreas = {}

/** Why the defect of a pattern can't show on this device, or undefined. */
function blindOf(pattern, orientation) {
  if (
    platform === 'android' &&
    values.api === '30' &&
    orientation !== 'portrait' &&
    API_30_BLIND.has(pattern)
  ) {
    return 'on API 30 in landscape the tree ends short, a known limit'
  }
  const area = safeAreas[orientation]
  if (platform !== 'ios' || !area) return undefined
  if (pattern === 'sheet' && area.top === 0) {
    return `the screen has no top inset in ${orientation}`
  }
  if (pattern === 'sides' && Math.abs(area.left - area.right) < 0.01) {
    return `both side insets are ${area.left} pt in ${orientation}`
  }
  return undefined
}

/**
 * One screen of a gate: a fixed twin passes every rule, and a defect fails
 * `rule`. A defect that the device can't show is a note.
 */
function checkGateScreen(name, { pattern, variant, orientation, rule }, run) {
  const shown = run.error ?? (run.failed.join(', ') || 'each rule passed')
  const blind = blindOf(pattern, orientation)
  if (run.error) {
    check(false, `gate: ${name}`, shown)
  } else if (variant === 'fixed' || !rule) {
    check(run.failed.length === 0, `gate: ${name} passes every rule`, shown)
  } else if (!run.failed.includes(rule) && blind) {
    console.log(`note: gate: ${name} doesn't fail ${rule}: ${blind} (${shown})`)
  } else {
    check(run.failed.includes(rule), `gate: ${name} fails ${rule}`, shown)
  }
}

// The platform's set-up, and its read of React Native's forceRTL flag.

async function prepareAndroid() {
  const shell = (...args) => adbText(['shell', ...args])
  await settle(shell, Number(values.api))
  const install = spawnSync(ADB, ['install', '-r', '-g', values.apk], {
    encoding: 'utf8',
    timeout: 300_000,
  })
  check(install.status === 0, 'the APK installs', install.stdout.trim())
}

/** True when the app has no forceRTL flag. */
function noFlagAndroid() {
  return (
    spawnSync(ADB, ['shell', 'run-as', APP, 'cat', PREFS], { timeout: 60_000 })
      .status !== 0
  )
}

function prepareIos() {
  // The package of a release has the runner here.
  const packaged = path.resolve('packages/loupe', RUNNER_DIR)
  rmSync(packaged, { recursive: true, force: true })
  mkdirSync(path.dirname(packaged), { recursive: true })
  spawnSync('cp', ['-R', path.resolve(values.runner), packaged])

  const simulator = iosSimulator({
    name: 'loupe-cli-smoke',
    device: values.device,
    version: values.ios,
    udid: values.udid,
  })
  udid = simulator.udid
  spawnSync('xcrun', ['simctl', 'boot', udid])
  const booted = spawnSync('xcrun', ['simctl', 'bootstatus', udid, '-b'], {
    timeout: 900_000,
  })
  check(
    booted.status === 0,
    'the simulator boots',
    `${values.device}, ${simulator.runtime}`,
  )
  const install = spawnSync('xcrun', ['simctl', 'install', udid, values.app], {
    encoding: 'utf8',
  })
  check(install.status === 0, 'the app installs', install.stderr.trim())

  // On a slow Mac the runner took 7.5 min to start, and the first `reload`
  // ran out of its 4 min. `runner start` waits 10 min. It runs before Metro,
  // which takes the CPU for a while.
  const runner = loupe('runner', 'start')
  check(
    runner.ok && runner.data.runner === 'ready',
    'runner start starts the runner',
    runner.ok ? `${runner.data.ms} ms` : JSON.stringify(runner.error),
  )
}

/** True when the app has no forceRTL flag in its defaults. */
function noFlagIos() {
  const data = toolText('xcrun', [
    'simctl',
    'get_app_container',
    udid,
    APP,
    'data',
  ]).trim()
  return (
    spawnSync('xcrun', [
      'simctl',
      'spawn',
      udid,
      'defaults',
      'read',
      `${data}/Library/Preferences/${APP}`,
      'RCTI18nUtil_forceRTL',
    ]).status !== 0
  )
}

const noFlag = () => (platform === 'android' ? noFlagAndroid() : noFlagIos())

// The checks.

function checkWarm() {
  const warmed = loupe('warm', '--platform', platform)
  check(
    warmed.ok &&
      warmed.data.expo === false &&
      warmed.data.bundle.path.startsWith(`/index.bundle?platform=${platform}&`),
    'warm takes index.bundle of the platform, with no Expo manifest',
    warmed.ok
      ? `${warmed.data.bundle.path}, ${warmed.data.bundle.bytes} bytes in ${warmed.data.bundle.ms} ms`
      : JSON.stringify(warmed.error),
  )
}

function checkFirstReload() {
  const started = loupe('reload', '--app', APP, '--timeout', '240000')
  check(
    started.ok &&
      started.data.link === undefined &&
      started.data.route === '/' &&
      started.data.probe === true,
    'reload starts the stopped app from its launcher, on / with its probe',
    started.ok
      ? `${started.data.ms} ms; ${started.data.warnings.join('; ') || 'no warning'}`
      : JSON.stringify(started.error),
  )
}

/** The probe's safe area in each orientation of the gate (iOS blind spots). */
function readSafeAreas() {
  for (const orientation of ['portrait', 'landscape-left']) {
    loupe('rotate', orientation, '--app', APP)
    const reading = loupe('insets', '--app', APP)
    if (reading.ok && reading.data.source === 'probe') {
      safeAreas[orientation] = reading.data.safeArea
      console.log(
        `note: the probe's safe area in ${orientation}: ${EDGES.map((edge) => reading.data.safeArea[edge]).join('/')}`,
      )
    }
  }
  loupe('rotate', 'portrait', '--app', APP)
}

function checkGateSweep() {
  const folder = path.join(out, 'gate')
  const links = Object.keys(GATE_RULES).flatMap((pattern) =>
    VARIANTS.map((variant) => patternLink(pattern, variant)),
  )
  const swept = loupe(
    'sweep',
    ...links.flatMap((link) => ['--url', link]),
    '--orientation',
    'portrait,landscape-left',
    '--out',
    folder,
    '--app',
    APP,
  )
  const report = readReport(folder)
  const screens = report?.screens ?? []
  check(
    swept.exit === 1 && screens.length === links.length * 2,
    `gate: sweep of ${links.length} links in 2 orientations`,
    `exit ${swept.exit}; ${screens.length} screens${swept.error ? `; ${swept.error.code}` : ''}`,
  )
  const orientations = Object.fromEntries(
    (report?.variants ?? []).map(({ name, orientation }) => [
      name,
      orientation,
    ]),
  )
  for (const screen of screens) {
    const [pattern, variant] = screen.url
      .slice(`${SCHEME}://`.length)
      .split('/')
    const orientation = orientations[screen.variant]
    checkGateScreen(
      `${pattern}/${variant} in ${orientation}`,
      { pattern, variant, orientation, rule: GATE_RULES[pattern] },
      { failed: failedRules(screen.check), error: screen.error?.code },
    )
  }
}

function checkReloadKeepsRoute() {
  const route = '/centred/fixed'
  openPattern('centred', 'fixed')
  const reloaded = loupe('reload', '--app', APP)
  check(
    reloaded.ok &&
      reloaded.data.link === linkOf(route) &&
      reloaded.data.route === route,
    'reload keeps the route that the probe shows, with the link of its scheme',
    reloaded.ok
      ? `${reloaded.data.link} → ${reloaded.data.route} in ${reloaded.data.ms} ms (${reloaded.data.launchState ?? 'no launch state'})`
      : JSON.stringify(reloaded.error),
  )
}

/** `ui` of each screen of the RTL part, in LTR, for `check --mirror-of`. */
function saveLtrScreens() {
  const files = {}
  for (const [orientation, pattern] of MIRROR_SCREENS) {
    loupe('rotate', orientation, '--app', APP)
    for (const variant of VARIANTS) {
      const name = `${pattern}/${variant} ${orientation}`
      openPattern(pattern, variant)
      const screen = loupe('ui', '--app', APP)
      const probe = screen.data?.probe
      const saved =
        probe?.route === `/${pattern}/${variant}` &&
        probe.direction === 'ltr' &&
        screen.data.orientation === orientation
      check(saved, `gate: ${name} saved in LTR`)
      if (!saved) continue
      const file = path.join(
        out,
        `ltr-${pattern}-${variant}-${orientation}.json`,
      )
      writeFileSync(file, JSON.stringify(screen.data))
      files[name] = file
    }
  }
  loupe('rotate', 'portrait', '--app', APP)
  return files
}

function checkGateRtl(files) {
  const route = `/${MIRROR_SCREENS[0][1]}/defect`
  try {
    const on = loupe(
      'rtl',
      'on',
      '--app',
      APP,
      '--route',
      route,
      '--timeout',
      '240000',
    )
    const shown =
      on.ok && on.data.route === route && on.data.direction === 'rtl'
    check(
      shown && on.data.changed && on.data.warnings.length === 0 && !noFlag(),
      "rtl on: React Native's flag set, and the app in RTL",
      on.ok
        ? `${on.data.direction} on ${on.data.route} after ${on.data.ms} ms, ${on.data.starts} start(s)`
        : JSON.stringify(on.error),
    )
    if (!shown) return
    for (const [orientation, pattern] of MIRROR_SCREENS) {
      loupe('rotate', orientation, '--app', APP)
      for (const variant of VARIANTS) {
        const name = `${pattern}/${variant} ${orientation}`
        const file = files[name]
        if (!file) {
          check(false, `gate: ${name} in RTL`, 'no LTR screen to compare')
          continue
        }
        openPattern(pattern, variant)
        const checked = loupe('check', '--mirror-of', file, '--app', APP)
        checkGateScreen(
          `${pattern}/${variant} in ${orientation}, RTL`,
          { pattern, variant, orientation, rule: 'mirrored' },
          {
            failed: failedRules(checked.data),
            error: checked.ok ? undefined : checked.error?.code,
          },
        )
      }
    }
    loupe('rotate', 'portrait', '--app', APP)
  } finally {
    const off = loupe('rtl', 'off', '--app', APP, '--timeout', '240000')
    check(
      off.ok && off.data.changed && off.data.direction === 'ltr' && noFlag(),
      'rtl off: no flag, and the app in LTR',
      off.ok
        ? `${off.data.direction} after ${off.data.ms} ms; ${off.data.warnings.join('; ') || 'no warning'}`
        : JSON.stringify(off.error),
    )
  }
}

function checkSweepDirection() {
  const folder = path.join(out, 'sweep-direction')
  const swept = loupe(
    'sweep',
    '--url',
    patternLink('centred', 'defect'),
    '--url',
    patternLink('centred', 'fixed'),
    '--direction',
    'ltr,rtl',
    '--out',
    folder,
    '--app',
    APP,
  )
  const report = readReport(folder)
  const screens = report?.screens ?? []
  const after = probeOf()
  check(
    screens.length === 4 &&
      screens.every(({ error }) => !error) &&
      (report.variants ?? []).map(({ direction }) => direction).join() ===
        'ltr,rtl' &&
      report.variants.every(
        ({ name, direction }) =>
          name.startsWith('portrait-') && name.endsWith(`-${direction}`),
      ) &&
      report.warnings.length === 0 &&
      noFlag() &&
      after?.direction === 'ltr',
    'sweep --direction ltr,rtl: 4 screens, one variant for each direction, then no flag and LTR',
    `${(report?.variants ?? []).map(({ name }) => name).join(', ') || swept.error?.code}; ${screens.map(({ number, variant, error, passed, ms }) => `${number} ${variant.split('-').pop()} ${error?.code ?? (passed ? 'passed' : 'failed')} ${ms} ms`).join(', ')}; warnings: ${report?.warnings?.join(' | ') || 'none'}; then ${after?.direction ?? 'no probe'}`,
  )
}

let metro
try {
  if (platform === 'android') await prepareAndroid()
  else prepareIos()
  metro = startCliMetro(path.join(out, 'metro.log'))
  const running = await untilCliMetroRuns(metro)
  console.log(`note: Metro runs after ${running.ms} ms`)
  checkWarm()
  checkFirstReload()
  if (platform === 'ios') readSafeAreas()
  checkGateSweep()
  checkReloadKeepsRoute()
  checkGateRtl(saveLtrScreens())
  checkSweepDirection()
} catch (error) {
  check(
    false,
    'the smoke run',
    error instanceof Error ? error.message : String(error),
  )
} finally {
  if (metro) await stopCliMetro(metro)
  if (udid) {
    spawnSync('xcrun', ['simctl', 'shutdown', udid])
    spawnSync('xcrun', ['simctl', 'delete', udid])
  }
}
if (failures.length > 0) {
  console.log(`${failures.length} check(s) failed:\n- ${failures.join('\n- ')}`)
  process.exit(1)
}
console.log('Each check passed.')
