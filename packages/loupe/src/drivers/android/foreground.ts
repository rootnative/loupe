import { setTimeout as sleep } from 'node:timers/promises'
import { LoupeError, throwIfCancelled } from '../../core/errors'
import { type AndroidTarget } from './devices'
import { readWindowDisplay } from './display'
import { notRespondingPackage, type WindowDisplay } from './parse'

/**
 * True when the window title belongs to the app. The window of an activity
 * has the title `<package>/<activity>`, and a window with no title shows the
 * package alone. Each other title gives false, for example
 * `NotificationShade` or `PopupWindow:1a2b3c`.
 */
export function isAppWindow(title: string | undefined, app: string): boolean {
  return windowPackage(title) === app
}

/**
 * The package of a window title: `<package>/<activity>`, or the package
 * alone. Undefined for no title.
 */
export function windowPackage(title: string | undefined): string | undefined {
  if (!title) return undefined
  const slash = title.indexOf('/')
  return slash === -1 ? title : title.slice(0, slash)
}

export interface InFront<T> {
  value: T
  /** Read before `take`, while the app was in front. */
  display: WindowDisplay
}

/**
 * The advice for an "isn't responding" dialog in front, with a space
 * before it, or '' for another window. `loupe dismiss` taps its Wait.
 */
export function notRespondingAdvice(
  target: AndroidTarget,
  focus: string | undefined,
  app: string | undefined,
): string {
  const hung = notRespondingPackage(focus)
  if (hung === undefined) return ''
  // On a real device, the name of another app is the user's data.
  const whose = target.kind === 'device' && hung !== app ? '' : ` for ${hung}`
  return ` An "isn't responding" dialog${whose} is in front. Close it with "loupe dismiss" (a tap on Wait), then try again.`
}

/**
 * The error for a focus line that loupe can't read (`unreadFocus`), in
 * place of "isn't in front" or "no focus": the cause is loupe's.
 */
export function unreadFocusError(
  target: AndroidTarget,
  line: string,
): LoupeError {
  // On a real device, the line names the user's app.
  const shown =
    target.kind === 'device' ? '' : ` It holds "mCurrentFocus=${line}".`
  return new LoupeError(
    'unsupported',
    `loupe can't read which window has the focus on ${target.serial}: the mCurrentFocus line of "adb shell dumpsys window displays" has a form that loupe doesn't know.${shown} Report it as an issue of loupe, with that line.`,
  )
}

function notInFront(
  target: AndroidTarget,
  app: string,
  display: WindowDisplay,
): LoupeError {
  if (display.unreadFocus !== undefined) {
    return unreadFocusError(target, display.unreadFocus)
  }
  const advice = notRespondingAdvice(target, display.focus, app)
  if (advice) {
    return new LoupeError(
      'app_not_in_front',
      `${app} isn't in front, so loupe does nothing on ${target.serial}.${advice}`,
    )
  }
  // On a real device, the name of the other app is the user's data.
  const where =
    target.kind === 'device'
      ? ''
      : display.focus
        ? ` The focus is on ${display.focus}.`
        : ' No window has the focus: Android can be between two windows of a busy app, or the screen can be off or locked.'
  return new LoupeError(
    'app_not_in_front',
    `${app} isn't in front, so loupe does nothing on ${target.serial}.${where} Open ${app}, then try again.`,
  )
}

/** A real device needs `app`, because it can show the user's other apps. */
export function requireAppOnDevice(
  target: AndroidTarget,
  app: string | undefined,
): void {
  if (!app && target.kind === 'device') {
    throw new LoupeError(
      'invalid_input',
      `${target.serial} is a real device, so loupe needs the "app" option: the package of the app under test. Then loupe works only while that app is in front.`,
    )
  }
}

/**
 * Reads the display, and checks that `app` is in front (see
 * `requireAppOnDevice`). On an emulator with no `app`, there's no check.
 */
export async function readInFront(
  target: AndroidTarget,
  app: string | undefined,
): Promise<WindowDisplay> {
  requireAppOnDevice(target, app)
  const display = app
    ? await readFocused(target)
    : await readWindowDisplay(target)
  if (app && !isAppWindow(display.focus, app)) {
    throw notInFront(target, app, display)
  }
  return display
}

/** The reads after one with no window in focus. */
export const FOCUS_GAP_READS = 2

/** The time between those reads, in ms. */
const FOCUS_GAP_MS = 500

/**
 * Reads the display, and again while no window has the focus. While an app
 * changes windows, Android gives the focus to none for a moment: Expo Go
 * after a link, on a busy emulator.
 */
async function readFocused(target: AndroidTarget): Promise<WindowDisplay> {
  let display = await readWindowDisplay(target)
  const gap = () => !display.focus && display.unreadFocus === undefined
  for (let read = 0; gap() && read < FOCUS_GAP_READS; read++) {
    throwIfCancelled(target.signal)
    await sleep(FOCUS_GAP_MS)
    display = await readWindowDisplay(target)
  }
  return display
}

/**
 * Runs `take` only while `app` is in front (see `readInFront`), then checks
 * the focus again, so a capture can't hold the screen of another app.
 */
export async function whileInFront<T>(
  target: AndroidTarget,
  app: string | undefined,
  take: () => Promise<T>,
): Promise<InFront<T>> {
  const display = await readInFront(target, app)
  const value = await take()

  if (!app) return { value, display }
  const { focus } = await readFocused(target)
  if (!isAppWindow(focus, app)) {
    const advice =
      notRespondingAdvice(target, focus, app) || ` Open ${app}, then try again.`
    throw new LoupeError(
      'app_not_in_front',
      `The focus moved away from ${app} during the capture, so loupe dropped it.${advice}`,
    )
  }
  return { value, display }
}
