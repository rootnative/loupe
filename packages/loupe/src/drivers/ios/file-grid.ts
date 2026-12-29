import { type FoundElement, MIN_BESIDE } from '../../core/element'
import { everyNode } from '../../core/scroll'
import { type UiNode } from '../../core/ui'
import {
  containsRect,
  intersection,
  rectBottom,
  rectCentre,
} from '../../core/units'

/** In the Files app itself, a tap on the name of a file can start a rename. */
const FILES_APP = 'com.apple.DocumentsApp'

/** The id of the files in the Files app and in the file picker of an app. */
const FILE_VIEW = 'File View'

/**
 * The aim at a file in the icon view of the file picker: its icon. On iOS
 * 18.6 only the icon picks the file there. A tap on the name, the date or the
 * size does nothing, and the centre of the cell is on the name. In the list
 * view, where the icon is beside the name, the whole row takes the tap.
 */
export function aimAtFileIcon(
  nodes: readonly UiNode[],
  found: FoundElement,
  app: string,
): FoundElement {
  const { type, frame } = found.element
  if (app === FILES_APP || (type !== 'cell' && type !== 'staticText')) {
    return found
  }
  const all = everyNode(nodes)
  const cell = all
    .filter((node) => node.id === FILE_VIEW)
    .flatMap((view) => everyNode(view.children ?? []))
    .find((node) => node.type === 'cell' && containsRect(node.frame, frame))
  const inCell = everyNode(cell?.children ?? [])
  const icon = inCell.find((node) => node.type === 'image')?.frame
  const name = inCell.find((node) => node.type === 'staticText')?.frame
  if (!icon || !name || rectBottom(icon) > name.y) return found

  // The files scroll under the navigation bar, which the tree has beside them.
  const top = Math.max(
    icon.y,
    ...all
      .filter(
        (node) =>
          node.type === 'navigationBar' && intersection(node.frame, icon),
      )
      .map((bar) => rectBottom(bar.frame)),
  )
  const height = rectBottom(icon) - top
  if (height < MIN_BESIDE) return found
  const part = { ...icon, y: top, height }
  return { ...found, part, point: rectCentre(part) }
}
