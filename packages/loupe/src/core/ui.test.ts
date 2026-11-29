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

  it('counts each scroll view of an iOS tree as one along y', () => {
    expect(scrollAxisOf(node('scrollView'), 'ios')).toBe('y')
    expect(
      scrollAxisOf(node('android.widget.HorizontalScrollView'), 'ios'),
    ).toBe('y')
  })
})
