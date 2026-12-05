import { describe, expect, it } from 'vitest'
import { MAX_HIT_SLOPS, readHitSlops, slopOf } from './hit-slop'

interface TestFiber {
  tag: number
  type?: unknown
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
const native = (
  type: string,
  props: Record<string, unknown>,
  children: TestFiber[],
) => ({ ...fiber(5, props, children), type })

// As react-native-screens renders them: a component between the navigator
// and each screen, and one between the screen and its content.
const screen = (props: Record<string, unknown>, children: TestFiber[]) =>
  component([native('RNSScreen', props, [component(children)])])
const stack = (screens: TestFiber[]) => native('RNSScreenStack', {}, screens)
const container = (screens: TestFiber[]) =>
  native('RNSScreenContainer', {}, screens)
const button = (label: string, hitSlop: unknown = 4) =>
  view({ hitSlop, accessibilityLabel: label })
const labelsOf = (root: TestFiber) =>
  readHitSlops(hookOf(root))?.hitSlops.map(({ label }) => label)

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

    expect(readHitSlops(hookOf(root))).toEqual({
      hitSlops: [
        { label: 'Remove tag', slop: all(12) },
        { id: 'chip', text: 'Filter chip', slop: all(8) },
        {
          label: 'Next',
          slop: { top: 0, right: 4, bottom: 0, left: 4 },
        },
      ],
      cut: false,
    })
  })

  it('gives each view once, and says when it stops at the limit', () => {
    const buttons = (count: number) =>
      Array.from({ length: count }, (_, index) => button(`Button ${index}`))
    const twice = button('Button 0')

    const atLimit = readHitSlops(
      hookOf(component([twice, ...buttons(MAX_HIT_SLOPS)])),
    )
    expect(atLimit?.hitSlops).toHaveLength(MAX_HIT_SLOPS)
    expect(atLimit?.cut).toBe(false)

    const over = readHitSlops(hookOf(component(buttons(MAX_HIT_SLOPS + 10))))
    expect(over?.hitSlops).toHaveLength(MAX_HIT_SLOPS)
    expect(over?.cut).toBe(true)
  })

  it('gives only the screen in front of a stack, and the views around it', () => {
    const older = Array.from({ length: MAX_HIT_SLOPS + 10 }, (_, index) =>
      button(`Old ${index}`),
    )
    const root = component([
      button('Switch theme'),
      stack([
        screen({ activityState: 2 }, older),
        screen({ activityState: 2 }, [button('More options', 8)]),
        screen({ activityState: 2 }, [button('More options'), button('Chip')]),
      ]),
    ])

    expect(readHitSlops(hookOf(root))).toEqual({
      hitSlops: [
        { label: 'Switch theme', slop: all(4) },
        { label: 'More options', slop: all(4) },
        { label: 'Chip', slop: all(4) },
      ],
      cut: false,
    })
  })

  it('skips a preloaded screen, and keeps the screen below a transparent modal', () => {
    expect(
      labelsOf(
        stack([
          screen({ activityState: 2 }, [button('Home')]),
          screen({ activityState: 2 }, [button('Detail')]),
          screen({ activityState: 0 }, [button('Preloaded')]),
        ]),
      ),
    ).toEqual(['Detail'])

    expect(
      labelsOf(
        stack([
          screen({ activityState: 2 }, [button('Home')]),
          screen({ activityState: 2 }, [button('Detail')]),
          screen({ activityState: 2, stackPresentation: 'transparentModal' }, [
            button('Modal'),
          ]),
        ]),
      ),
    ).toEqual(['Detail', 'Modal'])
  })

  it('says when a stack shows a see-through modal in front', () => {
    const modal = (stackPresentation: string) =>
      readHitSlops(
        hookOf(
          stack([
            screen({ activityState: 2 }, [button('Map')]),
            screen({ activityState: 2, stackPresentation }, [button('Trek')]),
          ]),
        ),
      )

    expect(modal('transparentModal')?.seeThrough).toBe(true)
    expect(modal('containedTransparentModal')?.seeThrough).toBe(true)
    expect(modal('modal')).not.toHaveProperty('seeThrough')
    expect(modal('push')).not.toHaveProperty('seeThrough')
  })

  it("doesn't count a see-through modal below the screen in front, or in a tab that doesn't show", () => {
    const covered = stack([
      screen({ activityState: 2 }, [button('Home')]),
      screen({ activityState: 2, stackPresentation: 'transparentModal' }, [
        button('Modal'),
      ]),
      screen({ activityState: 2 }, [button('Detail')]),
    ])
    const otherTab = container([
      screen({ activityState: 0 }, [
        stack([
          screen({ activityState: 2 }, [button('Home')]),
          screen({ activityState: 2, stackPresentation: 'transparentModal' }, [
            button('Modal'),
          ]),
        ]),
      ]),
      screen({ activityState: 2 }, [button('Tab')]),
    ])

    expect(readHitSlops(hookOf(covered))).not.toHaveProperty('seeThrough')
    expect(readHitSlops(hookOf(otherTab))).not.toHaveProperty('seeThrough')
  })

  it('gives the screens of a container that show, and the front of a stack inside one', () => {
    const root = container([
      screen({ activityState: 0 }, [button('Other tab')]),
      screen({ activityState: 2 }, [
        stack([
          screen({ activityState: 2 }, [button('Tab home')]),
          screen({ activityState: 2 }, [button('Tab detail')]),
        ]),
      ]),
    ])

    expect(labelsOf(root)).toEqual(['Tab detail'])
  })

  it('walks each view of a stack that has no screen it knows', () => {
    expect(
      labelsOf(stack([button('First'), component([button('Second')])])),
    ).toEqual(['First', 'Second'])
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
