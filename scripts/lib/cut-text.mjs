// The probe app's `/cut-text` for both smoke runs: the results that `ui` and
// `check` must give there.

const CUT = ['cut-line', 'cut-lines', 'cut-dark', 'cut-middle', 'cut-in-card']
/** On iOS, a card that is one element takes the place of the text in it. */
const CARD = 'card'
const LONG = 'Buy 40 shares of the sample company at 500 rupees each'

const cutIdOf = (id) => (id === CARD ? 'cut-in-card' : id)

function everyNode(nodes = []) {
  return nodes.flatMap((node) => [node, ...everyNode(node.children)])
}

/**
 * `named` is `check --rules truncated`: the cut texts are the findings.
 * `usual` is `check` with no rules: the same texts are one warning, and the
 * rule passes. The tree must give each cut text whole: else the check proves
 * nothing.
 */
export function judgeCutText(tree, named, usual) {
  const nodes = everyNode(tree.data?.nodes)
  const notWhole = CUT.filter(
    (cut) =>
      !nodes.some(
        ({ id, text, label }) =>
          cutIdOf(id) === cut && (text || label)?.includes(LONG),
      ),
  )
  const found = (named.data?.results?.[0]?.findings ?? []).map(
    ({ element }) => cutIdOf(element?.id) ?? element?.text ?? element?.label,
  )
  const rule = usual.data?.results?.find((each) => each.rule === 'truncated')
  const warnings = rule?.warnings ?? []
  return {
    passed:
      notWhole.length === 0 &&
      named.exit === 1 &&
      found.toSorted().join() === CUT.toSorted().join() &&
      rule?.passed === true &&
      rule.findings.length === 0 &&
      warnings.length === 1 &&
      warnings[0].includes(`cuts ${CUT.length} texts`),
    detail: `not whole in the tree: ${notWhole.join(', ') || 'none'}; named: exit ${named.exit}, findings: ${found.join(', ') || 'none'}; by default: ${rule ? `passed ${rule.passed}, ${rule.findings.length} findings` : 'no truncated rule'}, warnings: ${warnings.join(' | ') || 'none'}`,
  }
}
