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
const emulator = (tree: (dump: string) => string = (dump) => dump) =>
  emulatorWith(
    `${SHEETS}.dumpsys-window-displays.txt`,
    tree(recordedText(`${SHEETS}.ui-tty.txt`)),
  )

async function emulatorWith(display: string, dump: string) {
  const { context } = fakeContext(
    byCommand({
      'adb devices -l': recorded('api-36/host/adb-devices-l.txt'),
      [`${ADB} shell getprop`]: recorded('api-36/device/getprop.txt'),
      [`${ADB} shell dumpsys window displays`]: recorded(display),
      [`${ADB} exec-out uiautomator dump /dev/tty`]: { stdout: dump },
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

describe('aimAndroid with the keyboard up', () => {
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

describe('aimAndroid with a bar in the scroll view', () => {
  const aimAt = async (display: string, dump: string, value: string) =>
    aimAndroid(
      await emulatorWith(
        `${display}/dumpsys-window-displays.txt`,
        recordedText(dump),
      ),
      { selector: { by: 'text', value } },
    )

  // Android's share sheet: the bar with "Just once" and "Always" lies over
  // the end of the list (its drawing-order is higher).
  const aimInShareSheet = (value: string) =>
    aimAt(
      'api-36/none/rotation-3/settings',
      'api-36/extra/share.ui-tty.txt',
      value,
    )

  it('refuses a row that a bar covers, and names the bar', async () => {
    await expect(aimInShareSheet('Copy to clipboard')).rejects.toMatchObject({
      code: 'element_not_found',
      message: expect.stringContaining('such as a sticky header'),
    })
  })

  it('aims at a row above the bar, and at a button in the bar', async () => {
    const row = await aimInShareSheet('Chrome')
    const button = await aimInShareSheet('Always')

    expect(row.point.y).toBeCloseTo(dp((725 + 782) / 2), 2)
    expect(button.point.y).toBeCloseTo(dp((891 + 1017) / 2), 2)
  })

  // The tree gives the text of each card beside the card, not in it.
  it.each([
    ['rotation-0', 'Card 1'],
    ['rotation-0', 'Card 3'],
    ['rotation-1', 'Card 1'],
    ['rotation-1', 'Card 6'],
  ])(
    'aims at the text of a card at the edge, in %s: %s',
    async (step, card) => {
      const folder = `api-36/check/ltr/${step}`

      await expect(
        aimAt(folder, `${folder}/overflow-defect.ui-tty.txt`, card),
      ).resolves.toMatchObject({ element: { text: card } })
    },
  )
})
