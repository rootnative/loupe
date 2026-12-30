// The smoke check of the probe app's `/scroll-end` screens, on both
// platforms: `inset` counts the bottom edge of a scroll view only when it
// shows the end of its content.

const labelsOf = (checked) =>
  (checked.data?.results?.[0]?.findings ?? []).map(
    ({ element, details }) =>
      `${element.label ?? element.text} ${details.bottom}`,
  )

/**
 * Checks one variant at its top and at its end. `run` runs one loupe command
 * on the probe app, and `link` is the link of the variant.
 */
function endsOf(run, link) {
  const opened = run('open-url', link, '--wait-id', 'row-1')
  const top = run('check', '--rules', 'inset')
  const scrolled = run('scroll-to', '--id', 'last-button')
  const end = run('check', '--rules', 'inset')
  const failed = [opened, scrolled].find((result) => !result.ok)
  return {
    ran: failed === undefined,
    top,
    end,
    detail: failed
      ? JSON.stringify(failed.error)
      : `top exit ${top.exit}; end exit ${end.exit}: ${labelsOf(end).join(', ') || 'no finding'}`,
  }
}

/**
 * `linkOf` gives the link of a route such as `scroll-end/defect`. With
 * `blind`, the tree ends above the bottom bar, as on API 30: then no
 * element shows under the bar, and the defect must pass too.
 */
export function judgeScrollEnd(run, linkOf, { blind = false } = {}) {
  const defect = endsOf(run, linkOf('scroll-end/defect'))
  const fixed = endsOf(run, linkOf('scroll-end/fixed'))
  const found = labelsOf(defect.end)
  const isFound =
    defect.end.exit === 1 &&
    found.length === 1 &&
    found[0].startsWith('Last button')
  return {
    passed:
      defect.ran &&
      fixed.ran &&
      defect.top.exit === 0 &&
      (blind ? defect.end.exit === 0 : isFound) &&
      fixed.top.exit === 0 &&
      fixed.end.exit === 0,
    detail: `defect: ${defect.detail}; fixed: ${fixed.detail}`,
  }
}
