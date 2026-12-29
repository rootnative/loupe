import {
  type CheckOptions,
  IMAGE_RULES,
  RULE_CHECKS,
  type RuleName,
  type ScreenCheck,
  verdictOf,
} from '../../core/check'
import { LoupeError } from '../../core/errors'
import { type Image } from '../../core/png'
import { hitSlopsOnScreen, turnedOnScreen } from '../../core/probe'
import { decodeCapture } from '../../core/screenshot'
import { checkedPageOf, pageZoom, requirePageNodes } from '../../core/web'
import { type AndroidTarget } from './devices'
import { insetsOfUi } from './insets'
import { fullScreenKeyboardWarning } from './keyboard'
import { captureAndroid } from './screenshot'
import { type AndroidUi, readAndroidPageUi } from './ui'

/**
 * On Android, a see-through modal leaves the screen below it in the tree,
 * so the rules check its elements too, also where the modal covers them.
 * On iOS a native modal hides that screen from the tree.
 */
export const SEE_THROUGH_WARNING =
  "The screen in front is a see-through modal (transparentModal), so the screen below it is in the tree, and the rules check its elements too, also where the modal covers them. A finding on an element that the screenshot doesn't show is about the screen below. When the modal is opaque, present it as 'modal' in the app: a see-through modal is for a screen that lets the screen below show."

export interface CheckedAndroid {
  check: ScreenCheck
  ui: AndroidUi
  /** The screenshot of the checked screen, when one was taken. */
  png?: Buffer
}

/**
 * Runs the rules on a screen that `readAndroidUi` gave: the insets, then a
 * screenshot when a rule of `IMAGE_RULES` runs or `shot` asks for one. The
 * screenshot must have the size of the tree's screen, else `not_idle`.
 */
export async function checkAndroidUi(
  target: AndroidTarget,
  app: string | undefined,
  ui: AndroidUi,
  names: readonly RuleName[],
  options: CheckOptions = {},
  shot = false,
): Promise<CheckedAndroid> {
  requirePageNodes(ui)
  const insets = await insetsOfUi(target, ui)
  let png: Buffer | undefined
  let image: Image | undefined
  if (shot || names.some((name) => IMAGE_RULES.has(name))) {
    png = (await captureAndroid(target, app)).png
    image = decodeCapture(png)
    const { pixels } = ui.display
    if (image.width !== pixels.width || image.height !== pixels.height) {
      throw new LoupeError(
        'not_idle',
        `The screen turned between the tree and the screenshot (${pixels.width} × ${pixels.height} px, then ${image.width} × ${image.height} px). Wait until it's still, then try again.`,
      )
    }
  }
  // A web page: the rules take the page as the screen, with its own nodes.
  const pageWarnings: string[] = []
  const page = checkedPageOf(ui, pageWarnings)
  const screen = {
    platform: 'android' as const,
    display: ui.display,
    app: ui.app,
    nodes: page?.nodes ?? ui.nodes,
    area: page?.page,
    direction: ui.probe?.report?.direction,
    hitSlops: hitSlopsOnScreen(ui.probe, pageZoom(ui)),
    hitSlopsCut: ui.probe?.report?.hitSlopsCut,
    turned: turnedOnScreen(ui.probe, pageZoom(ui)),
    turnedCut: ui.probe?.report?.turnedCut,
    insets,
    image,
  }
  const results = names.map((name) => RULE_CHECKS[name](screen, options))
  // Only while a keyboard shows: a check of a screen with none reads no
  // more from the device.
  const keyboardWarning = ui.imeVisible
    ? await fullScreenKeyboardWarning(target)
    : undefined
  return {
    check: {
      ...ui.display,
      app: ui.app,
      safeAreaSource: insets.source,
      ...verdictOf(screen, results, [
        ...new Set([
          ...insets.warnings,
          ...pageWarnings,
          ...(ui.probe?.report?.seeThrough ? [SEE_THROUGH_WARNING] : []),
          ...(keyboardWarning ? [keyboardWarning] : []),
        ]),
      ]),
      results,
    },
    ui,
    png,
  }
}

/** Reads the screen while `app` is in front, and runs the rules on it. */
export async function checkAndroid(
  target: AndroidTarget,
  app: string | undefined,
  names: readonly RuleName[],
  options: CheckOptions = {},
  shot = false,
): Promise<CheckedAndroid> {
  const ui = await readAndroidPageUi(target, app)
  return checkAndroidUi(target, app, ui, names, options, shot)
}
