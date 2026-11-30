import { type ProbeHitSlop, type ProbeInsets } from './report'

/** The fields of a React fiber that the walk reads. */
interface Fiber {
  tag: number
  memoizedProps: unknown
  child: Fiber | null
  sibling: Fiber | null
}

/** The React DevTools hook that React Native installs in development. */
interface DevToolsHook {
  renderers?: Map<number, unknown>
  getFiberRoots?: (rendererId: number) => Set<{ current: Fiber | null }>
}

// React's numbers for a host view and for a run of raw text.
const HOST_COMPONENT = 5
const HOST_TEXT = 6

/** The most views that the report holds, so the label stays small. */
export const MAX_HIT_SLOPS = 200

type Props = Record<string, unknown>

const propsOf = (fiber: Fiber): Props =>
  typeof fiber.memoizedProps === 'object' && fiber.memoizedProps !== null
    ? (fiber.memoizedProps as Props)
    : {}

const stringOf = (value: unknown): string | undefined =>
  typeof value === 'string' && value.trim() !== '' ? value : undefined

/** `hitSlop` as React Native takes it: a number, or a part of each side. */
export function slopOf(value: unknown): ProbeInsets | undefined {
  let slop: ProbeInsets | undefined
  if (typeof value === 'number') {
    slop = { top: value, right: value, bottom: value, left: value }
  } else if (typeof value === 'object' && value !== null) {
    const side = (key: string) => {
      const part = (value as Props)[key]
      return typeof part === 'number' ? part : 0
    }
    slop = {
      top: side('top'),
      right: side('right'),
      bottom: side('bottom'),
      left: side('left'),
    }
  }
  return slop && Object.values(slop).some((part) => part > 0) ? slop : undefined
}

/** Each fiber below `fiber`, depth first, with no recursion. */
function* below(fiber: Fiber | null): Generator<Fiber> {
  const stack: Fiber[] = fiber ? [fiber] : []
  for (let next = stack.pop(); next; next = stack.pop()) {
    yield next
    if (next.sibling) stack.push(next.sibling)
    if (next.child) stack.push(next.child)
  }
}

/** The raw text inside a view, joined with a space, as iOS joins it. */
function textIn(view: Fiber): string | undefined {
  const parts: string[] = []
  for (const fiber of below(view.child)) {
    if (fiber.tag === HOST_TEXT && typeof fiber.memoizedProps === 'string') {
      parts.push(fiber.memoizedProps)
    }
  }
  return stringOf(parts.join(' ').replace(/\s+/g, ' ').trim())
}

/** The hitSlop of one host view, with the names that loupe matches. */
function hitSlopOf(view: Fiber): ProbeHitSlop | undefined {
  const props = propsOf(view)
  const slop = slopOf(props.hitSlop)
  if (!slop) return undefined
  const id = stringOf(props.testID) ?? stringOf(props.nativeID)
  const label =
    stringOf(props.accessibilityLabel) ?? stringOf(props['aria-label'])
  const text = textIn(view)
  if (!id && !label && !text) return undefined
  return { id, label, text, slop }
}

/**
 * The hitSlop of each host view in the app's React tree that loupe can
 * match to an element of the UI tree: by its testID, its label, or the text
 * inside it. Undefined when React Native has no DevTools hook (not in
 * development) or the walk fails: a development helper must never crash the
 * app. The tree also holds screens that are mounted but don't show.
 */
export function readHitSlops(
  hook: DevToolsHook | undefined = (
    globalThis as { __REACT_DEVTOOLS_GLOBAL_HOOK__?: DevToolsHook }
  ).__REACT_DEVTOOLS_GLOBAL_HOOK__,
): ProbeHitSlop[] | undefined {
  try {
    if (!hook?.renderers || !hook.getFiberRoots) return undefined
    const found = new Map<string, ProbeHitSlop>()
    for (const rendererId of hook.renderers.keys()) {
      for (const root of hook.getFiberRoots(rendererId)) {
        for (const fiber of below(root.current)) {
          if (fiber.tag !== HOST_COMPONENT) continue
          const hitSlop = hitSlopOf(fiber)
          if (!hitSlop) continue
          found.set(JSON.stringify(hitSlop), hitSlop)
          if (found.size >= MAX_HIT_SLOPS) return [...found.values()]
        }
      }
    }
    return [...found.values()]
  } catch {
    return undefined
  }
}
