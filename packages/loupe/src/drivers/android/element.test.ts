import { describe, expect, it } from 'vitest'
import { byCommand, fakeContext } from '../../testing/fake-exec'
import { recorded, recordedText } from '../../testing/fixtures'
import { selectAndroidDevice } from './devices'
import { aimAndroid } from './element'

const ADB = 'adb -s emulator-5554'
const EXPO_GO = 'host.exp.exponent'
/** The smoke run's `/sheets` with the keyboard up (CI 47553623379, API 36). */
const SHEETS = 'api-36/smoke/keyboard-open'
/** 2.625 px per dp on the smoke run's emulator. */
const dp = (px: number) => px / 2.625

/**
 * The smoke run's emulator, with the keyboard from 1517 px. `tree` changes
 * the recorded tree: the app laid out each element above the keyboard.
 */
async function emulator(tree: (dump: string) => string = (dump) => dump) {
  const { context } = fakeContext(
    byCommand({
      'adb devices -l': recorded('api-36/host/adb-devices-l.txt'),
      [`${ADB} shell getprop`]: recorded('api-36/device/getprop.txt'),
      [`${ADB} shell dumpsys window displays`]: recorded(
        `${SHEETS}.dumpsys-window-displays.txt`,
      ),
      [`${ADB} exec-out uiautomator dump /dev/tty`]: {
        stdout: tree(recordedText(`${SHEETS}.ui-tty.txt`)),
      },
    }),
  )
  return selectAndroidDevice(context)
}

/** The tree with the Permission button at these bounds. */
const permissionAt = (bounds: string) => (dump: string) =>
  dump.replace(
    /(resource-id="open-permission"[^>]*bounds=")\[42,1349\]\[337,1475\]/,
    `$1${bounds}`,
  )

const PERMISSION = { selector: { by: 'id', value: 'open-permission' } } as const

describe('aimAndroid with the keyboard up (LT73 step 2)', () => {
  it('aims at an element above the keyboard as before', async () => {
    const aim = await aimAndroid(await emulator(), PERMISSION, EXPO_GO)

    expect(aim.point.x).toBeCloseTo(dp(189.5), 2)
    expect(aim.point.y).toBeCloseTo(dp(1412), 2)
  })

  it('aims at the part of an element above the keyboard', async () => {
    const target = await emulator(permissionAt('[42,1450][337,1576]'))
    const aim = await aimAndroid(target, PERMISSION, EXPO_GO)

    expect(aim.point.y).toBeCloseTo(dp((1450 + 1517) / 2), 2)
  })

  it('refuses an element that the keyboard covers, and points to scroll-to', async () => {
    const target = await emulator(permissionAt('[42,1600][337,1726]'))

    await expect(aimAndroid(target, PERMISSION, EXPO_GO)).rejects.toMatchObject(
      {
        code: 'element_not_found',
        message:
          'The element with the id "open-permission" is on the screen, but the keyboard covers it, so a touch there reaches the keyboard. Scroll it above the keyboard with scroll-to, then try again.',
      },
    )
  })
})
