import { describe, expect, it } from 'vitest'
import {
  isExpoGoOverlay,
  isScrollIndicator,
  scrollAxisOf,
  type UiNode,
} from './ui'

function node(type: string): UiNode {
  return { type, frame: { x: 0, y: 0, width: 100, height: 100 } }
}

const EXPO_GO = 'host.exp.exponent'

describe('isExpoGoOverlay', () => {
  it('is a node of a class that is not android.*, in Expo Go on Android', () => {
    expect(isExpoGoOverlay(node('c23'), EXPO_GO, 'android')).toBe(true)
    expect(
      isExpoGoOverlay(node('android.view.ViewGroup'), EXPO_GO, 'android'),
    ).toBe(false)
  })

  it('is no node of another app, or of a tree with no app', () => {
    expect(isExpoGoOverlay(node('c23'), 'com.example.app', 'android')).toBe(
      false,
    )
    expect(isExpoGoOverlay(node('c23'), undefined, 'android')).toBe(false)
  })

  it("is the gear of Expo Go's Tools button in an iOS tree", () => {
    const gear = { ...node('image'), id: 'gearshape.fill' }
    expect(isExpoGoOverlay(gear, 'host.exp.Exponent', 'ios')).toBe(true)
    expect(isExpoGoOverlay(gear, 'com.example.app', 'ios')).toBe(false)
    expect(isExpoGoOverlay(node('image'), 'host.exp.Exponent', 'ios')).toBe(
      false,
    )
    expect(isExpoGoOverlay(node('other'), EXPO_GO, 'ios')).toBe(false)
  })
})

describe('isScrollIndicator', () => {
  it("is XCUITest's scroll bar node in an iOS tree", () => {
    const bar = (label: string) => ({ ...node('other'), label })
    expect(isScrollIndicator(bar('Vertical scroll bar, 1 page'), 'ios')).toBe(
      true,
    )
    expect(
      isScrollIndicator(bar('Horizontal scroll bar, 2 pages'), 'ios'),
    ).toBe(true)
    expect(
      isScrollIndicator(bar('Vertical scroll bar, 1 page'), 'android'),
    ).toBe(false)
    expect(isScrollIndicator(bar('Back'), 'ios')).toBe(false)
  })

  describe('in another language, by its shape and place', () => {
    // A scroll view, and bars with the shape of the recorded ones: 30 pt
    // across, 3 pt from the edge.
    const view = {
      type: 'scrollView',
      frame: { x: 0, y: 100, width: 402, height: 600 },
    }
    const at = (label: string, x: number, y: number, w: number, h: number) => ({
      type: 'other',
      label,
      frame: { x, y, width: w, height: h },
    })
    const vertical = at(
      'Barre de défilement verticale, 1 page',
      369,
      100,
      30,
      600,
    )
    const horizontal = at('شريط التمرير الأفقي، صفحتان', 0, 667, 270, 30)

    it('is a bar at the right, the left or the bottom edge of its scroll view', () => {
      expect(isScrollIndicator(vertical, 'ios', view)).toBe(true)
      expect(
        isScrollIndicator(
          { ...vertical, frame: { ...vertical.frame, x: 3 } },
          'ios',
          view,
        ),
      ).toBe(true)
      expect(isScrollIndicator(horizontal, 'ios', view)).toBe(true)
    })

    it('is no bar outside a scroll view, away from its edge, or with no label', () => {
      expect(isScrollIndicator(vertical, 'ios')).toBe(false)
      expect(
        isScrollIndicator(
          { ...vertical, frame: { ...vertical.frame, x: 186 } },
          'ios',
          view,
        ),
      ).toBe(false)
      expect(
        isScrollIndicator({ ...vertical, label: undefined }, 'ios', view),
      ).toBe(false)
      expect(isScrollIndicator(vertical, 'android', view)).toBe(false)
    })
  })
})

describe('scrollAxisOf', () => {
  it('reads the axis from the class on Android', () => {
    expect(
      scrollAxisOf(node('android.widget.HorizontalScrollView'), 'android'),
    ).toBe('x')
    expect(
      scrollAxisOf(node('androidx.viewpager.widget.ViewPager'), 'android'),
    ).toBe('x')
    expect(scrollAxisOf(node('android.widget.ScrollView'), 'android')).toBe('y')
  })

  // Chrome gives a scroll view of a web page as android.view.View, along
  // either axis (round 14: the carousel of the probe app's overflow page).
  it('reads the axis of a web scroll view from its row of content', () => {
    const item = (x: number, y: number, width = 140): UiNode => ({
      type: 'android.widget.TextView',
      text: 'Card',
      frame: { x, y, width, height: 80 },
    })
    const view = (children: UiNode[]): UiNode => ({
      type: 'android.view.View',
      scrollable: true,
      frame: { x: 0, y: 232, width: 411, height: 80 },
      children: [
        {
          type: 'android.view.View',
          frame: { x: 0, y: 232, width: 411, height: 80 },
          children,
        },
      ],
    })
    const row = view([
      item(0, 232),
      item(152, 232),
      item(304, 232, 107),
      item(0, 0, 0),
    ])
    const column = view([item(0, 232), item(0, 320), item(0, 408)])

    expect(scrollAxisOf(row, 'android')).toBe('x')
    expect(scrollAxisOf(column, 'android')).toBe('y')
    expect(scrollAxisOf(view([item(0, 232)]), 'android')).toBe('y')
  })

  describe('in an iOS tree, from the frames of the content', () => {
    const at = (
      x: number,
      y: number,
      width: number,
      height: number,
      extra: Partial<UiNode> = {},
    ): UiNode => ({ type: 'other', frame: { x, y, width, height }, ...extra })
    // The probe app's carousel in portrait (CI run 46291294494): cards of
    // 140 pt, the third one cut at 402 pt, the next ones past the screen.
    const cards = [16, 172, 328, 484, 640].map((x, index) =>
      at(x, 300, 140, 80, { label: `Card ${index + 1}` }),
    )
    const carousel = at(0, 300, 402, 80, {
      type: 'scrollView',
      scrollable: true,
      children: [at(0, 300, 796, 80, { children: cards })],
    })
    const rows = [0, 60, 120, 900].map((y) => at(0, y, 402, 60))
    const list = (...children: UiNode[]) =>
      at(0, 0, 402, 874, { type: 'scrollView', scrollable: true, children })

    it('takes x when the content goes further past a side than past the bottom', () => {
      expect(scrollAxisOf(carousel, 'ios')).toBe('x')
    })

    it('takes y when the content goes only past the top or the bottom', () => {
      expect(scrollAxisOf(list(...rows), 'ios')).toBe('y')
      expect(scrollAxisOf(node('scrollView'), 'ios')).toBe('y')
    })

    it('takes y for a long list with one text past a side', () => {
      // An iPhone demo screen: a text frame 7 pt past the right side, and
      // rows far past the bottom.
      const wide = at(89, 845, 320, 32, { type: 'staticText' })
      expect(scrollAxisOf(list(...rows, wide), 'ios')).toBe('y')
    })

    it('leaves out the content of a scroll view inside it', () => {
      expect(scrollAxisOf(list(...rows, carousel), 'ios')).toBe('y')
    })

    it("doesn't read the class, as on Android", () => {
      expect(
        scrollAxisOf(node('android.widget.HorizontalScrollView'), 'ios'),
      ).toBe('y')
    })
  })
})
