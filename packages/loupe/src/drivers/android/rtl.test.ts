import { describe, expect, it } from 'vitest'
import { CLI_APP, cliEmulator, prefsOnDevice } from '../../testing/cli-app'
import { recordedText } from '../../testing/fixtures'
import { selectAndroidDevice } from './devices'
import { setForceRtlAndroid, withForceRtl } from './rtl'

/** The files that React Native wrote after forceRTL(true) and (false), round 12. */
const RN_TRUE = recordedText('api-30/cli/rtl/1-force-rtl.prefs.xml')
const RN_FALSE = recordedText('api-30/cli/rtl/2-force-ltr.prefs.xml')
const ALLOW =
  "<?xml version='1.0' encoding='utf-8' standalone='yes' ?>\n<map>\n    <boolean name=\"RCTI18nUtil_allowRTL\" value=\"false\" />\n</map>\n"

describe('withForceRtl', () => {
  it("writes React Native's own file, byte for byte", () => {
    expect(withForceRtl(undefined, true)).toBe(RN_TRUE)
    expect(withForceRtl(RN_FALSE, true)).toBe(RN_TRUE)
    expect(withForceRtl('<map />\n', true)).toBe(RN_TRUE)
  })

  it('removes the file for off when no other entry is left', () => {
    expect(withForceRtl(RN_TRUE, false)).toBeUndefined()
    expect(withForceRtl(RN_FALSE, false)).toBeUndefined()
    expect(withForceRtl(undefined, false)).toBeUndefined()
  })

  it('keeps the entries of the app', () => {
    const on = withForceRtl(ALLOW, true)
    expect(on).toContain('name="RCTI18nUtil_allowRTL" value="false"')
    expect(on).toContain('name="RCTI18nUtil_forceRTL" value="true"')
    expect(withForceRtl(on, false)).toBe(ALLOW)
  })
})

describe('setForceRtlAndroid', () => {
  const target = (device: ReturnType<typeof prefsOnDevice>) =>
    selectAndroidDevice(cliEmulator(36, [], {}, device.handle).context)

  it('writes the file through run-as with its quotes intact, and reads it back', async () => {
    const device = prefsOnDevice()

    expect(await setForceRtlAndroid(await target(device), CLI_APP, true)).toBe(
      true,
    )
    expect(device.file()).toBe(RN_TRUE)
    expect(device.scripts).toEqual([
      expect.stringMatching(/^cat shared_prefs\//),
      expect.stringMatching(
        /^mkdir -p shared_prefs && printf .* && chmod 660 shared_prefs\//,
      ),
      expect.stringMatching(/^cat shared_prefs\//),
    ])
  })

  it('changes nothing when the flag is as asked', async () => {
    const device = prefsOnDevice(RN_TRUE)
    expect(await setForceRtlAndroid(await target(device), CLI_APP, true)).toBe(
      false,
    )
    expect(device.scripts).toHaveLength(1)
  })

  it('removes the file for off', async () => {
    const device = prefsOnDevice(RN_TRUE)
    expect(await setForceRtlAndroid(await target(device), CLI_APP, false)).toBe(
      true,
    )
    expect(device.file()).toBeUndefined()
  })

  it('gives unsupported for a release build', async () => {
    const device = prefsOnDevice(undefined, { notDebuggable: true })
    await expect(
      setForceRtlAndroid(await target(device), CLI_APP, true),
    ).rejects.toMatchObject({
      code: 'unsupported',
      message: expect.stringContaining("isn't a debug build"),
    })
  })
})
