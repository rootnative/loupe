// Checks a build of the React Native CLI fixture (apps/probe-app-cli), as CI
// uploads it for the recorders and the smoke runs.
//
// android <apk>: the app id, the launcher activity and the link scheme
// (aapt2 of the newest build tools in the Android SDK), and native libraries
// for each ABI of --abi, a comma list.
//
// ios <app>: the bundle id, the link scheme, and an arm64 and an x86_64
// slice in each Mach-O program of the app (macOS only: plutil and lipo).
// With --ios <version> --device <name>, it then installs the app on a new
// simulator, starts it, and checks that it still runs 5 s later. With no
// Metro the app shows an error screen, but it runs. DEVELOPER_DIR picks the
// Xcode.
//
// Usage: node scripts/check-cli-app.mjs android <apk> --abi <abis>
//        node scripts/check-cli-app.mjs ios <app> [--ios <version> --device <name>]

import { spawnSync } from 'node:child_process'
import { existsSync, mkdtempSync, readdirSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import { parseArgs } from 'node:util'
import { CLI_APP_ID, CLI_APP_SCHEME } from './lib/cli-app.mjs'
import { iosRuntime } from './lib/ios.mjs'

const { positionals, values } = parseArgs({
  allowPositionals: true,
  options: {
    abi: { type: 'string' },
    ios: { type: 'string' },
    device: { type: 'string' },
  },
})
const [platform, file] = positionals
if (
  !file ||
  !['android', 'ios'].includes(platform) ||
  (platform === 'android' && !values.abi) ||
  Boolean(values.ios) !== Boolean(values.device)
) {
  throw new Error(
    'Usage: node scripts/check-cli-app.mjs android <apk> --abi <abis> | ios <app> [--ios <version> --device <name>]',
  )
}
const target = path.resolve(file)
if (!existsSync(target)) throw new Error(`${target} doesn't exist.`)

const SLICES = ['arm64', 'x86_64']
const STILL_RUNNING_MS = 5000

let problems = 0
const problem = (text) => {
  console.log(`  FAIL: ${text}`)
  problems += 1
}
const pass = (text) => console.log(`  ok: ${text}`)

/** Runs a tool, and gives its stdout. A failure throws with its stderr. */
function run(command, args) {
  const result = spawnSync(command, args, {
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
  })
  if (result.status !== 0) {
    const why = result.stderr?.trim() || String(result.error ?? result.status)
    throw new Error(`${command} ${args.slice(0, 2).join(' ')} failed: ${why}`)
  }
  return result.stdout
}

function newestAapt2() {
  const sdk = process.env.ANDROID_HOME ?? process.env.ANDROID_SDK_ROOT
  if (!sdk) throw new Error('ANDROID_HOME is not set.')
  const tools = path.join(sdk, 'build-tools')
  const newest = readdirSync(tools)
    .sort((a, b) => a.localeCompare(b, 'en', { numeric: true }))
    .findLast((version) => existsSync(path.join(tools, version, 'aapt2')))
  if (!newest) throw new Error(`No aapt2 in ${tools}.`)
  return path.join(tools, newest, 'aapt2')
}

function checkAndroid() {
  const aapt2 = newestAapt2()
  const badging = run(aapt2, ['dump', 'badging', target])
  const id = /^package: name='([^']+)'/m.exec(badging)?.[1]
  if (id === CLI_APP_ID) pass(`app id ${id}`)
  else problem(`the app id is ${id ?? 'missing'}, not ${CLI_APP_ID}`)
  const launcher = /^launchable-activity: name='([^']+)'/m.exec(badging)?.[1]
  if (launcher) pass(`launcher activity ${launcher}`)
  else problem('no launcher activity')

  const manifest = run(aapt2, [
    'dump',
    'xmltree',
    '--file',
    'AndroidManifest.xml',
    target,
  ])
  if (new RegExp(`:scheme\\([^)]*\\)="${CLI_APP_SCHEME}"`).test(manifest)) {
    pass(`link scheme ${CLI_APP_SCHEME}`)
  } else {
    problem(`no intent filter for the scheme ${CLI_APP_SCHEME}`)
  }

  const entries = run('unzip', ['-Z1', target]).split('\n')
  for (const abi of values.abi.split(',')) {
    const libraries = entries.filter(
      (entry) => entry.startsWith(`lib/${abi}/`) && entry.endsWith('.so'),
    )
    if (libraries.length)
      pass(`${libraries.length} native libraries for ${abi}`)
    else problem(`no native library for ${abi}`)
  }
  const abis = new Set(
    entries.map((entry) => /^lib\/([^/]+)\//.exec(entry)?.[1]).filter(Boolean),
  )
  console.log(`  ABIs in the APK: ${[...abis].join(', ') || 'none'}`)
}

function plistValue(plist, key) {
  return run('plutil', ['-extract', key, 'raw', '-o', '-', plist]).trim()
}

/** The main program of the app, and each framework and dylib in it. */
function programsOf(app) {
  const executableOf = (bundle) => {
    const plist = path.join(bundle, 'Info.plist')
    return existsSync(plist)
      ? plistValue(plist, 'CFBundleExecutable')
      : path.basename(bundle, path.extname(bundle))
  }
  const programs = [path.join(app, executableOf(app))]
  const frameworks = path.join(app, 'Frameworks')
  if (!existsSync(frameworks)) return programs
  for (const name of readdirSync(frameworks)) {
    const item = path.join(frameworks, name)
    if (name.endsWith('.dylib')) programs.push(item)
    if (name.endsWith('.framework')) {
      programs.push(path.join(item, executableOf(item)))
    }
  }
  return programs
}

function checkIos() {
  const plist = path.join(target, 'Info.plist')
  const id = plistValue(plist, 'CFBundleIdentifier')
  if (id === CLI_APP_ID) pass(`bundle id ${id}`)
  else problem(`the bundle id is ${id}, not ${CLI_APP_ID}`)
  const scheme = plistValue(plist, 'CFBundleURLTypes.0.CFBundleURLSchemes.0')
  if (scheme === CLI_APP_SCHEME) pass(`link scheme ${scheme}`)
  else problem(`the link scheme is ${scheme}, not ${CLI_APP_SCHEME}`)

  for (const program of programsOf(target)) {
    const name = path.relative(target, program)
    const slices = run('lipo', ['-archs', program]).trim().split(/\s+/)
    const missing = SLICES.filter((slice) => !slices.includes(slice))
    if (missing.length) {
      problem(`${name} has ${slices.join(', ')}, no ${missing.join(', ')}`)
    } else {
      pass(`${name}: ${slices.join(', ')}`)
    }
  }
}

async function startOnSimulator() {
  const list = JSON.parse(run('xcrun', ['simctl', 'list', '--json']))
  const runtime = iosRuntime(list, values.ios)
  if (!runtime) throw new Error(`No available iOS ${values.ios} runtime.`)
  const udid = run('xcrun', [
    'simctl',
    'create',
    'loupe-cli-app-check',
    values.device,
    runtime.identifier,
  ]).trim()
  const logs = mkdtempSync(path.join(tmpdir(), 'loupe-cli-app-'))
  const stderr = path.join(logs, 'stderr.txt')
  try {
    run('xcrun', ['simctl', 'boot', udid])
    run('xcrun', ['simctl', 'bootstatus', udid, '-b'])
    run('xcrun', ['simctl', 'install', udid, target])
    const launched = run('xcrun', [
      'simctl',
      'launch',
      `--stdout=${path.join(logs, 'stdout.txt')}`,
      `--stderr=${stderr}`,
      udid,
      CLI_APP_ID,
    ])
    const pid = Number(/:\s*(\d+)/.exec(launched)?.[1])
    if (!pid) throw new Error(`simctl launch gave no process id: ${launched}`)
    await sleep(STILL_RUNNING_MS)
    // A simulator app is a process of the Mac, so signal 0 finds it.
    try {
      process.kill(pid, 0)
      pass(
        `the app runs on ${values.device} (${runtime.name}) ${STILL_RUNNING_MS} ms after its start`,
      )
    } catch {
      problem(`the app stopped within ${STILL_RUNNING_MS} ms of its start`)
      if (existsSync(stderr)) {
        console.log(
          readFileSync(stderr, 'utf8').split('\n').slice(-40).join('\n'),
        )
      }
    }
  } finally {
    spawnSync('xcrun', ['simctl', 'shutdown', udid])
    spawnSync('xcrun', ['simctl', 'delete', udid])
  }
}

console.log(`Checking ${target}`)
if (platform === 'android') checkAndroid()
if (platform === 'ios') {
  checkIos()
  if (problems === 0 && values.ios) {
    try {
      await startOnSimulator()
    } catch (error) {
      problem(error instanceof Error ? error.message : String(error))
    }
  }
}
if (problems > 0) {
  console.log(`${problems} problem(s).`)
  process.exit(1)
}
console.log('The app passes.')
