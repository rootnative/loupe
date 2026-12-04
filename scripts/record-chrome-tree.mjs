// Recorder round 14 (MW.3i.4): when does Chrome's accessibility tree hold
// the web page? In a sweep of the probe app's web build, about 40 % of the
// screens had no node of the page on any read for 11 s, though Chrome drew
// the page (CI 47315379180). This round opens each pattern page and dumps
// the tree again and again for 15 s, in these modes:
//
// - same-tab: each link with loupe's application id, so Chrome reuses one
//   tab, as `open-url` does since MW.3g.
// - new-tab: each link with no id: a new tab for each, as in round 13.
// - forced: as same-tab, with Chrome started with
//   --force-renderer-accessibility (its command-line file, and Chrome as
//   the debug app).
// - service: as same-tab, with an accessibility service of the image on
//   (Select to Speak), when the image has one.
//
// Round 14b (set `b`; round 14 is set `a`): ways to keep the page in the
// tree, or to bring it back, after round 14 showed that Chrome drops it
// about 8 s after a link unless an accessibility service stays on:
//
// - setting: as same-tab, with `accessibility_enabled` 1 and no service.
// - keepalive: as same-tab, while `uiautomator events` runs: a connection
//   that stays. A dump can fail beside it; its output says so.
// - reload-key: each link, 10 s with no read, one read, the F5 key, then
//   the reads.
// - reload-link: the same, with the link once more in place of the key.
//
// For each dump it writes the time since the link, whether the tree has
// the WebView node, the probe's label and the page's caption, and the node
// count. A page that never comes gets the link once more. A mode that
// can't run is data. The script fails only when the first page doesn't
// show.
//
// One booted emulator with a clean system image, after `pnpm install` and
// the build. Usage: node scripts/record-chrome-tree.mjs <out> [runtime] [a|b]

import { spawn, spawnSync } from 'node:child_process'
import { mkdirSync, openSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import { ADB, adbText, capture, dumpUi, loupe } from './lib/recorder.mjs'
import {
  BROWSER_APPS,
  PAGE,
  PATTERNS,
  reachPage,
  startMetro,
  stopMetro,
  VARIANTS,
  warm,
} from './lib/web-smoke.mjs'

const [outArg, runtimeName = 'rnw', set = 'a'] = process.argv.slice(2)
if (!outArg) {
  console.error(
    'Usage: node scripts/record-chrome-tree.mjs <out> [runtime] [a|b]',
  )
  process.exit(2)
}
const out = path.resolve(outArg)
mkdirSync(out, { recursive: true })

const CHROME = BROWSER_APPS.chrome
const WATCH_MS = 15_000
// Longer than the 8 s after which Chrome drops the page (round 14).
const LATE_MS = 10_000
const SERVICE =
  'com.google.android.marvin.talkback/com.google.android.accessibility.selecttospeak.SelectToSpeakService'
const runtime =
  runtimeName === 'rootnative'
    ? { name: 'rootnative', env: { PROBE_APP_WEB: 'rootnative' } }
    : { name: 'rnw', env: {} }

const summary = []
const say = (line) => {
  summary.push(line)
  console.log(line)
}

const shell = (...args) => adbText(['shell', ...args]).trim()

function openLink(url, sameTab) {
  return shell(
    'am',
    'start',
    '-W',
    '-a',
    'android.intent.action.VIEW',
    '-d',
    `'${url}'`,
    ...(sameTab ? ['--es', 'com.android.browser.application_id', 'loupe'] : []),
    '-p',
    CHROME,
  )
}

/** One dump, and what it holds. */
function read(started, caption) {
  const at = Date.now()
  const dump = dumpUi()
  return {
    dump,
    t: at - started,
    ms: Date.now() - at,
    nodes: dump.match(/<node /g)?.length ?? 0,
    page: dump.includes('android.webkit.WebView'),
    probe: dump.includes('loupe:'),
    caption: dump.includes(caption),
    // What a dump with no tree says, for example beside another connection.
    said: dump.includes('<node ') ? undefined : dump.trim().slice(0, 120),
  }
}

const mark = ({ t, ms, nodes, page, probe, caption, said }) =>
  `${t}+${ms}ms ${nodes}n ${page ? 'P' : '-'}${probe ? 'L' : '-'}${caption ? 'C' : '-'}${said === undefined ? '' : ` ${JSON.stringify(said)}`}`

/**
 * Opens one page, and watches the tree for WATCH_MS. With `late`, it first
 * waits LATE_MS with no read, reads once, runs `late`, and watches from
 * there.
 */
async function watch(dir, pattern, variant, sameTab, late) {
  const route = `/${pattern}/${variant}`
  const caption = `${pattern} · ${variant}`
  let started = Date.now()
  const start = openLink(`${PAGE}${route}`, sameTab)
  let before
  if (late) {
    await sleep(LATE_MS)
    before = read(started, caption)
    started = Date.now()
    late(`${PAGE}${route}`)
  }
  const reads = []
  while (Date.now() - started < WATCH_MS) {
    reads.push(read(started, caption))
    await sleep(500)
  }
  const last = reads.at(-1)
  const name = `${pattern}-${variant}`
  writeFileSync(path.join(dir, `${name}.last.ui.xml`), last.dump)
  const first = reads.find((one) => one.page && one.probe)
  const lost =
    first !== undefined &&
    reads.slice(reads.indexOf(first)).some((one) => !one.page)
  const lines = [
    `${route}: ${/LaunchState: (\w+)/.exec(start)?.[1] ?? '?'}, ${/TotalTime: (\d+)/.exec(start)?.[1] ?? '?'} ms; page ${first ? `at ${first.t} ms` : 'never'}${lost ? ', then lost' : ''}`,
    ...(before ? [`  before: ${mark(before)}`] : []),
    `  ${reads.map(mark).join(' | ')}`,
  ]
  let again
  if (!first) {
    capture(path.join(dir, `${name}.never.png`), [
      'exec-out',
      'screencap',
      '-p',
    ])
    const reopened = Date.now()
    openLink(`${PAGE}${route}`, sameTab)
    const more = []
    for (let i = 0; i < 4; i += 1) {
      more.push(read(reopened, caption))
      await sleep(500)
    }
    again = more.some((one) => one.page && one.probe)
    lines.push(`  link again: ${more.map(mark).join(' | ')}`)
  }
  return { route, first: first?.t, lost, again, lines }
}

async function mode(name, sameTab, late) {
  const dir = path.join(out, name)
  mkdirSync(dir, { recursive: true })
  capture(path.join(dir, 'dumpsys-accessibility.txt'), [
    'shell',
    'dumpsys',
    'accessibility',
  ])
  const lines = []
  const results = []
  for (const pattern of PATTERNS) {
    for (const variant of VARIANTS) {
      const result = await watch(dir, pattern, variant, sameTab, late)
      results.push(result)
      lines.push(...result.lines)
    }
  }
  writeFileSync(path.join(dir, 'log.txt'), `${lines.join('\n')}\n`)
  const shown = results.filter((result) => result.first !== undefined)
  const times = shown.map((result) => result.first).sort((a, b) => a - b)
  const never = results.filter((result) => result.first === undefined)
  say(`== ${name}`)
  say(
    `page in the tree: ${shown.length} of ${results.length}; first at ${times[0] ?? '-'} to ${times.at(-1) ?? '-'} ms (median ${times[Math.floor(times.length / 2)] ?? '-'})`,
  )
  say(
    `never in ${WATCH_MS} ms: ${never.map((result) => `${result.route}${result.again ? ' (came with the link again)' : ' (not with the link again)'}`).join(', ') || 'none'}`,
  )
  say(
    `lost after it showed: ${
      results
        .filter((result) => result.lost)
        .map((result) => result.route)
        .join(', ') || 'none'
    }`,
  )
  for (const line of lines) console.log(line)
}

const metro = startMetro(runtime, path.join(out, 'metro.log'))
let failed = false
try {
  await warm()
  say(`== device`)
  say(
    `Chrome ${/versionName=(\S+)/.exec(shell('dumpsys', 'package', CHROME))?.[1] ?? '?'}, API ${shell('getprop', 'ro.build.version.sdk')}, runtime ${runtime.name}`,
  )
  const reached = reachPage({
    loupe,
    app: CHROME,
    deviceArgs: [],
    note: say,
  })
  if (!reached) {
    say('The first page did not show.')
    failed = true
  } else {
    if (set !== 'b') {
      await mode('same-tab', true)
      await mode('new-tab', false)

      // Chrome reads this file only as the debug app (or on a rooted build).
      shell(
        `echo 'chrome --force-renderer-accessibility' > /data/local/tmp/chrome-command-line`,
      )
      shell('settings', 'put', 'global', 'debug_app', CHROME)
      shell('am', 'force-stop', CHROME)
      say(
        `forced: command line ${JSON.stringify(shell('cat', '/data/local/tmp/chrome-command-line'))}, debug app ${shell('settings', 'get', 'global', 'debug_app')}`,
      )
      await mode('forced', true)
      shell('rm', '/data/local/tmp/chrome-command-line')
      shell('settings', 'delete', 'global', 'debug_app')
      shell('am', 'force-stop', CHROME)

      const hasService = shell('pm', 'list', 'packages').includes(
        'com.google.android.marvin.talkback',
      )
      if (hasService) {
        const before = shell(
          'settings',
          'get',
          'secure',
          'enabled_accessibility_services',
        )
        shell(
          'settings',
          'put',
          'secure',
          'enabled_accessibility_services',
          SERVICE,
        )
        shell('settings', 'put', 'secure', 'accessibility_enabled', '1')
        await sleep(3000)
        say(
          `service: enabled ${shell('settings', 'get', 'secure', 'enabled_accessibility_services')} (before: ${before})`,
        )
        capture(path.join(out, 'service.png'), ['exec-out', 'screencap', '-p'])
        await mode('service', true)
        shell('settings', 'delete', 'secure', 'enabled_accessibility_services')
        shell('settings', 'put', 'secure', 'accessibility_enabled', '0')
      } else {
        say('== service')
        say('The image has no com.google.android.marvin.talkback: not run.')
      }
    } else {
      shell('settings', 'put', 'secure', 'accessibility_enabled', '1')
      say(
        `setting: accessibility_enabled ${shell('settings', 'get', 'secure', 'accessibility_enabled')}, services ${shell('settings', 'get', 'secure', 'enabled_accessibility_services')}`,
      )
      await mode('setting', true)
      shell('settings', 'put', 'secure', 'accessibility_enabled', '0')

      const events = openSync(path.join(out, 'uiautomator-events.txt'), 'w')
      const keeper = spawn(ADB, ['shell', 'uiautomator', 'events'], {
        stdio: ['ignore', events, events],
      })
      await sleep(3000)
      say(
        `keepalive: uiautomator events ${keeper.exitCode === null ? 'runs' : `ended with ${keeper.exitCode}`}`,
      )
      await mode('keepalive', true)
      say(
        `keepalive: at the end, uiautomator events ${keeper.exitCode === null ? 'still runs' : `ended with ${keeper.exitCode}`}`,
      )
      keeper.kill()
      shell('pkill', '-f', 'uiautomator')

      await mode('reload-key', true, () =>
        shell('input', 'keyevent', 'KEYCODE_F5'),
      )
      await mode('reload-link', true, (url) => openLink(url, true))
    }
  }
} catch (error) {
  say(`error: ${error instanceof Error ? error.stack : error}`)
  failed = true
} finally {
  await stopMetro(metro)
  writeFileSync(path.join(out, 'summary.txt'), `${summary.join('\n')}\n`)
  spawnSync(ADB, ['shell', 'am', 'force-stop', CHROME])
}
process.exit(failed ? 1 : 0)
