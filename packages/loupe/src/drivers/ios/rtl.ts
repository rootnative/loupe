import { type CommandContext } from '../../core/context'
import { LoupeError } from '../../core/errors'
import { type IosTarget } from '../select'
import { createSimctl } from './simctl'

/** React Native's key of `I18nManager.forceRTL` in the app's defaults. */
export const FORCE_RTL = 'RCTI18nUtil_forceRTL'

/**
 * The app's defaults, as `defaults` names them by path: its plist in its
 * data container, with no `.plist`. cfprefsd keeps the app's defaults by
 * that path, and the file can lag behind it. `defaults` with the bundle id
 * reads another plist.
 */
async function defaultsDomain(
  context: CommandContext,
  target: IosTarget,
  app: string,
): Promise<string> {
  let data: string
  try {
    data = (
      await createSimctl(context).text([
        'get_app_container',
        target.udid,
        app,
        'data',
      ])
    ).trim()
  } catch (error) {
    if (error instanceof LoupeError && error.code === 'tool_failed') {
      throw new LoupeError(
        'no_handler',
        `${app} isn't installed on ${target.name}.`,
        { cause: error },
      )
    }
    throw error
  }
  return `${data}/Library/Preferences/${app}`
}

/** The flag in the app's defaults: `1`, `0`, or undefined with none. */
async function readFlag(
  context: CommandContext,
  target: IosTarget,
  domain: string,
): Promise<string | undefined> {
  try {
    return (
      await createSimctl(context).text([
        'spawn',
        target.udid,
        'defaults',
        'read',
        domain,
        FORCE_RTL,
      ])
    ).trim()
  } catch (error) {
    // `defaults read` of a key that isn't there exits 1.
    if (error instanceof LoupeError && error.code === 'tool_failed') {
      return undefined
    }
    throw error
  }
}

/**
 * Sets React Native's forceRTL flag of the app, or removes it for off,
 * while the app is stopped, then reads it back. Gives whether it changed.
 */
export async function setForceRtlIos(
  context: CommandContext,
  target: IosTarget,
  app: string,
  on: boolean,
): Promise<boolean> {
  const domain = await defaultsDomain(context, target, app)
  const before = await readFlag(context, target, domain)
  if (on ? before === '1' : before === undefined) return false
  await createSimctl(context).text(
    on
      ? [
          'spawn',
          target.udid,
          'defaults',
          'write',
          domain,
          FORCE_RTL,
          '-bool',
          'YES',
        ]
      : ['spawn', target.udid, 'defaults', 'delete', domain, FORCE_RTL],
  )
  const after = await readFlag(context, target, domain)
  if (on ? after !== '1' : after !== undefined) {
    throw new LoupeError(
      'tool_failed',
      `loupe couldn't ${on ? 'set' : 'remove'} React Native's forceRTL flag of ${app} on ${target.name}: the app's defaults give ${after ?? 'none'}.`,
    )
  }
  return true
}
