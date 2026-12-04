import { type FakeRun } from './fake-exec'
import { recordedText } from './fixtures'

const ADB = 'adb -s emulator-5554'
const SERVICE =
  'com.google.android.marvin.talkback/com.google.android.accessibility.selecttospeak.SelectToSpeakService'

/**
 * `dumpsys window displays` of API 36 in portrait with a tab of Chrome in
 * focus. No recorder round kept that dump with Chrome in front, so the
 * focus line of the recorded Settings dump changes here.
 */
export function chromeDisplays(): FakeRun {
  return {
    stdout: recordedText(
      'api-36/none/rotation-0/settings/dumpsys-window-displays.txt',
    ).replace(
      /mCurrentFocus=Window\{(\S+) u0 [^}]+\}/,
      'mCurrentFocus=Window{$1 u0 com.android.chrome/org.chromium.chrome.browser.ChromeTabbedActivity}',
    ),
  }
}

/**
 * The adb calls of `keepChromePage` on an emulator with the Android
 * Accessibility Suite and no service on: loupe turns Select to Speak on,
 * and puts the settings back.
 */
export function pageServiceRuns(): Record<string, FakeRun> {
  const secure = `${ADB} shell settings`
  return {
    [`${secure} get secure enabled_accessibility_services`]: {
      stdout: 'null\n',
    },
    [`${secure} get secure accessibility_enabled`]: { stdout: '0\n' },
    [`${ADB} shell pm path com.google.android.marvin.talkback`]: {
      stdout: 'package:/product/app/talkback/talkback.apk\n',
    },
    [`${secure} put secure enabled_accessibility_services ${SERVICE}`]: {},
    [`${secure} put secure accessibility_enabled 1`]: {},
    [`${secure} delete secure enabled_accessibility_services`]: {},
    [`${secure} put secure accessibility_enabled 0`]: {},
  }
}

/** The `settings` calls in `calls`, as `put …` and `delete …` lines. */
export function settingsChanges(
  calls: readonly { args: string[] }[],
): string[] {
  return calls
    .map((call) => call.args.join(' '))
    .filter((args) => /settings (put|delete)/.test(args))
    .map((args) => args.slice(args.indexOf('settings ') + 9))
}
