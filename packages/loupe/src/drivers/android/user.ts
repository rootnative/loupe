import { LoupeError } from '../../core/errors'
import { type AndroidTarget } from './devices'
import { type SdkTool } from './sdk-tool'

/** The states of an Android user, as `am get-started-user-state` names them. */
const USER_STATE =
  /\b(BOOTING|RUNNING_LOCKED|RUNNING_UNLOCKING|RUNNING_UNLOCKED|STOPPING|SHUTDOWN)\b/

/** The state in the output of `am get-started-user-state`, or undefined. */
export function parseUserState(text: string): string | undefined {
  return USER_STATE.exec(text)?.[1]
}

/** The state of user 0, or undefined when loupe can't read it. */
export async function readUserState(
  adb: Pick<SdkTool, 'text'>,
): Promise<string | undefined> {
  try {
    return parseUserState(
      await adb.text(['shell', 'am', 'get-started-user-state', '0']),
    )
  } catch {
    return undefined
  }
}

/**
 * The error for a device whose boot ended but whose user still starts:
 * until the user is RUNNING_UNLOCKED, Android opens only the apps that run
 * before an unlock, such as Settings, and no link to Expo Go or Chrome.
 */
export function userNotUnlocked(serial: string, state: string): LoupeError {
  return new LoupeError(
    'device_unavailable',
    `${serial} has booted, but its user is ${state}, not RUNNING_UNLOCKED. Until then, Android opens only a few system apps. Wait until the start ends, or unlock the device once, then try again.`,
  )
}

/**
 * The error to give in place of `no_handler` when the user of the device
 * still starts, or undefined when it runs or loupe can't tell. A user that
 * still starts hides each app that doesn't run before an unlock, so
 * `no_handler` would send the agent to install an app that is there.
 */
export async function startingUser(
  target: AndroidTarget,
): Promise<LoupeError | undefined> {
  const state = await readUserState(target.adb)
  return state === undefined || state === 'RUNNING_UNLOCKED'
    ? undefined
    : userNotUnlocked(target.serial, state)
}
