import { LoupeError } from '../../core/errors'
import { type KeyName } from '../../core/keys'
import { type IosTarget } from '../select'
import { readIosDisplay } from './display'
import { type RunnerClient } from './runner-client'

/** The keys of the iPhone keyboard, as the characters XCUITest types. */
const TYPED: Partial<Record<KeyName, string>> = {
  enter: '\n',
  tab: '\t',
  space: ' ',
  // XCUIKeyboardKey.delete
  delete: '\b',
}

/** XCUITest types one key at a time, and waits until the app is idle. */
const TYPE_TIMEOUT_MS = 60_000
const PER_CHARACTER_MS = 200

/**
 * Fails with `unsupported` for a key that an iPhone hasn't: no back key,
 * and no keys of a hardware keyboard.
 */
export function requireIosKey(target: IosTarget, key: KeyName): void {
  if (key === 'home' || TYPED[key] !== undefined) return
  const why =
    key === 'back'
      ? 'iOS has no back key: tap the back button of the app'
      : `iOS has no ${key} key on its own keyboard`
  throw new LoupeError(
    'unsupported',
    `${why}. On an iOS simulator, key presses home, enter, tab, space and delete. The device is ${target.name}.`,
  )
}

/** XCUITest types only into a field that has the keyboard focus. */
function withFocusAdvice(
  error: unknown,
  target: IosTarget,
  app: string,
): unknown {
  return error instanceof LoupeError &&
    error.code === 'tool_failed' &&
    /keyboard focus/i.test(error.message)
    ? new LoupeError(
        'element_not_found',
        `No field of ${app} on ${target.name} has the keyboard focus, so loupe can't type. Tap a field first, then type.`,
        { cause: error },
      )
    : error
}

async function typeChars(
  runner: RunnerClient,
  target: IosTarget,
  app: string,
  text: string,
): Promise<void> {
  try {
    await runner.request(
      { cmd: 'type', app, text },
      { timeout: TYPE_TIMEOUT_MS + text.length * PER_CHARACTER_MS },
    )
  } catch (error) {
    throw withFocusAdvice(error, target, app)
  }
}

/**
 * Types into the field of `app` that has the keyboard focus, after a check
 * that the app is in front. XCUITest types any text, not only ASCII.
 */
export async function typeIos(
  runner: RunnerClient,
  target: IosTarget,
  app: string,
  text: string,
): Promise<{ characters: number }> {
  await readIosDisplay(runner, target, app)
  await typeChars(runner, target, app, text)
  return { characters: [...text].length }
}

/** Presses one key (see `requireIosKey`), after the check of `app`. */
export async function pressIos(
  runner: RunnerClient,
  target: IosTarget,
  app: string,
  key: KeyName,
): Promise<{ key: KeyName }> {
  requireIosKey(target, key)
  await readIosDisplay(runner, target, app)
  const typed = TYPED[key]
  if (typed === undefined) await runner.request({ cmd: 'home' })
  else await typeChars(runner, target, app, typed)
  return { key }
}
