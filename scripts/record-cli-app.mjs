// Recorder round 12: what loupe must handle for a React Native app outside
// Expo Go, with the React Native CLI fixture (apps/probe-app-cli) on a clean
// emulator or simulator. The "CLI app fixtures" workflow runs it with the
// builds of a CI run, after `pnpm install` and the build.
//
// - device/: the install of the app, and what the system says of it.
// - metro/: Metro of `react-native start`: `/status`, the answer to the
//   manifest request of Expo Go (a plain React Native app has no manifest),
//   and the bundle of the platform cold and warm: time, size, type and
//   SHA-256. metro.log holds the app's own bundle requests.
// - start/: each way to start the app with no link (STARTS), after a stop,
//   ROUNDS times: the launch output and the time until the probe shows `/`.
// - link/: a link while the app is stopped, then one while it runs: the
//   JSON of loupe's `open-url`, and the time until the probe shows the
//   route.
// - rtl/: the /rtl screen. The stored flag of `I18nManager.forceRTL` before
//   any tap, after "Force RTL" and after "Force LTR", each with the
//   direction after a restart. Then the recorder writes the flag itself
//   while the app is stopped, in each way (the `writes` of the platform),
//   from no stored flag, and reads the direction after a start; then it
//   writes LTR back the same way. On iOS one way writes nothing: the app
//   starts with the flag as a launch argument (round 12b).
// - summary.txt: the lines of each part, and the gate: in one way at least,
//   the write gives RTL after a start, and the write back gives LTR.
//
// Each wait writes a line per read to its log.txt. A way that doesn't work
// is data. The script fails when a part can't run, or when the gate fails.
//
// Android: one booted emulator with a clean system image (set
// ANDROID_SERIAL when more devices run). iOS: macOS with Xcode
// (DEVELOPER_DIR), and the runner in packages/loupe/dist/ios-runner; the
// script makes its own simulator, and deletes it at the end.
//
// Usage: node scripts/record-cli-app.mjs android <out> --apk <apk> --api <level>
//        node scripts/record-cli-app.mjs ios <out> --app <ProbeAppCli.app>
//          --ios <version> --device <name>

import { spawn, spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { once } from 'node:events'
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  openSync,
  writeFileSync,
} from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import { parseArgs } from 'node:util'
import { CLI_APP_ID, CLI_APP_SCHEME } from './lib/cli-app.mjs'
import { captureTool, iosRuntime, simctl, toolText } from './lib/ios.mjs'
import {
  ADB,
  adbText,
  capture,
  dumpUi,
  focus,
  probeOf,
} from './lib/recorder.mjs'
import { settle } from './lib/settle.mjs'

const { positionals, values } = parseArgs({
  allowPositionals: true,
  options: {
    apk: { type: 'string' },
    api: { type: 'string' },
    app: { type: 'string' },
    ios: { type: 'string' },
    device: { type: 'string' },
  },
})
const [platformName, outArg] = positionals
const usable =
  outArg &&
  ((platformName === 'android' && values.apk && values.api) ||
    (platformName === 'ios' && values.app && values.ios && values.device))
if (!usable) {
  console.error(
    'Usage: node scripts/record-cli-app.mjs android <out> --apk <apk> --api <level>\n' +
      '       node scripts/record-cli-app.mjs ios <out> --app <ProbeAppCli.app> --ios <version> --device <name>',
  )
  process.exit(2)
}
const out = path.resolve(outArg)
mkdirSync(out, { recursive: true })

const BIN = path.resolve('packages/loupe/dist/bin.js')
const CLI_APP = path.resolve('apps/probe-app-cli')
const PORT = 8081
const BASE = `http://127.0.0.1:${PORT}`
const ROUNDS = 2
// The first start of the app on iOS also starts the runner of loupe.
const FIRST_LIMIT_MS = 240_000
const LIMIT_MS = 60_000
const PREFS = 'com.facebook.react.modules.i18nmanager.I18nUtil'
const FLAG = 'RCTI18nUtil_forceRTL'
const MAX_BUFFER = 64 * 1024 * 1024

const summary = []
let gate = false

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

/** The link of a route: `/inset/defect` gives `loupeprobe://inset/defect`. */
const linkOf = (route) => `${CLI_APP_SCHEME}://${route.replace(/^\/+/, '')}`

/** One loupe call, as an agent makes it. Its JSON goes to `file`. */
function loupe(file, ...args) {
  const start = Date.now()
  const result = spawnSync(
    process.execPath,
    [BIN, ...args, ...platform.loupeArgs, '--json'],
    {
      encoding: 'utf8',
      timeout: 700_000,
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

const describeProbe = (probe) =>
  probe ? `${probe.route} ${probe.direction}` : 'none'

/**
 * Reads the screen until the probe shows `route`, for up to `limit` ms.
 * Gives the time (undefined after the limit) and the last read.
 */
async function untilRoute(route, limit, log) {
  const start = Date.now()
  let read
  while (Date.now() - start < limit) {
    read = platform.read()
    const ms = Date.now() - start
    log.push(`${ms} ms: probe ${describeProbe(read.probe)}; ${read.note}`)
    if (read.probe?.route === route) return { ms, read }
    platform.unblock(read, log)
    await sleep(500)
  }
  return { ms: undefined, read }
}

const timeOf = ({ ms }) => (ms === undefined ? 'not in time' : `${ms} ms`)

// Android: the app on one emulator, through adb and the built CLI.

const shell = (...args) => adbText(['shell', ...args])

/** The text of the element with this resource-id in a uiautomator dump. */
function textOfDump(dump, id) {
  return (
    new RegExp(`text="([^"]*)" resource-id="${id}"`).exec(dump)?.[1] ?? 'none'
  )
}

function prefsXml(rtl) {
  return [
    "<?xml version='1.0' encoding='utf-8' standalone='yes' ?>",
    '<map>',
    `    <boolean name="${FLAG}" value="${rtl}" />`,
    '</map>',
    '',
  ].join('\n')
}

const PREFS_FILE = `shared_prefs/${PREFS}.xml`

function androidPlatform() {
  let component = ''
  const keepWrite = (file, result) => {
    mkdirSync(path.dirname(file), { recursive: true })
    writeFileSync(
      file,
      [
        `exit ${result.status ?? result.error}`,
        `stdout: ${result.stdout?.toString().trim() ?? ''}`,
        `stderr: ${result.stderr?.toString().trim() ?? ''}`,
        '',
      ].join('\n'),
    )
    return result.status === 0
  }
  return {
    name: 'android',
    loupeArgs: [],
    async prepare() {
      await settle(shell, Number(values.api))
      const dir = path.join(out, 'device')
      capture(path.join(dir, 'version.txt'), [
        'shell',
        'getprop',
        'ro.build.version.release',
      ])
      const install = spawnSync(ADB, ['install', '-r', '-g', values.apk], {
        encoding: 'utf8',
        timeout: 300_000,
      })
      writeFileSync(
        path.join(dir, 'install.txt'),
        `${install.stdout}${install.stderr}`,
      )
      if (install.status !== 0) throw new Error("The APK didn't install.")
      const resolved = capture(path.join(dir, 'resolve-activity.txt'), [
        'shell',
        'cmd',
        'package',
        'resolve-activity',
        '--brief',
        CLI_APP_ID,
      ])
      component = resolved.stdout.toString().trim().split('\n').at(-1) ?? ''
      const dumpsys = capture(path.join(dir, 'dumpsys-package.txt'), [
        'shell',
        'dumpsys',
        'package',
        CLI_APP_ID,
      ])
      const flags = /^\s+flags=\[([^\]]*)\]/m.exec(dumpsys.stdout.toString())
      capture(path.join(dir, 'reverse.txt'), [
        'reverse',
        `tcp:${PORT}`,
        `tcp:${PORT}`,
      ])
      return [
        `Android ${shell('getprop', 'ro.build.version.release').trim()} (API ${values.api})`,
        `Launcher activity: ${component || 'none'}`,
        `Package flags: ${flags?.[1].trim() ?? 'none'}`,
      ]
    },
    read() {
      const dump = dumpUi()
      return {
        probe: probeOf(dump),
        text: (id) => textOfDump(dump, id),
        note: focus(),
        dump,
      }
    },
    unblock(read, log) {
      if (read.dump.includes('resource-id="android:id/aerr_wait"')) {
        const closed = loupe(undefined, 'tap', '--id', 'android:id/aerr_wait')
        log.push(
          `close not-responding: ${closed.ok ? 'ok' : closed.error.code}`,
        )
      }
    },
    async stop() {
      shell('am', 'force-stop', CLI_APP_ID)
      for (let tries = 0; tries < 20; tries += 1) {
        if (!shell('pidof', CLI_APP_ID).trim()) return
        await sleep(100)
      }
    },
    starts: {
      'am-start': (file) =>
        capture(file, ['shell', 'am', 'start', '-W', '-n', component]),
      monkey: (file) =>
        capture(file, [
          'shell',
          'monkey',
          '-p',
          CLI_APP_ID,
          '-c',
          'android.intent.category.LAUNCHER',
          '1',
        ]),
    },
    shot(file) {
      capture(file, ['exec-out', 'screencap', '-p'])
    },
    readFlag(dir, name) {
      capture(path.join(dir, `${name}.ls.txt`), [
        'shell',
        'run-as',
        CLI_APP_ID,
        'ls',
        '-la',
        'shared_prefs',
      ])
      const read = capture(path.join(dir, `${name}.prefs.xml`), [
        'shell',
        'run-as',
        CLI_APP_ID,
        'cat',
        PREFS_FILE,
      ])
      if (read.status !== 0) return 'no file'
      const value = new RegExp(`name="${FLAG}" value="(true|false)"`).exec(
        read.stdout.toString(),
      )?.[1]
      return value ? `${FLAG}=${value}` : `no ${FLAG}`
    },
    removeFlag() {
      shell('run-as', CLI_APP_ID, 'rm', '-f', PREFS_FILE)
    },
    // Each way writes the whole file of the preferences while the app is
    // stopped, as loupe would.
    writes: {
      // adb sends the file on stdin; run-as writes it as the app's user.
      'exec-in': (file, rtl) =>
        keepWrite(
          file,
          spawnSync(
            ADB,
            [
              'exec-in',
              `run-as ${CLI_APP_ID} sh -c 'mkdir -p shared_prefs && cat > ${PREFS_FILE}'`,
            ],
            { input: prefsXml(rtl), timeout: 60_000 },
          ),
        ),
      // adb pushes the file to /data/local/tmp; run-as copies it in.
      'tmp-cp': (file, rtl) => {
        const local = path.join(
          mkdtempSync(path.join(tmpdir(), 'loupe-rtl-')),
          'prefs.xml',
        )
        writeFileSync(local, prefsXml(rtl))
        const remote = '/data/local/tmp/loupe-rtl.xml'
        spawnSync(ADB, ['push', local, remote], { timeout: 60_000 })
        shell('chmod', '644', remote)
        const copied = spawnSync(
          ADB,
          [
            'shell',
            `run-as ${CLI_APP_ID} sh -c 'mkdir -p shared_prefs && cp ${remote} ${PREFS_FILE}'`,
          ],
          { timeout: 60_000 },
        )
        shell('rm', '-f', remote)
        return keepWrite(file, copied)
      },
    },
    async cleanUp() {},
  }
}

// iOS: the app on a new simulator, through simctl and the built CLI with
// its runner.

/** The text of the first node with this id in the tree of `loupe ui`. */
function textOfNodes(nodes, id) {
  for (const node of nodes ?? []) {
    if (node.id === id) return node.text ?? node.label ?? 'none'
    const inner = textOfNodes(node.children, id)
    if (inner !== 'none') return inner
  }
  return 'none'
}

function iosPlatform() {
  let udid = ''
  let dataDir = ''
  const plistOf = () =>
    path.join(dataDir, 'Library', 'Preferences', `${CLI_APP_ID}.plist`)
  // cfprefsd keeps the app's defaults by the path of this plist in the data
  // container, and the file can lag behind it. `defaults` with the bundle id
  // reads another plist (round 12), so the reads and the writes go through
  // this path.
  const domainOf = () => plistOf().replace(/\.plist$/, '')
  const defaults = (file, ...args) =>
    simctl(file, ['spawn', udid, 'defaults', ...args])
  const platform = {
    name: 'ios',
    loupeArgs: [],
    async prepare() {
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
        'loupe-cli-fixtures',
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
      const bootMs = Date.now() - bootStart
      const install = simctl(path.join(dir, 'install.txt'), [
        'install',
        udid,
        values.app,
      ])
      if (install.status !== 0) throw new Error("The app didn't install.")
      dataDir = toolText('xcrun', [
        'simctl',
        'get_app_container',
        udid,
        CLI_APP_ID,
        'data',
      ]).trim()
      const binary = path.join(path.resolve(values.app), 'ProbeAppCli')
      return [
        `macOS ${host[0]} on ${host[1]}, ${host[2]}`,
        `Simulator: ${values.device}, ${runtime.name}, booted in ${bootMs} ms`,
        `App slices: ${toolText('lipo', ['-archs', binary]).trim()}`,
        `Data container: ${dataDir ? 'found' : 'none'}`,
      ]
    },
    read() {
      const ui = loupe(undefined, 'ui', '--app', CLI_APP_ID)
      if (!ui.ok) {
        return { probe: undefined, text: () => 'none', note: ui.error.code }
      }
      return {
        probe: ui.data.probe,
        text: (id) => textOfNodes(ui.data.nodes, id),
        note: `ui ${ui.ms} ms`,
      }
    },
    unblock() {},
    async stop() {
      spawnSync('xcrun', ['simctl', 'terminate', udid, CLI_APP_ID])
    },
    starts: {
      'simctl-launch': (file) => simctl(file, ['launch', udid, CLI_APP_ID]),
    },
    shot(file) {
      simctl(path.join(out, 'shots.log'), ['io', udid, 'screenshot', file])
    },
    launch(file, args) {
      simctl(file, ['launch', udid, CLI_APP_ID, ...args])
    },
    readFlag(dir, name) {
      defaults(path.join(dir, `${name}.defaults.txt`), 'read', CLI_APP_ID)
      if (existsSync(plistOf())) {
        captureTool(path.join(dir, `${name}.plist.txt`), 'plutil', [
          '-p',
          plistOf(),
        ])
      }
      const key = defaults(
        path.join(dir, `${name}.key.txt`),
        'read',
        domainOf(),
        FLAG,
      )
      return key.status === 0
        ? `${FLAG}=${key.stdout.toString().trim()}`
        : `no ${FLAG}`
    },
    removeFlag() {
      defaults(
        path.join(out, 'rtl', 'remove-flag.txt'),
        'delete',
        domainOf(),
        FLAG,
      )
    },
    writes: {
      // `defaults` with the path of the app's plist: through cfprefsd, as
      // the app reads it.
      'defaults-path': (file, rtl) =>
        defaults(file, 'write', domainOf(), FLAG, '-bool', String(rtl))
          .status === 0,
      // No write: the app starts with `-RCTI18nUtil_forceRTL YES`, which
      // iOS puts in the argument domain of its defaults for that launch.
      'launch-arg': (file, rtl) => {
        const launchArgs = rtl ? [`-${FLAG}`, 'YES'] : []
        mkdirSync(path.dirname(file), { recursive: true })
        writeFileSync(
          file,
          `launch arguments: ${launchArgs.join(' ') || 'none'}\n`,
        )
        return { ok: true, launchArgs }
      },
      // `defaults` with the bundle id: another plist than the app's (round
      // 12).
      'defaults-write': (file, rtl) =>
        defaults(file, 'write', CLI_APP_ID, FLAG, '-bool', String(rtl))
          .status === 0,
      // The plist in the app's data container, with no cfprefsd between: a
      // value that cfprefsd keeps hides it (round 12).
      'plist-file': (file, rtl) => {
        mkdirSync(path.dirname(plistOf()), { recursive: true })
        if (!existsSync(plistOf())) {
          captureTool(`${file}.create`, 'plutil', [
            '-create',
            'binary1',
            plistOf(),
          ])
        }
        return (
          captureTool(file, 'plutil', [
            '-replace',
            FLAG,
            '-bool',
            String(rtl),
            plistOf(),
          ]).status === 0
        )
      },
    },
    async cleanUp() {
      if (!udid) return
      spawnSync('xcrun', ['simctl', 'shutdown', udid])
      spawnSync('xcrun', ['simctl', 'delete', udid])
    },
  }
  return platform
}

const platform = platformName === 'android' ? androidPlatform() : iosPlatform()

// Metro of `react-native start`, shared by both platforms.

function startMetro(logFile) {
  mkdirSync(path.dirname(logFile), { recursive: true })
  const log = openSync(logFile, 'w')
  // The exports of react-native leave out cli.js; the CLI package has no
  // exports, so its bin resolves.
  const cli = createRequire(path.join(CLI_APP, 'package.json')).resolve(
    '@react-native-community/cli/build/bin.js',
  )
  return spawn(process.execPath, [cli, 'start', '--port', String(PORT)], {
    cwd: CLI_APP,
    env: { ...process.env, CI: '1' },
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

async function fetchBundle(url) {
  const start = performance.now()
  const response = await fetch(url, { signal: AbortSignal.timeout(600_000) })
  const body = Buffer.from(await response.arrayBuffer())
  return {
    status: response.status,
    ms: Math.round(performance.now() - start),
    bytes: body.length,
    type: response.headers.get('content-type') ?? 'none',
    sha256: createHash('sha256').update(body).digest('hex'),
  }
}

const describeBundle = (name, bundle) =>
  `${name}: ${bundle.status}, ${bundle.ms} ms, ${bundle.bytes} bytes, ${bundle.type}, sha256 ${bundle.sha256}`

async function recordMetro(metro) {
  const dir = path.join(out, 'metro')
  const running = await untilMetroRuns(metro)
  writeFileSync(path.join(dir, 'status.txt'), running.status)

  // The request of loupe's readExpoApp: the manifest that Expo Go asks for.
  const root = await fetch(BASE, {
    headers: {
      'expo-platform': platform.name,
      accept: 'application/expo+json,application/json',
    },
  })
  const rootBody = await root.text()
  writeFileSync(
    path.join(dir, 'manifest-request.txt'),
    [
      `${root.status} ${root.statusText}`,
      ...[...root.headers].map(([key, value]) => `${key}: ${value}`),
      '',
      rootBody.slice(0, 2000),
    ].join('\n'),
  )

  const url = `${BASE}/index.bundle?platform=${platform.name}&dev=true&minify=false`
  const cold = await fetchBundle(url)
  const warm = await fetchBundle(url)
  report(path.join(dir, 'summary.txt'), 'metro', [
    `/status after ${running.ms} ms: ${running.status.trim()}`,
    `Manifest request: ${root.status}, ${root.headers.get('content-type') ?? 'no type'}, ${rootBody.length} bytes`,
    `Bundle: ${url}`,
    describeBundle('cold', cold),
    describeBundle('warm', warm),
  ])
}

async function recordStarts() {
  const dir = path.join(out, 'start')
  const lines = []
  let first = true
  for (const [way, start] of Object.entries(platform.starts)) {
    for (let round = 1; round <= ROUNDS; round += 1) {
      const name = `${way}-${round}`
      const log = []
      await platform.stop()
      const begin = Date.now()
      const launched = start(path.join(dir, `${name}.txt`))
      const shown = await untilRoute(
        '/',
        first ? FIRST_LIMIT_MS : LIMIT_MS,
        log,
      )
      const total = Date.now() - begin
      first = false
      writeLog(path.join(dir, name), log)
      platform.shot(path.join(dir, `${name}.png`))
      lines.push(
        `${name}: exit ${launched.status}; the probe shows ${describeProbe(shown.read?.probe)}; ${shown.ms === undefined ? 'not in time' : `${total} ms from the start command`}`,
      )
    }
  }
  report(path.join(dir, 'summary.txt'), 'start', lines)
}

async function recordLinks() {
  const dir = path.join(out, 'link')
  const lines = []
  const rounds = [
    ['cold', '/appstate'],
    ['warm', '/inset/defect'],
  ]
  for (const [name, route] of rounds) {
    if (name === 'cold') await platform.stop()
    const log = []
    const opened = loupe(
      path.join(dir, `${name}.open-url.json`),
      'open-url',
      linkOf(route),
      '--app',
      CLI_APP_ID,
    )
    const shown = await untilRoute(route, LIMIT_MS, log)
    writeLog(path.join(dir, name), log)
    const data = opened.ok
      ? Object.entries(opened.data)
          .filter(([key]) => key !== 'url')
          .map(([key, value]) => `${key} ${JSON.stringify(value)}`)
          .join(', ')
      : opened.error.code
    lines.push(
      `${name} ${linkOf(route)}: open-url ${opened.ms} ms (${data}); the probe shows ${describeProbe(shown.read?.probe)} after ${timeOf(shown)}; links: ${shown.read?.text('links') ?? 'none'}`,
    )
  }
  report(path.join(dir, 'summary.txt'), 'link', lines)
}

/**
 * Starts the app on /rtl with a link, and gives what it shows. With
 * `launchArgs` (iOS), the app starts with them first, and the link then
 * goes to the running app.
 */
async function rtlScreen(dir, name, launchArgs) {
  const log = []
  if (launchArgs)
    platform.launch(path.join(dir, `${name}.launch.txt`), launchArgs)
  loupe(
    path.join(dir, `${name}.open-url.json`),
    'open-url',
    linkOf('/rtl'),
    '--app',
    CLI_APP_ID,
  )
  const shown = await untilRoute('/rtl', LIMIT_MS, log)
  writeLog(path.join(dir, name), log)
  platform.shot(path.join(dir, `${name}.png`))
  return {
    direction: shown.read?.probe?.direction ?? 'none',
    now: shown.read?.text('rtl-now') ?? 'none',
    stored: shown.read?.text('rtl-stored') ?? 'none',
    time: timeOf(shown),
  }
}

async function tapAndRead(dir, name, id) {
  const tapped = loupe(
    path.join(dir, `${name}.tap.json`),
    'tap',
    '--id',
    id,
    '--app',
    CLI_APP_ID,
  )
  // Android writes the preferences of forceRTL in the background.
  await sleep(1500)
  const stored = platform.read().text('rtl-stored')
  return `tap ${id}: ${tapped.ok ? 'ok' : tapped.error.code}; ${stored}; flag ${platform.readFlag(dir, name)}`
}

async function recordRtl() {
  const dir = path.join(out, 'rtl')
  const lines = []
  await platform.stop()
  const before = await rtlScreen(dir, '0-start')
  lines.push(
    `start: ${before.direction} (${before.now}) after ${before.time}; flag ${platform.readFlag(dir, '0-before')}`,
  )

  for (const [index, id] of [
    [1, 'force-rtl'],
    [2, 'force-ltr'],
  ]) {
    const name = `${index}-${id}`
    lines.push(await tapAndRead(dir, name, id))
    await platform.stop()
    const after = await rtlScreen(dir, `${name}-restart`)
    lines.push(
      `  after a restart: ${after.direction} (${after.now}) after ${after.time}`,
    )
  }

  const results = {}
  for (const [way, write] of Object.entries(platform.writes)) {
    results[way] = []
    for (const rtl of [true, false]) {
      const want = rtl ? 'rtl' : 'ltr'
      const name = `write-${way}-${want}`
      await platform.stop()
      if (rtl) platform.removeFlag()
      const result = write(path.join(dir, `${name}.write.txt`), rtl)
      const { ok: wrote, launchArgs } =
        typeof result === 'object' ? result : { ok: result }
      const flag = platform.readFlag(dir, name)
      const shown = await rtlScreen(dir, `${name}-start`, launchArgs)
      results[way].push(shown.direction === want)
      lines.push(
        `${way} ${want}: write ${wrote ? 'ok' : 'failed'}; flag ${flag}; the app shows ${shown.direction} (${shown.now}) after ${shown.time}`,
      )
    }
  }
  const passed = Object.entries(results)
    .filter(([, checks]) => checks.every(Boolean))
    .map(([way]) => way)
  gate = passed.length > 0
  lines.push(
    `Gate: ${gate ? `pass, by ${passed.join(', ')}` : 'FAIL: no way gave RTL, then LTR'}`,
  )
  await platform.stop()
  platform.removeFlag()
  report(path.join(dir, 'summary.txt'), 'rtl', lines)
}

let metro
try {
  const device = await platform.prepare()
  report(path.join(out, 'device', 'summary.txt'), 'device', device)
  metro = startMetro(path.join(out, 'metro', 'metro.log'))
  await recordMetro(metro)
  await recordStarts()
  await recordLinks()
  await recordRtl()
} finally {
  if (metro) await stopMetro(metro)
  await platform.cleanUp()
  writeFileSync(path.join(out, 'summary.txt'), `${summary.join('\n')}\n`)
}
if (!gate) {
  console.error('The gate failed: see rtl/summary.txt.')
  process.exit(1)
}
