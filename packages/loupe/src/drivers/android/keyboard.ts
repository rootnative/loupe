import { LoupeError } from '../../core/errors'
import { type Waited } from '../../core/wait'
import { type AndroidTarget } from './devices'
import { parseSoftKeyboard } from './parse'

/**
 * The warning when Android asked the soft keyboard to show, but the
 * keyboard shows no keys (LT71). An emulator that started with
 * `-no-window` listed a hardware keyboard in `dumpsys input`, and Gboard
 * showed no keys until `show_ime_with_hard_keyboard` was 1. A read that
 * fails gives no warning.
 */
export async function hiddenKeyboardWarning(
  target: AndroidTarget,
): Promise<string | undefined> {
  let text: string
  try {
    text = await target.adb.text(['shell', 'dumpsys', 'input_method'])
  } catch (error) {
    if (!(error instanceof LoupeError) || error.code === 'cancelled') {
      throw error
    }
    return undefined
  }
  const keyboard = parseSoftKeyboard(text)
  if (!keyboard?.requested || keyboard.keysShown) return undefined
  return 'Android asked the soft keyboard to show, but the keyboard shows no keys, so a check now sees the screen with no keyboard. Android does this when it sees a hardware keyboard. To show the keys, run "adb shell settings put secure show_ime_with_hard_keyboard 1", then tap the field again. Put back 0 after the check.'
}

/**
 * `waited` with the warning of a hidden soft keyboard, when one is. Only
 * after a wait: right after a touch, the keyboard can still be on its way.
 */
export async function withKeyboardWarning(
  target: AndroidTarget,
  waited: Waited | undefined,
): Promise<Waited | undefined> {
  if (!waited) return undefined
  const warning = await hiddenKeyboardWarning(target)
  if (!warning) return waited
  return { ...waited, warnings: [...(waited.warnings ?? []), warning] }
}
