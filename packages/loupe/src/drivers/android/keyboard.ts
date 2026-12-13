import { LoupeError } from '../../core/errors'
import { type Waited } from '../../core/wait'
import { type AndroidTarget } from './devices'
import { parseSoftKeyboard, type SoftKeyboard } from './parse'

/**
 * The warning when Android asked the soft keyboard to show, but the
 * keyboard shows no keys. An emulator that started with
 * `-no-window` listed a hardware keyboard in `dumpsys input`, and Gboard
 * showed no keys until `show_ime_with_hard_keyboard` was 1.
 */
const HIDDEN_KEYS_WARNING =
  'Android asked the soft keyboard to show, but the keyboard shows no keys, so a check now sees the screen with no keyboard. Android does this when it sees a hardware keyboard. To show the keys, run "adb shell settings put secure show_ime_with_hard_keyboard 1", then tap the field again. Put back 0 after the check.'

/**
 * The warning when the keyboard is in its full-screen mode. The AOSP
 * keyboard used it in landscape on an Android 16 emulator: its own text
 * field over the keys, and no part of the app. The tree still held the
 * app's screen.
 */
export const FULL_SCREEN_KEYBOARD_WARNING =
  "The keyboard fills the screen (its full-screen mode, which an Android keyboard can use in landscape), so the app doesn't show. The rules check the app's screen, which the user can't see now. Close the keyboard with \"loupe dismiss\", or check in portrait. A TextInput with disableFullscreenUI keeps the app in view."

/** The soft keyboard from `dumpsys input_method`. A read that fails gives none. */
async function readSoftKeyboard(
  target: AndroidTarget,
): Promise<SoftKeyboard | undefined> {
  let text: string
  try {
    text = await target.adb.text(['shell', 'dumpsys', 'input_method'])
  } catch (error) {
    if (!(error instanceof LoupeError) || error.code === 'cancelled') {
      throw error
    }
    return undefined
  }
  return parseSoftKeyboard(text)
}

function keyboardWarningOf(
  keyboard: SoftKeyboard | undefined,
): string | undefined {
  if (!keyboard?.requested) return undefined
  if (!keyboard.keysShown) return HIDDEN_KEYS_WARNING
  return keyboard.fullscreen ? FULL_SCREEN_KEYBOARD_WARNING : undefined
}

/**
 * The warning of a keyboard that hides the app, for `check`: only while
 * the keyboard is in its full-screen mode.
 */
export async function fullScreenKeyboardWarning(
  target: AndroidTarget,
): Promise<string | undefined> {
  const warning = keyboardWarningOf(await readSoftKeyboard(target))
  return warning === FULL_SCREEN_KEYBOARD_WARNING ? warning : undefined
}

/**
 * `waited` with the warning of a soft keyboard that shows no keys, or that
 * fills the screen, when one does. Only after a wait: right after a touch,
 * the keyboard can still be on its way.
 */
export async function withKeyboardWarning(
  target: AndroidTarget,
  waited: Waited | undefined,
): Promise<Waited | undefined> {
  if (!waited) return undefined
  const warning = keyboardWarningOf(await readSoftKeyboard(target))
  if (!warning) return waited
  return { ...waited, warnings: [...(waited.warnings ?? []), warning] }
}
