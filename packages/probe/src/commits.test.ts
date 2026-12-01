import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { afterCommits, type CommitHook } from './commits'

/** A hook as React DevTools installs it: it keeps the roots of each commit. */
function devToolsHook() {
  const hook: CommitHook & { roots: unknown[] } = {
    roots: [],
    onCommitFiberRoot(
      this: { roots: unknown[] },
      _renderer: number,
      root: unknown,
    ) {
      this.roots.push(root)
      return 'kept'
    },
  }
  const commit = (root: unknown) =>
    (hook.onCommitFiberRoot as (...args: unknown[]) => unknown).call(
      hook,
      1,
      root,
    )
  return { hook, commit }
}

beforeEach(() => {
  vi.useFakeTimers()
})

afterEach(() => {
  vi.useRealTimers()
})

describe('afterCommits', () => {
  it('reads once, a delay after a run of commits', () => {
    const { hook, commit } = devToolsHook()
    const read = vi.fn()
    afterCommits(read, 200, hook)

    commit('a')
    commit('b')
    vi.advanceTimersByTime(199)
    expect(read).not.toHaveBeenCalled()
    vi.advanceTimersByTime(1)
    expect(read).toHaveBeenCalledTimes(1)

    commit('c')
    vi.advanceTimersByTime(200)
    expect(read).toHaveBeenCalledTimes(2)
  })

  it("keeps the hook's own work: its arguments, its this, and its result", () => {
    const { hook, commit } = devToolsHook()
    afterCommits(vi.fn(), 200, hook)

    expect(commit('root')).toBe('kept')
    expect(hook.roots).toEqual(['root'])
  })

  it('wraps the hook once for each listener', () => {
    const { hook, commit } = devToolsHook()
    const first = vi.fn()
    const second = vi.fn()
    afterCommits(first, 200, hook)
    const wrapped = hook.onCommitFiberRoot
    afterCommits(second, 200, hook)

    expect(hook.onCommitFiberRoot).toBe(wrapped)
    commit('root')
    vi.advanceTimersByTime(200)
    expect(first).toHaveBeenCalledTimes(1)
    expect(second).toHaveBeenCalledTimes(1)
    expect(hook.roots).toEqual(['root'])
  })

  it('stops, also with a read that waits', () => {
    const { hook, commit } = devToolsHook()
    const read = vi.fn()
    const stop = afterCommits(read, 200, hook)

    commit('a')
    stop()
    vi.advanceTimersByTime(200)
    commit('b')
    vi.advanceTimersByTime(200)
    expect(read).not.toHaveBeenCalled()
    expect(hook.roots).toEqual(['a', 'b'])
  })

  it('never breaks the app: a read that throws stays in the probe', () => {
    const { hook, commit } = devToolsHook()
    const read = vi.fn(() => {
      throw new Error('broken read')
    })
    afterCommits(read, 0, hook)

    expect(commit('root')).toBe('kept')
    expect(() => vi.advanceTimersByTime(0)).not.toThrow()
    expect(read).toHaveBeenCalledTimes(1)
  })

  it('does nothing with no hook, or a hook with no commit call', () => {
    const read = vi.fn()
    const empty: CommitHook = {}

    afterCommits(read, 200, undefined)()
    afterCommits(read, 200, empty)()
    expect(empty).toEqual({})
    expect(read).not.toHaveBeenCalled()
  })
})
