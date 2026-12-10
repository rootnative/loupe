import { type Aim, findElement, type TouchTarget } from '../../core/element'
import { selectorNodes } from '../../core/web'
import { type AndroidTarget } from './devices'
import { readAndroidUi } from './ui'

/**
 * The point to touch: the one in the input, or the centre of the element
 * that the `ui` tree shows for the selector, on a web page the page's own
 * first (`selectorNodes`). Reading the tree runs the foreground guard (see
 * `readAndroidUi`).
 */
export async function aimAndroid(
  target: AndroidTarget,
  touchTarget: TouchTarget,
  app?: string,
): Promise<Aim> {
  if (touchTarget.point) return { point: touchTarget.point }
  const ui = await readAndroidUi(target, app)
  const { nodes } = selectorNodes(ui, touchTarget.selector)
  return findElement(nodes, touchTarget.selector, ui.display.size)
}
