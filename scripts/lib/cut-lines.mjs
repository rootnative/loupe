// The probe app's `/cut-lines` for both smoke runs: the result that
// `check --rules truncated` must give there.

const CUT = ['cut-own', 'cut-parent']
/** A figure with no space that the screen breaks into two lines. */
const BROKEN = ['broken-figure']
const WHOLE = ['whole-line', 'whole-figure']
/**
 * A text in a view that is lower than the line and doesn't clip. Android
 * makes the box of the text as low as the view, and cuts it: a finding
 * there. On iOS it can run out of the view, whole.
 */
const EITHER = ['spill-parent']
const BOXES = ['clip-box', 'spill-box']

function everyNode(nodes = []) {
  return nodes.flatMap((node) => [node, ...everyNode(node.children)])
}

const round = (value) => Math.round(value * 10) / 10

/**
 * `named` is `check --rules truncated`: the two cut texts and the broken
 * figure are the findings, and the whole ones aren't. `spill-parent` can be
 * one or not. The detail has the frame of each text and
 * box in the tree, because the tree differs on each platform.
 */
export function judgeCutLines(tree, named) {
  const nodes = everyNode(tree.data?.nodes)
  const frames = [...CUT, ...BROKEN, ...WHOLE, ...EITHER, ...BOXES].map(
    (id) => {
      const frame = nodes.find((node) => node.id === id)?.frame
      return frame
        ? `${id} y ${round(frame.y)} to ${round(frame.y + frame.height)}`
        : `${id} not in the tree`
    },
  )
  const result = named.data?.results?.[0]
  const found = (result?.findings ?? []).map(
    ({ element, message, details }) =>
      `${element?.id ?? element?.text ?? element?.label} (${/at the (top|bottom) of a line/.exec(message ?? '')?.[1] ?? `${details?.lines} lines`}, y ${details?.y})`,
  )
  const ids = (result?.findings ?? []).map(({ element }) => element?.id)
  return {
    passed:
      named.exit === 1 &&
      [...CUT, ...BROKEN].every((id) => ids.includes(id)) &&
      ids.every((id) => [...CUT, ...BROKEN, ...EITHER].includes(id)),
    detail: `frames: ${frames.join('; ')}; named: exit ${named.exit}, findings: ${found.join(', ') || 'none'}; warnings: ${(result?.warnings ?? []).join(' | ') || 'none'}`,
  }
}
