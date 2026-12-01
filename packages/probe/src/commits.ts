/** The part of the React DevTools hook that React calls after each commit. */
export interface CommitHook {
  onCommitFiberRoot?: unknown
}

type OnCommit = ((...args: unknown[]) => unknown) & {
  [LISTENERS]?: Set<() => void>
}

// `Symbol.for`, so a module that Fast Refresh loads again finds the wrapper
// of the module before it and doesn't wrap it a second time.
const LISTENERS = Symbol.for('@rootnative/loupe-probe.commit-listeners')

const globalHook = () =>
  (globalThis as { __REACT_DEVTOOLS_GLOBAL_HOOK__?: CommitHook })
    .__REACT_DEVTOOLS_GLOBAL_HOOK__

/**
 * The listeners of the hook's commit wrapper. On the first call, it puts
 * the wrapper in place of `onCommitFiberRoot`. The wrapper calls the
 * original first, with its arguments, and gives its result: React DevTools
 * keeps its list of roots there.
 */
function listenersOf(hook: CommitHook): Set<() => void> | undefined {
  const current = hook.onCommitFiberRoot
  if (typeof current !== 'function') return undefined
  const wrapped = (current as OnCommit)[LISTENERS]
  if (wrapped) return wrapped

  const original = current as OnCommit
  const listeners = new Set<() => void>()
  const onCommitFiberRoot: OnCommit = function (this: unknown, ...args) {
    const result = original.apply(this, args)
    for (const listener of listeners) {
      try {
        listener()
      } catch {
        // A development helper must never break a commit of the app.
      }
    }
    return result
  }
  onCommitFiberRoot[LISTENERS] = listeners
  hook.onCommitFiberRoot = onCommitFiberRoot
  return listeners
}

/**
 * Calls `read` at most once each `delay` ms after a commit of React
 * anywhere in the app, so a view that mounts after the probe's own render
 * gets into the report. React calls the hook in its commit phase, so the
 * listener only sets a timer. Gives a function that stops it. With no hook,
 * or a hook with no `onCommitFiberRoot`, it does nothing.
 */
export function afterCommits(
  read: () => void,
  delay: number,
  hook: CommitHook | undefined = globalHook(),
): () => void {
  let timer: ReturnType<typeof setTimeout> | undefined
  const listener = () => {
    if (timer !== undefined) return
    timer = setTimeout(() => {
      timer = undefined
      try {
        read()
      } catch {
        // A development helper must never crash the app.
      }
    }, delay)
  }
  let listeners: Set<() => void> | undefined
  try {
    listeners = hook ? listenersOf(hook) : undefined
    listeners?.add(listener)
  } catch {
    listeners = undefined
  }
  return () => {
    listeners?.delete(listener)
    if (timer !== undefined) clearTimeout(timer)
    timer = undefined
  }
}
