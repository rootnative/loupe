import { matches } from './element'
import { type ProbeScroll } from './probe'
import { scrollAxisOf, type UiNode } from './ui'
import { intersection, type Rect, rectBottom, type Size } from './units'

/**
 * Two edges or sizes this close are the same, in dp: the frames of the tree
 * are whole px, and the probe rounds its own.
 */
const SAME = 2

function isSameRect(a: Rect, b: Rect | null): boolean {
  return (
    b !== null &&
    Math.abs(a.x - b.x) <= SAME &&
    Math.abs(a.y - b.y) <= SAME &&
    Math.abs(a.width - b.width) <= SAME &&
    Math.abs(a.height - b.height) <= SAME
  )
}

/** The nodes that a scroll view moves, not the ones in a scroll view in it. */
function nodesIn(view: UiNode): UiNode[] {
  return (view.children ?? []).flatMap((node) => [
    node,
    ...(node.scrollable ? [] : nodesIn(node)),
  ])
}

/**
 * True when the scroll view shows the end of its content. Each view of the
 * probe that shows says where the content ends now, and they must agree. A
 * name that two nodes have, or a node of another height, such as one that
 * the edge of the scroll view cuts, says nothing.
 */
function showsEnd(view: UiNode, { frame, last }: ProbeScroll): boolean {
  const nodes = nodesIn(view)
  const ends = last.flatMap(({ id, label, text, height, below }) => {
    const selector =
      id !== undefined
        ? ({ by: 'id', value: id } as const)
        : label !== undefined
          ? ({ by: 'label', value: label } as const)
          : ({ by: 'text', value: text ?? '' } as const)
    const [node, ...others] = nodes.filter((each) => matches(each, selector))
    return node &&
      others.length === 0 &&
      Math.abs(node.frame.height - height) <= SAME
      ? [rectBottom(node.frame) + below]
      : []
  })
  return ends.length > 0 && ends.every((end) => end <= rectBottom(frame) + SAME)
}

/**
 * The Android tree with `scrolledToEnd` on each vertical scroll view that
 * shows the end of its content. The tree gives no scroll position, so it
 * comes from the probe: `scrolls` has each frame on the screen.
 */
export function withScrollEnds(
  nodes: UiNode[],
  scrolls: readonly ProbeScroll[],
  screen: Size,
): UiNode[] {
  if (scrolls.length === 0) return nodes
  const whole = { x: 0, y: 0, ...screen }
  const mark = (node: UiNode): UiNode => {
    const scroll =
      node.scrollable && scrollAxisOf(node, 'android') === 'y'
        ? scrolls.find(({ frame }) =>
            isSameRect(node.frame, intersection(frame, whole)),
          )
        : undefined
    return {
      ...node,
      ...(scroll && showsEnd(node, scroll) ? { scrolledToEnd: true } : {}),
      ...(node.children ? { children: node.children.map(mark) } : {}),
    }
  }
  return nodes.map(mark)
}
