import {
  byCommand,
  type FakeCall,
  type FakeRun,
  fakeContext,
} from './fake-exec'
import { focusOn } from './expo-go'
import { recorded, recordedText } from './fixtures'
import { pngHeader } from './png'

export const ADB = 'adb -s emulator-5554'
/** The React Native CLI fixture: apps/probe-app-cli. */
export const CLI_APP = 'com.probeappcli'
const MAIN = `${CLI_APP}/${CLI_APP}.MainActivity`

/**
 * Round 10's dump of the probe app on /appstate in Expo Go, as the probe
 * app CLI shows it: its package, and the probe on `route` in `direction`.
 */
export function cliDump(
  level: 30 | 36,
  route = '/appstate',
  direction: 'ltr' | 'rtl' = 'ltr',
): FakeRun {
  return {
    stdout: recordedText(`api-${level}/expo/open/shown.ui-tty.txt`)
      .replaceAll('host.exp.exponent', CLI_APP)
      .replace('"route":"/appstate"', `"route":"${route}"`)
      .replace('"direction":"ltr"', `"direction":"${direction}"`),
  }
}

/**
 * An emulator with the probe app CLI in front, and round 12's output of
 * the app: its package dump, its launcher activity, and a cold start for
 * each `am start`. Each force-stop succeeds, and `pidof` finds no process
 * after it. `handle` answers a call first, when it gives a run.
 */
export function cliEmulator(
  level: 30 | 36,
  dumps: readonly FakeRun[],
  runs: Readonly<Record<string, FakeRun | readonly FakeRun[]>> = {},
  handle: (call: FakeCall) => FakeRun | undefined = () => undefined,
) {
  const table = byCommand({
    'adb devices -l': recorded(`api-${level}/host/adb-devices-l.txt`),
    [`${ADB} shell getprop`]: recorded(`api-${level}/device/getprop.txt`),
    [`${ADB} shell dumpsys package ${CLI_APP}`]: recorded(
      `api-${level}/cli/device/dumpsys-package.txt`,
    ),
    [`${ADB} shell cmd package resolve-activity --brief ${CLI_APP}`]: recorded(
      `api-${level}/cli/device/resolve-activity.txt`,
    ),
    [`${ADB} reverse tcp:8081 tcp:8081`]: {},
    [`${ADB} shell dumpsys window displays`]: focusOn(level, MAIN),
    [`${ADB} exec-out uiautomator dump /dev/tty`]: dumps,
    [`${ADB} exec-out screencap -p`]: { stdout: pngHeader(1080, 2400) },
    [`${ADB} shell pidof ${CLI_APP}`]: { code: 1 },
    ...runs,
  })
  return fakeContext((call) => {
    const handled = handle(call)
    if (handled) return handled
    if (call.args.includes('force-stop')) return {}
    if (call.args.includes('am') && call.args.includes('start')) {
      return recorded(`api-${level}/cli/start/am-start-1.txt`)
    }
    return table(call)
  })
}

/** The value of a `shellQuote` word: `'it'\''s'` gives `it's`. */
const unquote = (word: string) => word.slice(1, -1).replaceAll(`'\\''`, `'`)

/**
 * React Native's preferences file of the app, as `run-as` sees it: `cat`,
 * `rm -f`, and the `printf` that loupe writes it with, read as the shell of
 * the device reads its quoted words. With `notDebuggable`, each `run-as`
 * fails as for a release build.
 */
export function prefsOnDevice(
  initial?: string,
  { notDebuggable = false } = {},
) {
  let file = initial
  const scripts: string[] = []
  const handle = (call: FakeCall): FakeRun | undefined => {
    if (!call.args.includes('run-as')) return undefined
    if (notDebuggable) {
      return { code: 1, stderr: `run-as: package not debuggable: ${CLI_APP}\n` }
    }
    const script = unquote(call.args.at(-1) ?? '')
    scripts.push(script)
    if (script.startsWith('cat ')) {
      return file === undefined
        ? { code: 1, stderr: 'cat: No such file or directory\n' }
        : { stdout: file }
    }
    if (script.startsWith('rm -f ')) {
      file = undefined
      return {}
    }
    const printf = /printf '%s\\n' (.*) > shared_prefs\//.exec(script)
    if (printf) {
      const words = [...(printf[1] ?? '').matchAll(/'(?:[^']|'\\'')*'/g)]
      file = words.map(([word]) => `${unquote(word)}\n`).join('')
      return {}
    }
    return { code: 2, stderr: `The fake doesn't run: ${script}\n` }
  }
  return { handle, file: () => file, scripts }
}
