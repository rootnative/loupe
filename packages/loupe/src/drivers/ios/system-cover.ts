import { LoupeError } from '../../core/errors'
import { type UiNode } from '../../core/ui'
import { type Size } from '../../core/units'
import { type IosTarget } from '../select'
import { SPRINGBOARD } from './display'
import { type RunnerClient } from './runner-client'
import { readSpringboard } from './springboard'

/**
 * What iOS itself shows over an app: an alert, such as the question for a
 * permission, or the passcode sheet of an app that asks for Face ID or the
 * passcode. Springboard's tree has it. The app's tree doesn't, and XCUITest
 * still says that the app runs in front.
 */
export interface SystemCover {
  kind: 'alert' | 'passcode-sheet'
  /** The alert or the sheet, with what it holds. */
  node: UiNode
  /** The screen that the frames of `node` are on (see `Springboard`). */
  size?: Size
}

/** The view of the passcode sheet in Springboard's tree (iOS 18.6). */
const PASSCODE_SHEET = 'authentication_ui'

function flat(nodes: readonly UiNode[]): UiNode[] {
  return nodes.flatMap((node) => [node, ...flat(node.children ?? [])])
}

const hasSize = ({ frame }: UiNode): boolean =>
  frame.width > 0 && frame.height > 0

/** The alert or the passcode sheet of iOS on the screen, an alert first. */
export async function readSystemCover(
  runner: RunnerClient,
  target: IosTarget,
): Promise<SystemCover | undefined> {
  const { nodes: windows, size } = await readSpringboard(runner, target)
  const nodes = flat(windows).filter(hasSize)
  const alert = nodes.find(({ type }) => type === 'alert')
  if (alert) return { kind: 'alert', node: alert, size }
  const sheet = nodes.find(({ id }) => id === PASSCODE_SHEET)
  return sheet && { kind: 'passcode-sheet', node: sheet, size }
}

/** The buttons of an alert that have a name and a place. */
export const buttonsOf = (node: UiNode): UiNode[] =>
  flat([node]).filter(
    (each) => each.type === 'button' && each.label && hasSize(each),
  )

/**
 * For a message: `The alert of iOS "Allow …?" covers com.example.app, with
 * the buttons "Allow Once", "Don’t Allow"`.
 */
export function describeCover(
  { kind, node }: SystemCover,
  app: string,
): string {
  if (kind === 'passcode-sheet') {
    return `The passcode sheet of iOS covers ${app}`
  }
  const name = node.label ? ` "${node.label}"` : ''
  const buttons = buttonsOf(node).map(({ label }) => `"${label}"`)
  const list =
    buttons.length > 0 ? `, with the buttons ${buttons.join(', ')}` : ''
  return `The alert of iOS${name} covers ${app}${list}`
}

/** What an agent can do about the cover. */
export const coverAdvice = ({ kind }: SystemCover): string =>
  kind === 'alert'
    ? 'Answer it with a tap on one of its buttons by the label, or close it with loupe dismiss.'
    : 'Type a passcode with loupe type and press enter with loupe key, or close it with loupe dismiss. A simulator with no passcode takes any text.'

/** `app_not_in_front`, as for a permission dialog on Android. */
export const coveredError = (
  cover: SystemCover,
  app: string,
  what: string,
  cause?: unknown,
): LoupeError =>
  new LoupeError(
    'app_not_in_front',
    `${describeCover(cover, app)}, so ${what}. ${coverAdvice(cover)}`,
    { cause },
  )

/**
 * Fails while iOS covers `app`. XCUITest closes an alert of iOS itself before
 * it sends an event to the app under it: a swipe refused a permission (iOS
 * 18.6).
 */
export async function requireNoCover(
  runner: RunnerClient,
  target: IosTarget,
  app: string,
  what: string,
): Promise<void> {
  if (app === SPRINGBOARD) return
  const cover = await readSystemCover(runner, target)
  if (cover) throw coveredError(cover, app, what)
}
