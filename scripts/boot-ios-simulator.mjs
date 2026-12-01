// Makes a new iOS simulator, starts its boot, and prints its UDID. The boot
// goes on after the script ends. The macOS jobs of the CI workflow run it
// first, so the simulator boots while the job installs and builds. Then
// `--udid` gives it to `scripts/ios-smoke.mjs` or
// `scripts/cli-app-smoke.mjs ios`, which wait for the end of the boot,
// and delete the simulator at their end.
//
// It needs Node.js and Xcode only, so it runs before `pnpm install`.
// DEVELOPER_DIR picks the Xcode.
//
// Usage: node scripts/boot-ios-simulator.mjs <name> --ios <version>
//          --device <name>

import { spawn } from 'node:child_process'
import { parseArgs } from 'node:util'
import { iosSimulator } from './lib/ios.mjs'

const { positionals, values } = parseArgs({
  allowPositionals: true,
  options: {
    ios: { type: 'string' },
    device: { type: 'string' },
  },
})
const [name] = positionals
if (!name || !values.ios || !values.device) {
  console.error(
    'Usage: node scripts/boot-ios-simulator.mjs <name> --ios <version> --device <name>',
  )
  process.exit(2)
}

const { udid } = iosSimulator({
  name,
  device: values.device,
  version: values.ios,
})
spawn('xcrun', ['simctl', 'boot', udid], {
  detached: true,
  stdio: 'ignore',
}).unref()
console.log(udid)
