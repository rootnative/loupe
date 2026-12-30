import { describe, expect, it } from 'vitest'
import {
  MAX_HIT_SLOPS,
  MAX_PRESSABLES,
  MAX_TURNED,
  readHitSlops,
  slopOf,
} from './hit-slop'

interface TestFiber {
  tag: number
  type?: unknown
  memoizedProps: unknown
  stateNode?: unknown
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

  it('gives each view its frame, so two views with one name at two places both count', () => {
    const send = (y: number, hitSlop: number) => ({
      ...button('Send', hitSlop),
      stateNode: { node: { y } },
    })
    const probe = {
      ...view({ accessibilityLabel: 'loupe:{"v":1}' }),
      stateNode: { node: { y: 0 } },
    }
    const root = component([probe, send(120, 8), send(180, 4), send(240, 4)])
    // Fabric calls back in the same call: a view 32 high at its `y`, and
    // the probe 1 × 1 at the corner of the window.
    const manager = {
      measureInWindow: (
        node: unknown,
        callback: (x: number, y: number, width: number, height: number) => void,
      ) => {
        const { y } = node as { y: number }
        if (y === 0) callback(0, 0, 1, 1)
        else callback(16, y, 84.333, 32)
      },
    }

    expect(readHitSlops(hookOf(root), { manager })).toEqual({
      hitSlops: [
        {
          label: 'Send',
          slop: all(8),
          frame: { x: 16, y: 120, width: 84.33, height: 32 },
        },
        {
          label: 'Send',
          slop: all(4),
          frame: { x: 16, y: 180, width: 84.33, height: 32 },
        },
        {
          label: 'Send',
          slop: all(4),
          frame: { x: 16, y: 240, width: 84.33, height: 32 },
        },
      ],
      cut: false,
      origin: { x: 0, y: 0 },
    })
  })

  describe('a view outside the window, which a scroll can bring in', () => {
    const at = (label: string, y: number) => ({
      ...button(label),
      stateNode: {
        getBoundingClientRect: () => ({
          left: 0,
          top: y,
          width: 100,
          height: 40,
        }),
      },
    })
    const read = (views: TestFiber[]) =>
      readHitSlops(hookOf(component(views)), {
        window: { width: 400, height: 874 },
      })

    it('comes after the views in the window, the nearest first', () => {
      const reading = read([
        at('Far below', 1400),
        at('Shown', 600),
        at('Above', -200),
        at('Below', 874),
        button('No frame'),
      ])

      expect(reading?.hitSlops.map(({ label }) => label)).toEqual([
        'Shown',
        'No frame',
        'Below',
        'Above',
        'Far below',
      ])
      expect(reading?.cut).toBe(false)
    })

    it('never takes the place of a view in the window at the limit', () => {
      const reading = read([
        ...Array.from({ length: MAX_HIT_SLOPS }, (_, index) =>
          at(`Row ${index}`, 900 + index * 40),
        ),
        at('Shown', 600),
      ])

      const labels = reading?.hitSlops.map(({ label }) => label)
      expect(labels).toHaveLength(MAX_HIT_SLOPS)
      expect(labels?.[0]).toBe('Shown')
      expect(labels).not.toContain(`Row ${MAX_HIT_SLOPS - 1}`)
      expect(reading?.cut).toBe(true)
    })
  })

  it("gives no frame where the measure doesn't call back at once, as in the old architecture", () => {
    const root = component([
      { ...button('Later'), stateNode: { node: {} } },
      { ...button('Empty'), stateNode: { node: {} } },
    ])
    let calls = 0
    const manager = {
      measureInWindow: (
        _node: unknown,
        callback: (x: number, y: number, width: number, height: number) => void,
      ) => {
        calls += 1
        // A Fabric surface with no layout yet gives a frame of no size.
        if (calls === 2) callback(0, 0, 0, 0)
      },
    }

    expect(readHitSlops(hookOf(root), { manager })?.hitSlops).toEqual([
      { label: 'Later', slop: all(4) },
      { label: 'Empty', slop: all(4) },
    ])
  })

  it('gives each view with a name in a turned view, the turned view too', () => {
    const root = component([
      view({
        accessibilityLabel: 'Add a part',
        style: [{ bottom: 40 }, { transform: [{ rotate: '20deg' }] }],
      }),
      view({ style: { transform: [{ rotateZ: '0.35rad' }] } }, [
        view({ testID: 'badge' }),
        text('New'),
        view({
          accessibilityLabel: 'Inner',
          style: { transform: [{ rotate: '5deg' }] },
        }),
        view({ accessibilityLabel: 'loupe:{"v":1}' }),
      ]),
      view({
        accessibilityLabel: 'Flat',
        style: { transform: [{ rotate: '0deg' }, { scale: 2 }] },
      }),
    ])

    expect(readHitSlops(hookOf(root))).toEqual({
      hitSlops: [],
      cut: false,
      turned: [
        { label: 'Add a part' },
        { text: 'New' },
        { id: 'badge' },
        { label: 'Inner' },
      ],
    })
  })

  it('reads a turn in each form of transform that React Native takes', () => {
    const styled = (label: string, style: unknown) =>
      view({ accessibilityLabel: label, style })
    const root = component([
      styled('Text', { transform: 'translateX(4px) rotate(20deg)' }),
      styled('Text of 0', { transform: 'rotate(0deg) scale(2)' }),
      styled('Text matrix', { transform: 'matrix(0, 1, -1, 0, 0, 0)' }),
      styled('Skew', { transform: [{ skewX: '10deg' }] }),
      styled('Tilt', {
        transform: [{ perspective: 800 }, { rotateY: '30deg' }],
      }),
      styled('Matrix', { transform: [{ matrix: [0, 1, -1, 0, 0, 0] }] }),
      styled('Animated', { transform: [{ rotate: { _value: 0.5 } }] }),
      styled('Number', { transform: [{ rotate: 0.5 }] }),
      styled('Number of 0', { transform: [{ rotate: 0 }] }),
      styled('Nested', [[{ transform: [{ rotate: '1rad' }] }], null, false]),
      styled('Undone', [
        { transform: [{ rotate: '20deg' }] },
        { transform: [] },
      ]),
      styled('Kept', [{ transform: [{ rotate: '20deg' }] }, { opacity: 0.5 }]),
      styled('Scaled', { transform: [{ scale: 2 }, { translateY: -4 }] }),
      styled('No transform', { opacity: 1 }),
    ])

    expect(
      readHitSlops(hookOf(root))?.turned?.map(({ label }) => label),
    ).toEqual([
      'Text',
      'Text matrix',
      'Skew',
      'Tilt',
      'Matrix',
      'Animated',
      'Number',
      'Nested',
      'Kept',
    ])
  })

  it('gives the frame of a view in a turned view, and leaves out one outside the window', () => {
    const at = (label: string, y: number) => ({
      ...view({
        accessibilityLabel: label,
        style: { transform: [{ rotate: '20deg' }] },
      }),
      stateNode: {
        getBoundingClientRect: () => ({
          left: 330.22,
          top: y,
          width: 71.78,
          height: 71.78,
        }),
      },
    })
    const root = component([at('Add a part', 770.11), at('Below', 900)])

    expect(
      readHitSlops(hookOf(root), { window: { width: 402, height: 874 } })
        ?.turned,
    ).toEqual([
      {
        label: 'Add a part',
        frame: { x: 330.22, y: 770.11, width: 71.78, height: 71.78 },
      },
    ])
  })

  it('says when the views in turned views stop at the limit', () => {
    const items = (count: number) =>
      Array.from({ length: count }, (_, index) =>
        view({ accessibilityLabel: `Item ${index}` }),
      )
    const turnedList = (count: number) =>
      readHitSlops(
        hookOf(
          view({ style: { transform: [{ rotate: '90deg' }] } }, items(count)),
        ),
      )

    const atLimit = turnedList(MAX_TURNED)
    expect(atLimit?.turned).toHaveLength(MAX_TURNED)
    expect(atLimit).not.toHaveProperty('turnedCut')

    const over = turnedList(MAX_TURNED + 5)
    expect(over?.turned).toHaveLength(MAX_TURNED)
    expect(over?.turnedCut).toBe(true)
  })

  it('reads the turned views after the hitSlops stop at their limit', () => {
    const buttons = Array.from({ length: MAX_HIT_SLOPS + 1 }, (_, index) =>
      button(`Button ${index}`),
    )
    const reading = readHitSlops(
      hookOf(
        component([
          ...buttons,
          view({
            accessibilityLabel: 'Add a part',
            style: { transform: [{ rotate: '20deg' }] },
          }),
        ]),
      ),
    )

    expect(reading?.cut).toBe(true)
    expect(reading?.turned).toEqual([{ label: 'Add a part' }])
  })

  describe('a text input in a pressable that takes the press for it', () => {
    type Frame = [x: number, y: number, width: number, height: number]
    const onClick = () => {}
    const frames = new Map<object, Frame>()
    const manager = {
      measureInWindow: (node: unknown, callback: (...frame: Frame) => void) => {
        const frame = frames.get(node as object)
        if (frame) callback(...frame)
      },
    }
    const at = (frame: Frame, fiberAt: TestFiber) => {
      const node = {}
      frames.set(node, frame)
      return { ...fiberAt, stateNode: { node } }
    }
    const input = (
      props: Record<string, unknown> = { accessibilityLabel: 'Email' },
      frame: Frame = [40, 216, 322, 24.33],
      type = 'RCTSinglelineTextInputView',
    ) => at(frame, native(type, props, []))
    const box = (
      children: TestFiber[],
      props: Record<string, unknown> = {},
      frame: Frame = [24, 200, 354, 56],
    ) =>
      at(
        frame,
        view({ onClick, accessible: false, ...props }, [component(children)]),
      )
    const read = (root: TestFiber) =>
      readHitSlops(hookOf(root), { manager })?.hitSlops
    const reach = { top: 16, right: 16, bottom: 15.67, left: 16 }
    const frame = { x: 40, y: 216, width: 322, height: 24.33 }

    it.each([
      'RCTSinglelineTextInputView',
      'RCTMultilineTextInputView',
      'AndroidTextInput',
    ])('gives the reach of the pressable as the hitSlop of a %s', (type) => {
      const root = box([input({ testID: 'email' }, undefined, type)])

      expect(read(root)).toEqual([{ id: 'email', slop: reach, frame }])
    })

    it('gives an input with no name too, by its frame', () => {
      expect(read(box([input({})]))).toEqual([{ slop: reach, frame }])
    })

    it("keeps the larger side of the reach and the input's own hitSlop", () => {
      const root = box([
        input({ accessibilityLabel: 'Email', hitSlop: { top: 20, left: 4 } }),
      ])

      expect(read(root)?.[0]?.slop).toEqual({ ...reach, top: 20 })
    })

    it('takes the outer one of two pressables, and no side below 0', () => {
      const inner = box([input()], {}, [40, 210, 300, 36])
      expect(read(inner)?.[0]?.slop).toEqual({
        top: 6,
        right: 0,
        bottom: 5.67,
        left: 0,
      })
      expect(read(box([inner]))?.[0]?.slop).toEqual(reach)
    })

    it.each<[string, TestFiber]>([
      [
        'around a whole screen, which can close the keyboard',
        box([input()], {}, [0, 0, 402, 874]),
      ],
      [
        'with two inputs in it',
        box([input(), input({ accessibilityLabel: 'Password' })]),
      ],
      ['that is an element of its own', box([input()], { accessible: true })],
      ['with no press', box([input()], { onClick: undefined })],
      ['with the size of the input', box([input()], {}, [40, 216, 322, 24.33])],
      ['with no input', box([view({ accessibilityLabel: 'Email' })])],
    ])('leaves out a pressable %s', (_, root) => {
      expect(read(root)).toEqual([])
    })

    it('gives none where the probe cannot measure, as in the old architecture', () => {
      const root = view({ onClick, accessible: false }, [
        native('AndroidTextInput', { testID: 'email' }, []),
      ])

      expect(read(root)).toEqual([])
    })

    it('takes a pressable with no keyboard stop on the web', () => {
      const onPage = ([x, y, width, height]: Frame, fiberAt: TestFiber) => ({
        ...fiberAt,
        stateNode: {
          getBoundingClientRect: () => ({ left: x, top: y, width, height }),
        },
      })
      const page = (tabIndex?: unknown) =>
        onPage(
          [24, 200, 354, 56],
          native('div', { onClick, tabIndex }, [
            onPage(
              [40, 216, 322, 24.33],
              native('input', { 'aria-label': 'Email' }, []),
            ),
          ]),
        )

      const found = [{ label: 'Email', slop: reach, frame }]
      expect(read(page(-1))).toEqual(found)
      expect(read(page('-1'))).toEqual(found)
      expect(read(page())).toEqual(found)
      expect(read(page(0))).toEqual([])
    })
  })

  describe('the views that take a press which iOS does not show', () => {
    const box = { x: 0, y: 760, width: 80.33, height: 80 }
    const onClick = () => {}
    const at = (fiberAt: TestFiber, { x, y, width, height } = box) => ({
      ...fiberAt,
      stateNode: {
        getBoundingClientRect: () => ({ left: x, top: y, width, height }),
      },
    })
    const press = (label: string, props: Record<string, unknown> = {}) =>
      at(view({ onClick, accessibilityLabel: label, ...props }))
    const read = (root: TestFiber) =>
      readHitSlops(hookOf(root), {
        window: { width: 402, height: 874 },
        pressables: true,
      })

    it('gives a tab with its names and its frame', () => {
      const root = component([
        at(view({ onClick, role: 'tab', testID: 'tab-scan' }, [text('Scan')])),
      ])

      expect(read(root)).toEqual({
        hitSlops: [],
        cut: false,
        pressables: [{ id: 'tab-scan', text: 'Scan', frame: box }],
      })
    })

    it('leaves out a button, which iOS shows, and a view with no press', () => {
      const root = component([
        press('No role'),
        press('Radio', { accessibilityRole: 'radio' }),
        press('Role wins', { role: 'tab', accessibilityRole: 'button' }),
        at(native('RNGestureHandlerButton', { testID: 'gesture' }, [])),
        press('Button', { role: 'button' }),
        press('Old button', { accessibilityRole: 'button' }),
        press('Toggle', { role: 'togglebutton' }),
        at(view({ accessibilityLabel: 'Card' })),
        at(view({ onClick: undefined, accessibilityLabel: 'Off' })),
      ])

      expect(
        read(root)?.pressables?.map(({ id, label }) => label ?? id),
      ).toEqual(['No role', 'Radio', 'Role wins', 'gesture'])
    })

    it('leaves out a view with no name or with no frame', () => {
      const root = component([
        at(view({ onClick })),
        view({ onClick, accessibilityLabel: 'Not measured' }),
      ])

      expect(read(root)?.pressables).toEqual([])
    })

    it('gives a view outside the window after the ones in it', () => {
      const root = component([
        at(view({ onClick, accessibilityLabel: 'Below' }), { ...box, y: 900 }),
        press('Shown'),
      ])

      expect(read(root)?.pressables?.map(({ label }) => label)).toEqual([
        'Shown',
        'Below',
      ])
    })

    it('says when they stop at the limit', () => {
      const tabs = (count: number) =>
        read(
          component(
            Array.from({ length: count }, (_, index) => press(`Tab ${index}`)),
          ),
        )

      const atLimit = tabs(MAX_PRESSABLES)
      expect(atLimit?.pressables).toHaveLength(MAX_PRESSABLES)
      expect(atLimit).not.toHaveProperty('pressablesCut')

      const over = tabs(MAX_PRESSABLES + 1)
      expect(over?.pressables).toHaveLength(MAX_PRESSABLES)
      expect(over?.pressablesCut).toBe(true)
    })

    it("doesn't say so when only views outside the window are left out", () => {
      const reading = read(
        component(
          Array.from({ length: MAX_PRESSABLES + 1 }, (_, index) =>
            at(view({ onClick, accessibilityLabel: `Row ${index}` }), {
              ...box,
              y: index === 0 ? 100 : 900 + index * 80,
            }),
          ),
        ),
      )

      expect(reading?.pressables).toHaveLength(MAX_PRESSABLES)
      expect(reading).not.toHaveProperty('pressablesCut')
    })

    it('reads them only when the options ask for it', () => {
      expect(readHitSlops(hookOf(press('Scan')))).toEqual({
        hitSlops: [],
        cut: false,
      })
    })
  })

  describe('where the content of a scroll view ends', () => {
    type Box = [x: number, y: number, width: number, height: number]
    const PAGE: Box = [0, 0, 400, 800]
    const manager = {
      measureInWindow: (node: unknown, callback: (...frame: Box) => void) =>
        callback(...(node as { box: Box }).box),
    }
    const host = (
      type: string,
      box: Box,
      props: Record<string, unknown> = {},
      children: TestFiber[] = [],
    ) => ({ ...native(type, props, children), stateNode: { node: { box } } })
    const row = (value: string, y: number, props = {}) =>
      host('RCTText', [16, y, 368, 20], props, [fiber(6, value)])
    /** A scroll view with content of 2000 dp, scrolled down by 100. */
    const page = (children: TestFiber[], props = {}, height = 2000) =>
      host('RCTScrollView', PAGE, props, [
        component([host('RCTView', [0, -100, 400, height], {}, children)]),
      ])
    const read = (root: TestFiber) =>
      readHitSlops(hookOf(root), {
        manager,
        window: { width: 400, height: 800 },
        scrolls: true,
      })?.scrolls

    it('gives the lowest views, and how far the content goes below each', () => {
      const root = page([
        row('Title', 0),
        row('Second', 1700),
        row('Terms', 1780, { testID: 'terms' }),
        host('RCTView', [16, 1820, 368, 48], { accessibilityLabel: 'Save' }),
      ])

      expect(read(root)).toEqual([
        {
          frame: { x: 0, y: 0, width: 400, height: 800 },
          last: [
            { label: 'Save', height: 48, below: 32 },
            { id: 'terms', height: 20, below: 100 },
            { text: 'Second', height: 20, below: 180 },
          ],
        },
      ])
    })

    it('leaves out a name that two views have: loupe could take the wrong row', () => {
      const button = (y: number, testID: string) =>
        host('RCTView', [300, y, 48, 48], {
          accessibilityLabel: 'Delete',
          testID,
        })
      const root = page([
        row('Delete', 1600),
        button(1700, 'delete'),
        button(1800, 'delete'),
        row('Row 9', 1500),
      ])

      expect(read(root)?.[0]?.last).toEqual([
        { text: 'Delete', height: 20, below: 280 },
        { text: 'Row 9', height: 20, below: 380 },
      ])
    })

    it('leaves out the views in a scroll view inside it, which moves them too', () => {
      const root = page([
        row('Title', 0),
        host('AndroidHorizontalScrollView', [0, 1700, 400, 100], {}, [
          row('Card', 1740),
        ]),
        host('RCTScrollView', [0, 400, 400, 100], {}, [
          host('RCTView', [0, 400, 400, 300], {}, [row('Inner', 450)]),
        ]),
      ])

      expect(
        read(root)?.map(({ last }) => last.map(({ text: name }) => name)),
      ).toEqual([['Title'], ['Inner']])
    })

    it('gives none for a list upside down, and for content that fits', () => {
      const rows = [row('Title', 0)]

      expect(
        read(page(rows, { style: [{ transform: [{ scale: -1 }] }] })),
      ).toBeUndefined()
      expect(read(page(rows, {}, 800))).toBeUndefined()
    })

    it('reads them only when the options ask for it', () => {
      expect(
        readHitSlops(hookOf(page([row('Title', 0)])), { manager }),
      ).not.toHaveProperty('scrolls')
    })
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
