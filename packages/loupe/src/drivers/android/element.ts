import {
  type Aim,
  findAboveKeyboard,
  screenAboveKeyboard,
  type TouchTarget,
} from '../../core/element'
import { aimOnPage, selectorNodes } from '../../core/web'
import { type AndroidTarget } from './devices'
import { readAndroidUi } from './ui'

/**
 * The point to touch: the one in the input, or the centre of the element
 * that the `ui` tree shows for the selector. On a web page, the page's own
 * element first (`selectorNodes`), and only its part where a touch reaches
 * the page (`aimOnPage`). Reading the tree runs the foreground guard (see
 * `readAndroidUi`).
 */
export async function aimAndroid(
  target: AndroidTarget,
  touchTarget: TouchTarget,
  app?: string,
): Promise<Aim> {
  if (touchTarget.point) return { point: touchTarget.point }
  const ui = await readAndroidUi(target, app)
  const { nodes, browser } = selectorNodes(ui, touchTarget.selector)
  const free = screenAboveKeyboard(ui.nodes, ui.display.size, ui.keyboard)
  const found = findAboveKeyboard(
    nodes,
    touchTarget.selector,
    ui.display.size,
    free,
  )
  return aimOnPage(ui, found, browser)
}
