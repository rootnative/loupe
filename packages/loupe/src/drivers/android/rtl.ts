import { LoupeError } from '../../core/errors'
import { type ExecResult } from '../../core/exec'
import { shellQuote } from './adb'
import { type AndroidTarget } from './devices'
import { startingUser } from './user'

/**
 * The shared preferences of React Native's I18nUtil, in the app's data
 * folder: `I18nManager.forceRTL` keeps its flag there, and the app reads it
 * at its next start.
 */
export const RTL_PREFS =
  'shared_prefs/com.facebook.react.modules.i18nmanager.I18nUtil.xml'
export const FORCE_RTL = 'RCTI18nUtil_forceRTL'

const PROLOG = "<?xml version='1.0' encoding='utf-8' standalone='yes' ?>"
const FRAME = /^(<\?xml\b.*|<map\s*\/?>|<\/map>)$/

/**
 * The preferences file with the forceRTL flag on, or with no flag for
 * off. The other entries stay. Undefined when no entry is left: then the
 * file goes, as React Native has it before any call.
 */
export function withForceRtl(
  text: string | undefined,
  on: boolean,
): string | undefined {
  const entries = (text ?? '')
    .split(/\r?\n/)
    .map((line) => line.trimEnd())
    .filter(
      (line) =>
        line.trim() !== '' &&
        !FRAME.test(line.trim()) &&
        !line.includes(`name="${FORCE_RTL}"`),
    )
  if (on) entries.push(`    <boolean name="${FORCE_RTL}" value="true" />`)
  if (entries.length === 0) return undefined
  return [PROLOG, '<map>', ...entries, '</map>', ''].join('\n')
}

/**
 * Runs a shell script as the app, in its data folder. `run-as` works only
 * for a debug build of an installed app.
 */
async function runAs(
  target: AndroidTarget,
  app: string,
  script: string,
): Promise<ExecResult> {
  const result = await target.adb.result([
    'shell',
    'run-as',
    app,
    'sh',
    '-c',
    shellQuote(script),
  ])
  const output = `${result.stdout.toString('utf8')}${result.stderr.toString('utf8')}`
  if (/not debuggable/i.test(output)) {
    throw new LoupeError(
      'unsupported',
      `${app} isn't a debug build, so loupe can't set its direction: Android lets loupe write the app's data only in a debug build.`,
    )
  }
  if (/unknown package/i.test(output)) {
    throw (
      (await startingUser(target)) ??
      new LoupeError(
        'no_handler',
        `${app} isn't installed on ${target.serial}.`,
      )
    )
  }
  return result
}

/** The preferences file of React Native's I18nUtil, or undefined with none. */
export async function readRtlPrefs(
  target: AndroidTarget,
  app: string,
): Promise<string | undefined> {
  const result = await runAs(target, app, `cat ${RTL_PREFS}`)
  return result.code === 0
    ? result.stdout.toString('utf8').replaceAll('\r\n', '\n')
    : undefined
}

/**
 * Sets React Native's forceRTL flag of the app, or removes it for off,
 * while the app is stopped. One `adb shell` writes the file, then loupe
 * reads it back: a write that returns before the device has written can't
 * slip through. Gives whether the file changed.
 */
export async function setForceRtlAndroid(
  target: AndroidTarget,
  app: string,
  on: boolean,
): Promise<boolean> {
  const before = await readRtlPrefs(target, app)
  const next = withForceRtl(before, on)
  if (next === before) return false
  const lines = next?.replace(/\n$/, '').split('\n') ?? []
  const script =
    next === undefined
      ? `rm -f ${RTL_PREFS}`
      : `mkdir -p shared_prefs && printf '%s\\n' ${lines.map(shellQuote).join(' ')} > ${RTL_PREFS} && chmod 660 ${RTL_PREFS}`
  const written = await runAs(target, app, script)
  if (written.code !== 0 || (await readRtlPrefs(target, app)) !== next) {
    throw new LoupeError(
      'tool_failed',
      `loupe couldn't write React Native's forceRTL flag of ${app} on ${target.serial}: ${written.stderr.toString('utf8').trim() || `exit ${written.code}`}.`,
    )
  }
  return true
}
