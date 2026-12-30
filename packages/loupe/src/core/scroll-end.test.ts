import { describe, expect, it } from 'vitest'
import { type ProbeScroll } from './probe'
import { withScrollEnds } from './scroll-end'
import { type UiNode } from './ui'

const SCREEN = { width: 400, height: 800 }
const PAGE = { x: 0, y: 0, ...SCREEN }

const node = (
  type: string,
  y: number,
  height: number,
  extra: Partial<UiNode> = {},
): UiNode => ({ type, frame: { x: 16, y, width: 368, height }, ...extra })

const page = (children: UiNode[], extra: Partial<UiNode> = {}): UiNode => ({
  type: 'android.widget.ScrollView',
  frame: PAGE,
  scrollable: true,
  children,
  ...extra,
})

const scroll = (
  last: ProbeScroll['last'],
  frame: ProbeScroll['frame'] = PAGE,
): ProbeScroll => ({ frame, last })

const SAVE = { label: 'Save', height: 48, below: 0 }
const save = (y: number, height = 48) =>
  node('android.widget.Button', y, height, { label: 'Save' })

/** `scrolledToEnd` of the one scroll view, with these nodes in it. */
function atEnd(children: UiNode[], ...scrolls: ProbeScroll[]) {
  const [root] = withScrollEnds([page(children)], scrolls, SCREEN)
  return root?.scrolledToEnd === true
}

describe('withScrollEnds', () => {
  it('marks a scroll view whose last view sits where its content ends', () => {
    expect(atEnd([save(752)], scroll([SAVE]))).toBe(true)
    expect(atEnd([save(720)], scroll([{ ...SAVE, below: 32 }]))).toBe(true)
  })

  it('marks none while the content goes on below', () => {
    expect(atEnd([save(752)], scroll([{ ...SAVE, below: 32 }]))).toBe(false)
    expect(atEnd([save(700)], scroll([{ ...SAVE, below: 200 }]))).toBe(false)
  })

  it('knows nothing when no last view shows, or with no probe', () => {
    expect(atEnd([node('Text', 100, 20)], scroll([SAVE]))).toBe(false)
    expect(atEnd([save(752)])).toBe(false)
  })

  it('does not trust a view that the edge cuts, or a name that two views have', () => {
    expect(atEnd([save(780, 20)], scroll([SAVE]))).toBe(false)
    expect(atEnd([save(300), save(752)], scroll([SAVE]))).toBe(false)
  })

  it('needs each last view that shows to say the same', () => {
    const terms = node('android.widget.TextView', 600, 20, {
      text: 'Terms',
      id: 'com.example:id/terms',
    })

    expect(
      atEnd(
        [terms, save(752)],
        scroll([SAVE, { id: 'terms', height: 20, below: 180 }]),
      ),
    ).toBe(true)
    expect(
      atEnd(
        [terms, save(752)],
        scroll([SAVE, { id: 'terms', height: 20, below: 300 }]),
      ),
    ).toBe(false)
  })

  it('takes the end of a view that goes past the screen from its own frame', () => {
    // The tree cuts the frame of the scroll view at the screen: 60 dp of it
    // are below, and the content ends there.
    const tall = scroll([{ ...SAVE, below: 60 }], { ...PAGE, height: 860 })

    expect(atEnd([save(752)], tall)).toBe(true)
    expect(atEnd([save(752)], scroll([SAVE], { ...PAGE, height: 700 }))).toBe(
      false,
    )
  })

  it('looks at no view of a scroll view inside it, and marks that one alone', () => {
    const inner = page([save(552)], {
      frame: { x: 0, y: 400, width: 400, height: 200 },
    })
    const [root] = withScrollEnds(
      [page([inner])],
      [
        scroll([SAVE]),
        scroll([SAVE], { x: 0, y: 400, width: 400, height: 200 }),
      ],
      SCREEN,
    )

    expect(root).not.toHaveProperty('scrolledToEnd')
    expect(root?.children?.[0]?.scrolledToEnd).toBe(true)
  })
})
