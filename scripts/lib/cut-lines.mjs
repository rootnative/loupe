// The probe app's `/cut-lines` for both smoke runs: the result that
// `check --rules truncated` must give there.

const CUT = ['cut-own', 'cut-parent']
const WHOLE = ['spill-parent', 'whole-line']
const BOXES = ['clip-box', 'spill-box']

function everyNode(nodes = []) {
  return nodes.flatMap((node) => [node, ...everyNode(node.children)])
}

const round = (value) => Math.round(value * 10) / 10

/**
 * `named` is `check --rules truncated`: the two cut texts are the findings,
 * and the two whole ones aren't. The detail has the frame of each text and
 * box in the tree, because the tree differs on each platform.
 */
export function judgeCutLines(tree, named) {
  const nodes = everyNode(tree.data?.nodes)
  const frames = [...CUT, ...WHOLE, ...BOXES].map((id) => {
    const frame = nodes.find((node) => node.id === id)?.frame
    return frame
      ? `${id} y ${round(frame.y)} to ${round(frame.y + frame.height)}`
      : `${id} not in the tree`
  })
  const result = named.data?.results?.[0]
  const found = (result?.findings ?? []).map(
    ({ element, message, details }) =>
      `${element?.id ?? element?.text ?? element?.label} (${/at the (top|bottom) of a line/.exec(message ?? '')?.[1] ?? 'other'}, y ${details?.y})`,
  )
  const ids = (result?.findings ?? []).map(({ element }) => element?.id)
  return {
    passed: named.exit === 1 && ids.toSorted().join() === CUT.toSorted().join(),
    detail: `frames: ${frames.join('; ')}; named: exit ${named.exit}, findings: ${found.join(', ') || 'none'}; warnings: ${(result?.warnings ?? []).join(' | ') || 'none'}`,
  }
}
