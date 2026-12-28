import { describe, expect, it } from 'vitest'
import {
  cutAtIncomingEdge,
  scrollStroke,
  scrollViewFor,
  scrollViewsFor,
  shownFrame,
  viewContent,
} from './scroll'
import { type UiNode } from './ui'

const SCREEN = { width: 400, height: 800 }

function node(
  [x, y, width, height]: [number, number, number, number],
  extra: Partial<UiNode> = {},
): UiNode {
  return {
    type: 'android.view.ViewGroup',
    frame: { x, y, width, height },
    ...extra,
  }
}

function scroller(
  frame: [number, number, number, number],
  type = 'android.widget.ScrollView',
  children: UiNode[] = [],
  id?: string,
): UiNode {
  return node(frame, { type, scrollable: true, children, id })
}

describe('scrollViewFor', () => {
  it('takes the innermost scroll view: a list in a scrolling page', () => {
    const list = scroller(
      [0, 300, 400, 500],
      'androidx.recyclerview.widget.RecyclerView',
    )
    const page = scroller([0, 0, 400, 800], undefined, [list])

    expect(scrollViewFor([page], 'down', SCREEN, 'android')).toBe(list)
  })

  it('takes the scroll view of the axis: a carousel in a page', () => {
    const carousel = scroller(
      [0, 100, 400, 200],
      'android.widget.HorizontalScrollView',
    )
    const page = scroller([0, 0, 400, 800], undefined, [carousel])

    expect(scrollViewFor([page], 'down', SCREEN, 'android')).toBe(page)
    expect(scrollViewFor([page], 'right', SCREEN, 'android')).toBe(carousel)
  })

  it('takes any scroll view when none scrolls along the axis', () => {
    const list = scroller([0, 0, 400, 800])

    expect(scrollViewFor([list], 'left', SCREEN, 'android')).toBe(list)
  })

  it('takes the largest of two, and leaves out one off the screen or with no size', () => {
    const small = scroller([0, 0, 400, 100])
    const large = scroller([0, 100, 400, 700])
    const away = scroller([400, 0, 900, 800])
    const flat = scroller([0, 0, 0, 0])

    expect(
      scrollViewFor([small, large, away, flat], 'down', SCREEN, 'android'),
    ).toBe(large)
    expect(
      scrollViewFor(
        [away, flat, node([0, 0, 400, 800])],
        'down',
        SCREEN,
        'android',
      ),
    ).toBeNull()
  })

  it('takes the scroll view with the id, which must scroll', () => {
    const named = scroller(
      [0, 0, 400, 100],
      undefined,
      [],
      'com.example:id/list',
    )
    const inner = scroller([0, 100, 400, 700])
    const plain = node([0, 0, 400, 50], { id: 'header' })

    expect(
      scrollViewFor([named, inner, plain], 'down', SCREEN, 'android', 'list'),
    ).toBe(named)
    expect(() =>
      scrollViewFor([named, plain], 'down', SCREEN, 'android', 'header'),
    ).toThrow(
      expect.objectContaining({
        code: 'element_not_found',
        message: 'The element with the id "header" doesn\'t scroll.',
      }),
    )
    expect(() =>
      scrollViewFor([named], 'down', SCREEN, 'android', 'nope'),
    ).toThrow(expect.objectContaining({ code: 'element_not_found' }))
  })
})

describe('scrollViewFor on iOS, with rows of horizontal lists in a page', () => {
  // A page (0, 126, 402 × 714) whose content goes past its bottom, with a
  // horizontal list for each size. Each list holds one button that fits,
  // and the tree names no axis. The last list shows only its top 1.67 pt.
  const IPHONE = { width: 402, height: 874 }
  const row = (y: number, height: number) =>
    node([24, y, 354, height], {
      type: 'scrollView',
      scrollable: true,
      children: [node([24, y, 120, height], { type: 'button', label: 'More' })],
    })
  const rows = [
    row(150, 56),
    row(330, 64),
    row(520, 72),
    row(700, 80),
    row(872.33, 96.33),
  ]
  const page = node([0, 126, 402, 714], {
    type: 'scrollView',
    scrollable: true,
    children: [node([0, 126, 402, 1100], { type: 'other', children: rows })],
  })

  it('takes the page: a list whose content fits scrolls along no axis', () => {
    expect(scrollViewFor([page], 'down', IPHONE, 'ios')).toBe(page)
  })

  it('leaves out a scroll view with too little on the screen to drag', () => {
    const lists = node([0, 0, 402, 874], { type: 'other', children: rows })

    expect(scrollViewFor([lists], 'down', IPHONE, 'ios')).not.toBe(rows[4])
  })

  it('drags inside the part of the view on the screen', () => {
    const tall = node([0, 126, 402, 1000], { type: 'scrollView' })
    const { from, to } = scrollStroke(shownFrame(tall.frame, IPHONE), 'down')

    for (const point of [from, to]) {
      expect(point.y).toBeGreaterThanOrEqual(126)
      expect(point.y).toBeLessThanOrEqual(874)
    }
  })
})

describe('scrollViewsFor', () => {
  const named = (label: string) => (each: UiNode) => each.label === label
  const target = node([0, 900, 400, 40], { label: 'Target' })
  const tall = node([0, 0, 400, 2000])

  it('gives the scroll views around the element, from the inside out', () => {
    const list = scroller([0, 400, 400, 300], undefined, [target])
    const other = scroller([0, 0, 400, 390])
    const page = scroller([0, 0, 400, 800], undefined, [other, list])

    expect(
      scrollViewsFor([page], 'down', SCREEN, 'android', named('Target')),
    ).toEqual([list, page])
  })

  it('leaves out one of the other axis, and one with too little on the screen', () => {
    const row = scroller(
      [0, 780, 400, 200],
      'android.widget.HorizontalScrollView',
      [target],
    )
    const low = scroller([0, 780, 400, 200], undefined, [row])
    const page = scroller([0, 0, 400, 800], undefined, [low])

    expect(
      scrollViewsFor([page], 'down', SCREEN, 'android', named('Target')),
    ).toEqual([page])
  })

  it('starts at the innermost one when the tree has no such element', () => {
    const list = scroller([0, 300, 400, 500])
    const page = scroller([0, 0, 400, 800], undefined, [list, target])

    expect(
      scrollViewsFor([page], 'down', SCREEN, 'android', named('Nowhere')),
    ).toEqual([list, page])
    expect(
      scrollViewsFor([target], 'down', SCREEN, 'android', named('Nowhere')),
    ).toEqual([])
  })

  it('gives a web view in a web view of the same frame once', () => {
    const web = (children: UiNode[]) =>
      scroller([0, 0, 400, 800], 'webView', children)

    expect(
      scrollViewsFor(
        [web([web([tall, target])])],
        'down',
        SCREEN,
        'ios',
        named('Target'),
      ),
    ).toHaveLength(1)
  })
})

describe('scrollStroke beside the scroll views inside', () => {
  const frame = { x: 0, y: 100, width: 400, height: 500 }
  const inner = (x: number, width: number, y = 300, height = 300) => ({
    x,
    y,
    width,
    height,
  })
  const startOf = (
    inside: { x: number; y: number; width: number; height: number }[],
    direction: 'down' | 'up' = 'down',
  ) => scrollStroke(frame, direction, 0.6, inside).from.x

  it('starts in the widest strip beside them, and stays in it', () => {
    const { from, to } = scrollStroke(frame, 'down', 0.6, [inner(60, 316)])

    expect(from).toEqual({ x: 30, y: 500 })
    expect(to).toEqual({ x: 30, y: 200 })
    expect(startOf([inner(30, 200), inner(220, 100)])).toBe(360)
  })

  it('keeps the middle when they are not where the drag starts', () => {
    expect(startOf([inner(16, 368)], 'up')).toBe(200)
    expect(startOf([inner(0, 150)])).toBe(200)
  })

  it('keeps the middle when the strips are too narrow', () => {
    expect(startOf([inner(8, 384)])).toBe(200)
    expect(startOf([inner(-50, 500)])).toBe(200)
  })

  it('takes a strip above or below for a drag to the side', () => {
    const { from } = scrollStroke(frame, 'right', 0.6, [
      inner(0, 400, 150, 350),
    ])

    expect(from).toEqual({ x: 320, y: 550 })
  })
})

describe('scrollStroke', () => {
  const frame = { x: 0, y: 100, width: 400, height: 500 }
  const stroke = (...args: Parameters<typeof scrollStroke>) => {
    const { from, to } = scrollStroke(...args)
    const round = ({ x, y }: { x: number; y: number }) => ({
      x: Math.round(x * 1000) / 1000,
      y: Math.round(y * 1000) / 1000,
    })
    return { from: round(from), to: round(to) }
  }

  it('moves the touch against the direction, over 60 % of the view', () => {
    expect(stroke(frame, 'down')).toEqual({
      from: { x: 200, y: 500 },
      to: { x: 200, y: 200 },
    })
    expect(stroke(frame, 'up')).toEqual({
      from: { x: 200, y: 200 },
      to: { x: 200, y: 500 },
    })
    expect(stroke(frame, 'right')).toEqual({
      from: { x: 320, y: 350 },
      to: { x: 80, y: 350 },
    })
    expect(stroke(frame, 'left')).toEqual({
      from: { x: 80, y: 350 },
      to: { x: 320, y: 350 },
    })
  })

  it('takes a shorter share for the last step', () => {
    expect(stroke(frame, 'down', 0.3)).toEqual({
      from: { x: 200, y: 425 },
      to: { x: 200, y: 275 },
    })
  })
})

describe('viewContent', () => {
  const view = { x: 0, y: 100, width: 400, height: 500 }

  it('changes when a node in the view moves, and not for one outside it', () => {
    const before = [
      node([0, 0, 400, 50], { text: 'Header' }),
      node([0, 150, 400, 50], { text: 'First' }),
    ]
    const header = [
      node([0, 0, 400, 60], { text: 'Header' }),
      node([0, 150, 400, 50], { text: 'First' }),
    ]
    const moved = [
      node([0, 0, 400, 50], { text: 'Header' }),
      node([0, 120, 400, 50], { text: 'First' }),
    ]

    expect(viewContent(header, view, 'android')).toBe(
      viewContent(before, view, 'android'),
    )
    expect(viewContent(moved, view, 'android')).not.toBe(
      viewContent(before, view, 'android'),
    )
  })

  it("leaves out Expo Go's overlay in Expo Go, where its label comes and goes", () => {
    const row = node([0, 150, 400, 50], { text: 'Row 1' })
    const overlay = (children: UiNode[]) =>
      node([330, 100, 70, 120], { type: 'c23', children })
    const button = node([340, 110, 50, 50], { label: 'Tools' })
    const label = node([335, 170, 60, 30], { text: 'Tools' })
    const withLabel = [row, overlay([button, label])]
    const without = [row, overlay([button])]

    expect(viewContent(withLabel, view, 'android', 'host.exp.exponent')).toBe(
      viewContent(without, view, 'android', 'host.exp.exponent'),
    )
    expect(viewContent(withLabel, view, 'android', 'com.example.app')).not.toBe(
      viewContent(without, view, 'android', 'com.example.app'),
    )
  })
})

describe('cutAtIncomingEdge', () => {
  const view = { x: 0, y: 100, width: 400, height: 500 }

  it('is true for an element at the edge where content comes in', () => {
    const bottom = { x: 0, y: 560, width: 100, height: 40 }
    const top = { x: 0, y: 100, width: 100, height: 40 }
    const right = { x: 300, y: 300, width: 100, height: 40 }

    expect(cutAtIncomingEdge(bottom, view, 'down', 0.2)).toBe(true)
    expect(cutAtIncomingEdge(bottom, view, 'up', 0.2)).toBe(false)
    expect(cutAtIncomingEdge(top, view, 'up', 0.2)).toBe(true)
    expect(cutAtIncomingEdge(right, view, 'right', 0.2)).toBe(true)
    expect(cutAtIncomingEdge(right, view, 'left', 0.2)).toBe(false)
  })
})
