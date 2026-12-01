import { describe, expect, it } from 'vitest'
import {
  type FakeCall,
  type FakeRun,
  fakeContext,
} from '../../testing/fake-exec'
import { type IosTarget } from '../select'
import { setForceRtlIos } from './rtl'

const TARGET: IosTarget = {
  udid: 'AAAAAAAA-0000-4000-8000-000000000001',
  name: 'iPhone 16 Pro',
  os: 'iOS 18.6',
}
const APP = 'com.probeappcli'
const DATA = '/Sims/data/Containers/Data/Application/DEF'
const DOMAIN = `${DATA}/Library/Preferences/${APP}`

/**
 * A simulator with the app's defaults: `simctl spawn … defaults` reads,
 * writes and deletes keys of the domain that names the app's plist by path.
 */
function simulator(initial?: '0' | '1', { installed = true } = {}) {
  let flag = initial
  const { context, calls } = fakeContext((call: FakeCall): FakeRun => {
    if (call.args[1] === 'get_app_container') {
      return installed
        ? { stdout: `${DATA}\n` }
        : { code: 2, stderr: 'No such app.' }
    }
    const [, , , tool, verb, domain, key, , value] = call.args
    if (
      tool !== 'defaults' ||
      domain !== DOMAIN ||
      key !== 'RCTI18nUtil_forceRTL'
    ) {
      return { code: 2, stderr: `unexpected: ${call.args.join(' ')}` }
    }
    if (verb === 'read') {
      return flag === undefined
        ? { code: 1, stderr: 'The domain/default pair does not exist.' }
        : { stdout: `${flag}\n` }
    }
    if (verb === 'write') {
      flag = value === 'YES' ? '1' : '0'
      return {}
    }
    flag = undefined
    return {}
  })
  return { context, calls, flag: () => flag }
}

describe('setForceRtlIos', () => {
  it("writes the flag through the path of the app's plist, and reads it back", async () => {
    const { context, calls, flag } = simulator()

    expect(await setForceRtlIos(context, TARGET, APP, true)).toBe(true)
    expect(flag()).toBe('1')
    expect(calls.map(({ args }) => args.slice(3).join(' '))).toEqual([
      `${APP} data`,
      `defaults read ${DOMAIN} RCTI18nUtil_forceRTL`,
      `defaults write ${DOMAIN} RCTI18nUtil_forceRTL -bool YES`,
      `defaults read ${DOMAIN} RCTI18nUtil_forceRTL`,
    ])
  })

  it('deletes the key for off, and changes nothing with no key', async () => {
    const on = simulator('1')
    expect(await setForceRtlIos(on.context, TARGET, APP, false)).toBe(true)
    expect(on.flag()).toBeUndefined()

    const none = simulator()
    expect(await setForceRtlIos(none.context, TARGET, APP, false)).toBe(false)
  })

  it('takes an explicit 0 as a flag to delete for off', async () => {
    const { context, flag } = simulator('0')
    expect(await setForceRtlIos(context, TARGET, APP, false)).toBe(true)
    expect(flag()).toBeUndefined()
  })

  it('gives no_handler for an app that is not installed', async () => {
    const { context } = simulator(undefined, { installed: false })
    await expect(
      setForceRtlIos(context, TARGET, APP, true),
    ).rejects.toMatchObject({ code: 'no_handler' })
  })
})
