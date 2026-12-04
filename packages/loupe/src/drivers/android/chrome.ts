import { LoupeError } from '../../core/errors'
import { type AndroidTarget } from './devices'

export const CHROME = 'com.android.chrome'

/**
 * The oldest Chrome that runs the web build of an Expo SDK 58 app. Expo's
 * web runtime uses logical assignment (`??=`), which Chrome parses from 85
 * on; an older Chrome shows a blank page (MW.3h: the probe app's dev
 * bundles on react-native-web and on @rootnative/web, and recorder round 13
 * on API 30, whose image has Chrome 83).
 */
export const CHROME_FLOOR = 85

/** The major version of a version name, such as 133 of 133.0.6943.137. */
export function majorOf(version: string): number | undefined {
  const major = /^(\d+)\./.exec(version)?.[1]
  return major === undefined ? undefined : Number(major)
}

/**
 * The version name of the Chrome that runs on the device: the first one
 * that `dumpsys package` gives, which is the update when there is one.
 * Undefined when loupe can't read it.
 */
export async function readChromeVersion(
  target: AndroidTarget,
): Promise<string | undefined> {
  try {
    const dump = await target.adb.text(['shell', 'dumpsys', 'package', CHROME])
    return /versionName=(\S+)/.exec(dump)?.[1]
  } catch (error) {
    if (error instanceof LoupeError) return undefined
    throw error
  }
}

/** The warning for a Chrome older than `CHROME_FLOOR`, else undefined. */
export function chromeFloorWarning(
  version: string | undefined,
): string | undefined {
  const major = version === undefined ? undefined : majorOf(version)
  if (major === undefined || major >= CHROME_FLOOR) return undefined
  return `Chrome on this device is ${version}, but the web build of an Expo SDK 58 app needs Chrome ${CHROME_FLOOR} or later: an older Chrome shows a blank page. Use an emulator with a newer Chrome, such as the image of API 36.`
}
