import { describe, expect, it } from 'vitest'
import { LoupeError } from '../../core/errors'
import { byCommand, fakeContext } from '../../testing/fake-exec'
import { recorded } from '../../testing/fixtures'
import {
  CHROME_FLOOR,
  chromeFloorWarning,
  majorOf,
  readChromeVersion,
} from './chrome'
import { selectAndroidDevice } from './devices'

const ADB = 'adb -s emulator-5554'
const DUMP = `${ADB} shell dumpsys package com.android.chrome`

function emulator(dump: { stdout: string } | LoupeError) {
  const { context } = fakeContext(
    byCommand({
      'adb devices -l': recorded('api-36/host/adb-devices-l.txt'),
      [`${ADB} shell getprop`]: recorded('api-36/device/getprop.txt'),
      [DUMP]: dump,
    }),
  )
  return () => selectAndroidDevice(context)
}

describe('majorOf', () => {
  it.each([
    ['133.0.6943.137', 133],
    ['83.0.4103.106', 83],
    ['beta', undefined],
  ])('gives %j: %j', (version, major) => {
    expect(majorOf(version)).toBe(major)
  })
})

describe('chromeFloorWarning', () => {
  // Recorder round 13: API 30's image has Chrome 83, and the probe app's
  // web build showed a blank page there; API 36's has Chrome 133.
  it('warns below the floor only', () => {
    expect(CHROME_FLOOR).toBe(85)
    expect(chromeFloorWarning('83.0.4103.106')).toContain(
      'needs Chrome 85 or later',
    )
    expect(chromeFloorWarning('85.0.4183.81')).toBeUndefined()
    expect(chromeFloorWarning('133.0.6943.137')).toBeUndefined()
    expect(chromeFloorWarning(undefined)).toBeUndefined()
  })
})

describe('readChromeVersion', () => {
  it('takes the first version name: the update over the system image', async () => {
    const target = emulator({
      stdout:
        'Packages:\n  Package [com.android.chrome]\n    versionName=133.0.6943.137\nHidden system packages:\n  Package [com.android.chrome]\n    versionName=83.0.4103.106\n',
    })

    expect(await readChromeVersion(await target())).toBe('133.0.6943.137')
  })

  it("gives undefined when it can't read the dump", async () => {
    const target = emulator(new LoupeError('tool_failed', 'dumpsys failed'))

    expect(await readChromeVersion(await target())).toBeUndefined()
  })
})
