import { LoupeError } from '../../core/errors'
import { type Rect } from '../../core/units'
import { type Waited } from '../../core/wait'
import { type AndroidTarget } from './devices'
import { readWindowDisplay } from './display'
import { parseSoftKeyboard, type SoftKeyboard } from './parse'

/** A docked keyboard takes this share of the screen height or more. */
export const KEYBOARD_SHARE = 1 / 5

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

/**
 * The warning when Gboard shows only its toolbar, or a floating keyboard.
 * `dumpsys input_method` then says the same as for a docked keyboard. Only
 * the inset source tells them apart: it has 0 px for the toolbar on API 36,
 * 63 px on API 35, and 883 px for the docked keyboard.
 */
export const TOOLBAR_ONLY_WARNING =
  'The keyboard shows only a toolbar, or it floats over the app, so the app keeps its full height, and a check now sees the screen with no docked keyboard. Gboard does this for a hardware keyboard, and after a touch that it takes for a stylus. Run "loupe dismiss", then tap the field again. When the toolbar comes back on an emulator, stop Gboard with "adb shell am force-stop com.google.android.inputmethod.latin", then tap again, or turn off the hardware keyboard of the emulator.'

/** The keyboard as its inset source gives it. */
interface KeyboardInset {
  /** Its frame, when it has a height. */
  keyboard?: Rect
  /** The source is visible, also with no height. */
  imeVisible?: boolean
}

/**
 * True when the keyboard's inset source shows and is too low for docked
 * keys. A keyboard in its full-screen mode gives this too.
 */
function isTooLow(
  { keyboard, imeVisible }: KeyboardInset,
  screenHeight: number,
): boolean {
  return (
    imeVisible === true &&
    (keyboard?.height ?? 0) < screenHeight * KEYBOARD_SHARE
  )
}

/** What `read` gives, or none when the read fails. A cancel goes on. */
async function orNone<T>(read: () => Promise<T>): Promise<T | undefined> {
  try {
    return await read()
  } catch (error) {
    if (!(error instanceof LoupeError) || error.code === 'cancelled') {
      throw error
    }
    return undefined
  }
}

/** The soft keyboard from `dumpsys input_method`. A read that fails gives none. */
async function readSoftKeyboard(
  target: AndroidTarget,
): Promise<SoftKeyboard | undefined> {
  const text = await orNone(() =>
    target.adb.text(['shell', 'dumpsys', 'input_method']),
  )
  return text === undefined ? undefined : parseSoftKeyboard(text)
}

/**
 * The warning of a keyboard that shows on the screen, for `check`: it fills
 * the screen, or it shows only a toolbar. `ui` has the keyboard of the tree
 * that the rules check, in dp.
 */
export async function shownKeyboardWarning(
  target: AndroidTarget,
  ui: KeyboardInset,
  screenHeight: number,
): Promise<string | undefined> {
  if (!ui.imeVisible) return undefined
  const keyboard = await readSoftKeyboard(target)
  if (!keyboard?.requested || !keyboard.keysShown) return undefined
  if (keyboard.fullscreen) return FULL_SCREEN_KEYBOARD_WARNING
  return isTooLow(ui, screenHeight) ? TOOLBAR_ONLY_WARNING : undefined
}

/** The warning of the keyboard after a wait: also of one with no keys. */
async function keyboardWarning(
  target: AndroidTarget,
): Promise<string | undefined> {
  const keyboard = await readSoftKeyboard(target)
  if (!keyboard?.requested) return undefined
  if (!keyboard.keysShown) return HIDDEN_KEYS_WARNING
  if (keyboard.fullscreen) return FULL_SCREEN_KEYBOARD_WARNING
  const display = await orNone(() => readWindowDisplay(target))
  return display && isTooLow(display, display.current.height)
    ? TOOLBAR_ONLY_WARNING
    : undefined
}

/**
 * `waited` with the warning of a soft keyboard that shows no keys or only a
 * toolbar, or that fills the screen, when one does. Only after a wait: right
 * after a touch, the keyboard can still be on its way.
 */
export async function withKeyboardWarning(
  target: AndroidTarget,
  waited: Waited | undefined,
): Promise<Waited | undefined> {
  if (!waited) return undefined
  const warning = await keyboardWarning(target)
  if (!warning) return waited
  return { ...waited, warnings: [...(waited.warnings ?? []), warning] }
}
