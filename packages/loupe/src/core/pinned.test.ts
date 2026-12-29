import { describe, expect, it } from 'vitest'
import { coverOf, likelyCover, likelyCovers, stayingBars } from './pinned'
import { type UiNode } from './ui'

const VIEW = { x: 0, y: 100, width: 400, height: 600 }

const box = (
  label: string | undefined,
  y: number,
  height: number,
  { width = 400, children }: { width?: number; children?: UiNode[] } = {},
): UiNode => ({
  type: 'other',
  ...(label ? { label } : {}),
  frame: { x: 0, y, width, height },
  ...(children ? { children } : {}),
})

const view = (children: UiNode[]): UiNode => ({
  type: 'scrollView',
  frame: VIEW,
  scrollable: true,
  children,
})

const barsOf = (before: UiNode[], after: UiNode[]) =>
  stayingBars(view(before), view(after), VIEW, 'down')

describe('stayingBars', () => {
  it('finds a header that stays while the content moves', () => {
    const header = box(undefined, 100, 80, {
      children: [box('Search', 110, 40)],
    })

    expect(
      barsOf([header, box('Row', 600, 50)], [header, box('Row', 300, 50)]),
    ).toHaveLength(1)
  })

  it('finds a header that the content took to the edge in this drag', () => {
    expect(
      barsOf(
        [box('Header', 250, 80), box('Row', 600, 50)],
        [box('Header', 100, 80), box('Row', 300, 50)],
      ),
    ).toHaveLength(1)
  })

  it.each([
    [
      'a row that a drag took to the edge',
      [box('First', 400, 50), box('Row', 600, 50)],
      [box('First', 100, 50), box('Row', 300, 50)],
    ],
    [
      'a card that the edge cuts now, as uiautomator gives it',
      [box('Card', 250, 200), box('Row', 600, 50)],
      [box('Card', 100, 50), box('Row', 300, 50)],
    ],
    [
      'a list that covers the view',
      [box('List', 100, 600), box('Row', 600, 50)],
      [box('List', 100, 600), box('Row', 300, 50)],
    ],
    [
      'a small badge in the corner',
      [box('Badge', 100, 40, { width: 40 }), box('Row', 600, 50)],
      [box('Badge', 100, 40, { width: 40 }), box('Row', 300, 50)],
    ],
    [
      'a page of a pager, in the place of the page before it',
      [box('Page 1', 100, 300), box('Page 2', 400, 300)],
      [box('Page 2', 100, 300), box('Page 3', 400, 300)],
    ],
    [
      'one of two rows with the same names',
      [box('Ad', 100, 50), box('Ad', 400, 50), box('Row', 600, 50)],
      [box('Ad', 100, 50), box('Row', 300, 50)],
    ],
    [
      'a header with no name in it',
      [box(undefined, 100, 80), box('Row', 600, 50)],
      [box(undefined, 100, 80), box('Row', 300, 50)],
    ],
    [
      "the top of a page that didn't move",
      [box('Hero', 100, 200), box('Row', 600, 50)],
      [box('Hero', 100, 200), box('Row', 600, 50)],
    ],
  ])("doesn't take %s", (_, before, after) => {
    expect(barsOf(before, after)).toEqual([])
  })

  it("doesn't take the top of a page when one view in it moved alone", () => {
    const rest = [
      box('Hero', 100, 200),
      box('Row', 400, 50),
      box('End', 500, 50),
    ]

    expect(
      barsOf(
        [...rest, box('Moves', 650, 40)],
        [...rest, box('Moves', 560, 40)],
      ),
    ).toEqual([])
  })

  it('finds a header and a footer that stay, each with many names', () => {
    const names = (y: number) =>
      ['A', 'B', 'C'].map((name) => box(`${name}${y}`, y + 10, 20))
    const bars = [
      box(undefined, 100, 60, { children: names(100) }),
      box(undefined, 640, 60, { children: names(640) }),
    ]

    expect(
      barsOf([...bars, box('Row', 600, 40)], [...bars, box('Row', 300, 40)]),
    ).toHaveLength(2)
  })

  it("doesn't take the top of a page when a scroll view in it moved alone", () => {
    const carousel = (y: number): UiNode => ({
      type: 'scrollView',
      frame: { x: 0, y: 300, width: 400, height: 300 },
      scrollable: true,
      children: [box('Item', y, 300)],
    })

    expect(
      barsOf(
        [box('Hero', 100, 200), carousel(300)],
        [box('Hero', 100, 200), carousel(0)],
      ),
    ).toEqual([])
  })
})

describe('coverOf', () => {
  const header = box('Header', 100, 80)
  const shapes = new Set(
    barsOf([header, box('Row', 600, 50)], [header, box('Row', 300, 50)]),
  )

  it('gives the part of the view beside the bar', () => {
    const cover = coverOf(view([header]), shapes, VIEW, 'y')

    expect(cover?.free).toEqual({ ...VIEW, y: 180, height: 520 })
    expect(cover?.bars.size).toBe(1)
  })

  it('gives none when the bar left the edge', () => {
    expect(
      coverOf(view([box('Header', 250, 80)]), shapes, VIEW, 'y'),
    ).toBeUndefined()
  })

  it('gives none when the bar leaves no room for a drag', () => {
    const tall = box('Tall', 100, 580)
    const found = new Set(
      barsOf([tall, box('Row', 600, 50)], [tall, box('Row', 300, 50)]),
    )

    expect(found.size).toBe(1)
    expect(coverOf(view([tall]), found, VIEW, 'y')).toBeUndefined()
  })
})

describe('likelyCover', () => {
  const SCREEN = { x: 0, y: 0, width: 400, height: 800 }
  const search = box('Search', 110, 40)
  const header = box(undefined, 100, 80, { children: [search] })
  const above = box('Above', -200, 50)
  const row = box('Row', 120, 40)
  const coverOn = (
    platform: 'ios' | 'android',
    children: UiNode[],
    target = row,
  ) => {
    const list = view(children)
    return likelyCover(list, target, target.frame, SCREEN, platform)
  }

  it.each(['ios', 'android'] as const)(
    'finds a header over the element, on %s',
    (platform) => {
      const cover = coverOn(platform, [above, header, row])

      expect(cover?.bars).toEqual(new Set([header]))
      expect(cover?.free).toEqual({ x: 0, y: 180, width: 400, height: 520 })
    },
  )

  it('finds a footer over the element', () => {
    const footer = box(undefined, 620, 80, {
      children: [box('Total', 630, 40)],
    })
    const under = box('Row', 640, 40)

    expect(
      coverOn('ios', [footer, under, box('Below', 900, 50)], under)?.free,
    ).toEqual({ x: 0, y: 100, width: 400, height: 520 })
  })

  const card = box('Card', 100, 80)
  const tall = box(undefined, 100, 320, { children: [search] })
  const half = box(undefined, 100, 80, { width: 190, children: [search] })
  const low = box('Low', 150, 100)
  const holder = box('Section', 100, 300, { children: [header] })
  it.each([
    [
      'a card, with its own text beside it in the tree',
      [above, card, row],
      row,
    ],
    ['a view of more than half of the scroll view', [above, tall, row], row],
    ['a view that is narrow across the scroll view', [above, half, row], row],
    ['a bar that leaves the middle free', [above, header, low], low],
    ['the bar that holds the element', [above, header], search],
    ['a bar in the element', [above, holder], holder],
  ])('leaves out %s', (_, children, target) => {
    expect(coverOn('ios', children, target)).toBeUndefined()
    expect(coverOn('android', children, target)).toBeUndefined()
  })

  it("leaves out the first view of an iOS page that didn't scroll", () => {
    expect(coverOn('ios', [header, row, box('Below', 900, 50)])).toBeUndefined()
  })

  it('looks in each scroll view around the element of a touch', () => {
    const inner: UiNode = {
      type: 'scrollView',
      frame: { x: 0, y: 115, width: 400, height: 50 },
      scrollable: true,
      children: [row, box('Far', 120, 40, { width: 900 })],
    }
    const nodes = [view([above, header, inner])]

    expect(likelyCovers(nodes, SCREEN, 'ios')(row, row.frame)?.bars).toEqual(
      new Set([header]),
    )
    expect(
      likelyCovers([header, row], SCREEN, 'ios')(row, row.frame),
    ).toBeUndefined()
  })
})
