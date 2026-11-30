import { describe, expect, it } from 'vitest'
import { MAX_HIT_SLOPS, readHitSlops, slopOf } from './hit-slop'

interface TestFiber {
  tag: number
  memoizedProps: unknown
  child: TestFiber | null
  sibling: TestFiber | null
}

/** A fiber with its children linked as React links them. */
function fiber(
  tag: number,
  memoizedProps: unknown,
  children: TestFiber[] = [],
): TestFiber {
  children.forEach((child, index) => {
    child.sibling = children[index + 1] ?? null
  })
  return { tag, memoizedProps, child: children[0] ?? null, sibling: null }
}

const view = (props: Record<string, unknown>, children: TestFiber[] = []) =>
  fiber(5, props, children)
const text = (value: string) => fiber(5, {}, [fiber(6, value)])
const component = (children: TestFiber[]) => fiber(0, {}, children)

/** The DevTools hook with one renderer and one root. */
function hookOf(root: TestFiber) {
  return {
    renderers: new Map([[1, {}]]),
    getFiberRoots: () => new Set([{ current: root }]),
  }
}

const all = (size: number) => ({
  top: size,
  right: size,
  bottom: size,
  left: size,
})

describe('slopOf', () => {
  it('takes a number for each side, or the sides of an object', () => {
    expect(slopOf(8)).toEqual(all(8))
    expect(slopOf({ top: 4, bottom: 4 })).toEqual({
      top: 4,
      right: 0,
      bottom: 4,
      left: 0,
    })
  })

  it('gives none for no hitSlop, or one of 0', () => {
    expect(slopOf(undefined)).toBeUndefined()
    expect(slopOf(null)).toBeUndefined()
    expect(slopOf(0)).toBeUndefined()
    expect(slopOf({ top: 0 })).toBeUndefined()
  })
})

describe('readHitSlops', () => {
  it('gives each view with a hitSlop and a name, by testID, label or text', () => {
    const root = component([
      view({ hitSlop: 12, accessibilityLabel: 'Remove tag' }),
      view({ hitSlop: 8, testID: 'chip' }, [text('Filter'), text('chip')]),
      view({ hitSlop: { left: 4, right: 4 }, 'aria-label': 'Next' }),
      view({ accessibilityLabel: 'No slop' }),
      view({ hitSlop: 4 }),
    ])

    expect(readHitSlops(hookOf(root))).toEqual([
      { label: 'Remove tag', slop: all(12) },
      { id: 'chip', text: 'Filter chip', slop: all(8) },
      {
        label: 'Next',
        slop: { top: 0, right: 4, bottom: 0, left: 4 },
      },
    ])
  })

  it('gives each view once, and stops at the limit', () => {
    const many = Array.from({ length: MAX_HIT_SLOPS + 10 }, (_, index) =>
      view({ hitSlop: 4, accessibilityLabel: `Button ${index}` }),
    )
    const twice = view({ hitSlop: 4, accessibilityLabel: 'Button 0' })

    expect(readHitSlops(hookOf(component([twice, ...many])))).toHaveLength(
      MAX_HIT_SLOPS,
    )
  })

  it('gives none with no DevTools hook, and none when the walk fails', () => {
    expect(readHitSlops(undefined)).toBeUndefined()
    expect(readHitSlops({})).toBeUndefined()
    expect(
      readHitSlops({
        renderers: new Map([[1, {}]]),
        getFiberRoots: () => {
          throw new Error('React changed')
        },
      }),
    ).toBeUndefined()
  })
})
