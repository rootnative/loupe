// The probe app's `/fields` for both smoke runs: the results that `ui` and
// `check --rules touch-target` must give there.

const HEIGHT = 24

function everyNode(nodes = []) {
  return nodes.flatMap((node) => [node, ...everyNode(node.children)])
}

/**
 * Three inputs are 24 dp high. The two in a box that focuses them pass,
 * also the one with no name, because the probe reports the reach of the
 * box. The one with only the pressable around the screen is the finding.
 * The tree must give the input in a box with its own height: else the check
 * proves nothing.
 */
export function judgeFields(tree, checked) {
  const boxed = everyNode(tree.data?.nodes).find(
    ({ id }) => id === 'boxed-field',
  )
  const height = boxed?.frame.height
  const [result] = checked.data?.results ?? []
  const found = (result?.findings ?? []).map(
    ({ element }) => element?.id ?? `no id (${element?.type})`,
  )
  const warnings = result?.warnings ?? []
  const reaches = (tree.data?.probe?.hitSlops ?? []).map(
    ({ id, slop }) => `${id ?? 'no id'} ${slop.top} + ${slop.bottom}`,
  )
  return {
    passed:
      checked.exit === 1 &&
      height !== undefined &&
      Math.abs(height - HEIGHT) <= 1 &&
      found.join() === 'bare-field' &&
      result.checked >= 3 &&
      warnings.length === 0,
    detail: `boxed input ${height === undefined ? 'not in the tree' : `${height} high`}; the probe's reach above and below: ${reaches.join(', ') || 'none'}; exit ${checked.exit}; ${result?.checked} checked; findings: ${found.join(', ') || 'none'}; warnings: ${warnings.join(' | ') || 'none'}`,
  }
}
