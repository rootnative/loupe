// The React Native CLI fixture (apps/probe-app-cli): its app id on both
// platforms, its link scheme, and its Metro. Shared by the scripts that
// check, install and open it. Run them from the root of the repository.

import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { mkdirSync, openSync } from 'node:fs'
import { createRequire } from 'node:module'
import path from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'

export const CLI_APP_ID = 'com.probeappcli'
export const CLI_APP_SCHEME = 'loupeprobe'
export const CLI_APP = path.resolve('apps/probe-app-cli')
export const CLI_PORT = 8081

/** Starts Metro of the fixture with `react-native start`, its log in `logFile`. */
export function startCliMetro(logFile) {
  mkdirSync(path.dirname(logFile), { recursive: true })
  const log = openSync(logFile, 'w')
  // The exports of react-native leave out cli.js; the CLI package has no
  // exports, so its bin resolves.
  const cli = createRequire(path.join(CLI_APP, 'package.json')).resolve(
    '@react-native-community/cli/build/bin.js',
  )
  return spawn(process.execPath, [cli, 'start', '--port', String(CLI_PORT)], {
    cwd: CLI_APP,
    env: { ...process.env, CI: '1' },
    stdio: ['ignore', log, log],
  })
}

/** Stops Metro, and waits until it has exited, so the port is free. */
export async function stopCliMetro(metro) {
  if (metro.exitCode !== null || metro.signalCode !== null) return
  metro.kill()
  await Promise.race([once(metro, 'exit'), sleep(10_000)])
}

/** Waits until Metro answers `/status`, for 3 minutes at most. */
export async function untilCliMetroRuns(metro) {
  const start = Date.now()
  for (;;) {
    if (metro.exitCode !== null)
      throw new Error('Metro stopped. See metro.log.')
    const status = await fetch(`http://127.0.0.1:${CLI_PORT}/status`)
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
