import { setTimeout as sleep } from 'node:timers/promises'
import { LoupeError } from '../../core/errors'
import { type KeyName } from '../../core/keys'
import { type IosTarget } from '../select'
import { readIosDisplay } from './display'
import { EVENT_TIMEOUT_MS, type RunnerClient } from './runner-client'

/** The keys of the iPhone keyboard, as the characters XCUITest types. */
const TYPED: Partial<Record<KeyName, string>> = {
  enter: '\n',
  tab: '\t',
  space: ' ',
  // XCUIKeyboardKey.delete
  delete: '\b',
}

/** XCUITest types one key at a time. */
const PER_CHARACTER_MS = 200

/** How long loupe reads the field after `type`, until it holds the text. */
const TYPED_READ_MS = 1000
const TYPED_READ_INTERVAL_MS = 100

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
  started: boolean,
): unknown {
  return error instanceof LoupeError &&
    error.code === 'tool_failed' &&
    /keyboard focus/i.test(error.message)
    ? new LoupeError(
        'element_not_found',
        started
          ? `The field of ${app} on ${target.name} lost the keyboard focus after the first character, so loupe typed no more. Read the screen, then tap the field that takes the rest.`
          : `No field of ${app} on ${target.name} has the keyboard focus, so loupe can't type. Tap a field first, then type.`,
        { cause: error },
      )
    : error
}

async function typeChars(
  runner: RunnerClient,
  target: IosTarget,
  app: string,
  text: string,
  /** An earlier part of the text went to the field already. */
  started = false,
): Promise<void> {
  try {
    await runner.request(
      { cmd: 'type', app, text },
      { timeout: EVENT_TIMEOUT_MS + text.length * PER_CHARACTER_MS },
    )
  } catch (error) {
    throw withFocusAdvice(error, target, app, started)
  }
}

/**
 * The value of the field of `app` with the keyboard focus: null for a field
 * with no value. Undefined when no field has the focus, or when the runner
 * is older than its `focus` command.
 */
export async function focusValue(
  runner: RunnerClient,
  app: string,
): Promise<{ value: string | null } | undefined> {
  let answer: Record<string, unknown>
  try {
    answer = await runner.request({ cmd: 'focus', app })
  } catch (error) {
    if (error instanceof LoupeError && /Unknown command/.test(error.message)) {
      return undefined
    }
    throw error
  }
  if (answer.focus !== true) return undefined
  return { value: typeof answer.value === 'string' ? answer.value : null }
}

/**
 * The first character of `text` as a person sees it, and the rest. One emoji
 * can be several code points.
 */
function firstAndRest(text: string): [first: string, rest: string] {
  const [start] = new Intl.Segmenter(undefined, {
    granularity: 'grapheme',
  }).segment(text)
  const first = start?.segment ?? ''
  return [first, text.slice(first.length)]
}

/** A field that hides its text gives one of these for each character. */
const HIDDEN = /^\u2022+$/u

/**
 * The letters and digits of `text`, in lower case. iOS and the app can change
 * the rest: smart quotes, the separators of a number, a capital at the start.
 */
const lettersOf = (text: string): string[] =>
  text
    .normalize('NFC')
    .toLowerCase()
    .match(/[\p{L}\p{N}]/gu) ?? []

/**
 * True when `value`, the text of the field now, has each letter and digit of
 * `typed` in order. A hidden text gives only its length.
 */
function holds(value: string, before: string, typed: string): boolean {
  if (HIDDEN.test(value)) return value.length >= [...typed].length
  const added = value.startsWith(before) ? value.slice(before.length) : value
  const wanted = lettersOf(typed)
  let found = 0
  for (const letter of lettersOf(added)) {
    if (letter === wanted[found]) found += 1
  }
  return found === wanted.length
}

/**
 * Reads the field with the focus until it holds `text`: XCUITest's `typeText`
 * can return when no key, or only some of them, reached the field. Gives a
 * warning for a field that holds only a part: the app can also change the text
 * on purpose. A focus that moved, as after a typed enter, ends the read too.
 */
async function untilTyped(
  runner: RunnerClient,
  target: IosTarget,
  app: string,
  before: string,
  text: string,
): Promise<string | undefined> {
  const characters = [...text].length
  const end = Date.now() + TYPED_READ_MS
  for (;;) {
    const after = (await focusValue(runner, app))?.value
    if (after == null) return undefined
    if (after !== before && holds(after, before, text)) return undefined
    if (Date.now() >= end) {
      if (after !== before) {
        const hidden = HIDDEN.test(after)
        const held = hidden
          ? `${after.length} hidden ${after.length === 1 ? 'character' : 'characters'}`
          : JSON.stringify(after)
        const cover = hidden
          ? ' iOS can cover a password field with its own strong password after the first character: a screenshot then shows a yellow field.'
          : ''
        return `loupe typed ${characters} characters, but the field with the keyboard focus holds ${held}, so a part of the text is missing. The keyboard of iOS can drop keys, most of all right after the app starts: clear the field, then type again.${cover} The app can also change the text itself, for example with a maximum length.`
      }
      // A second tap leaves the field with the focus, and the keyboard as it
      // was: in CI it lost the keys again. The app's trip to the background
      // and back kept that keyboard too (no slide-to-type intro), and lost
      // them again; a new start of the app gave a new keyboard, with the
      // intro, and the keys came (CI run 48590071208).
      throw new LoupeError(
        'timeout',
        `loupe typed ${characters} characters, but the field of ${app} with the keyboard focus on ${target.name} still held the same text ${TYPED_READ_MS} ms later: the keys didn't reach it. Start the app again with \`loupe reload --app ${app}\`, go back to the field, tap it, and type again: a new start gives the app a new keyboard. A tap and a second type keep the same keyboard, and lose the keys again. A field at its maximum length takes no more text.`,
      )
    }
    await sleep(TYPED_READ_INTERVAL_MS)
  }
}

/**
 * Types into the field of `app` that has the keyboard focus, after a check
 * that the app is in front. XCUITest types any text, not only ASCII. Then it
 * reads the field until it holds the text: a `type` that typed nothing fails,
 * and one that typed a part gives a warning.
 *
 * The first character goes alone. After a new start of an app, its first
 * keyboard took one key and dropped some or all of the others of the same
 * `typeText` (iOS 18.6), also 3 s after it came up. XCUITest waits until the
 * app is idle between two requests, and then the rest arrives.
 */
export async function typeIos(
  runner: RunnerClient,
  target: IosTarget,
  app: string,
  text: string,
): Promise<{ characters: number; warnings?: string[] }> {
  await readIosDisplay(runner, target, app)
  const characters = [...text].length
  const before = await focusValue(runner, app)
  const [first, rest] = firstAndRest(text)
  await typeChars(runner, target, app, first)
  if (rest) await typeChars(runner, target, app, rest, true)
  // A field that gives no value can't show whether the text came.
  if (before?.value == null) return { characters }
  const warning = await untilTyped(runner, target, app, before.value, text)
  return warning ? { characters, warnings: [warning] } : { characters }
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
