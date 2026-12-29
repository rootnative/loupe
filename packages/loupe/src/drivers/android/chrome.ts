import { LoupeError } from '../../core/errors'
import { type AndroidTarget } from './devices'

export const CHROME = 'com.android.chrome'

/**
 * The oldest Chrome that runs the web build of an Expo SDK 58 app. Expo's
 * web runtime uses logical assignment (`??=`), which Chrome parses from 85
 * on; an older Chrome shows a blank page (seen with the probe app's dev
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

/**
 * The accessibility service that loupe turns on to keep a web page in
 * Chrome's tree: Select to Speak of the Android Accessibility Suite, which
 * does nothing until the user starts it. With no service on, Chrome takes
 * the page out of its tree about 5 s after a uiautomator connection ends,
 * and a later read finds no page, an empty one, or the page before
 * (recorder rounds 14 and 14b). With a service on, the page stays.
 */
export const PAGE_SERVICE_PACKAGE = 'com.google.android.marvin.talkback'
export const PAGE_SERVICE = `${PAGE_SERVICE_PACKAGE}/com.google.android.accessibility.selecttospeak.SelectToSpeakService`

const SERVICES = 'enabled_accessibility_services'
const ENABLED = 'accessibility_enabled'

export interface KeptPage {
  /** True when an accessibility service is on now. */
  on: boolean
  /** Why loupe didn't turn a service on. */
  why?: string
  /** Puts the settings back as they were. Nothing to do when loupe changed none. */
  restore(): Promise<void>
}

async function setting(target: AndroidTarget, name: string): Promise<string> {
  const value = await target.adb.text([
    'shell',
    'settings',
    'get',
    'secure',
    name,
  ])
  const text = value.trim()
  return text === 'null' ? '' : text
}

/**
 * Turns an accessibility service on, so Chrome keeps the web page in its
 * tree, and gives the way back. It changes nothing when a service is on
 * already, on a real device (loupe changes no accessibility setting of a
 * phone), and on a device with no Android Accessibility Suite.
 */
export async function keepChromePage(target: AndroidTarget): Promise<KeptPage> {
  const none = async () => {}
  const services = await setting(target, SERVICES)
  if (services !== '') return { on: true, restore: none }
  if (target.kind === 'device') {
    return {
      on: false,
      why: `Chrome takes a web page out of its tree while no accessibility service is on, and loupe turns none on on a real device. To check a page on ${target.serial}, turn on an accessibility service yourself, for example Select to Speak (Settings, Accessibility), then try again.`,
      restore: none,
    }
  }
  const installed = await target.adb.result([
    'shell',
    'pm',
    'path',
    PAGE_SERVICE_PACKAGE,
  ])
  if (!installed.stdout.toString('utf8').includes('package:')) {
    return {
      on: false,
      why: `Chrome takes a web page out of its tree while no accessibility service is on, and ${target.serial} has no Android Accessibility Suite (${PAGE_SERVICE_PACKAGE}) for loupe to turn on. Use an emulator image with Google APIs.`,
      restore: none,
    }
  }
  const enabled = await setting(target, ENABLED)
  const put = (name: string, value: string) =>
    target.adb.run(['shell', 'settings', 'put', 'secure', name, value])
  await put(SERVICES, PAGE_SERVICE)
  await put(ENABLED, '1')
  return {
    on: true,
    restore: async () => {
      await target.adb.run(['shell', 'settings', 'delete', 'secure', SERVICES])
      await put(ENABLED, enabled === '' ? '0' : enabled)
    },
  }
}
