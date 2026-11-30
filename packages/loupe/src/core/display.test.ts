import { describe, expect, it } from 'vitest'
import { describeDisplay } from './display'
import { describeInsets } from './insets'

const DISPLAY = {
  orientation: 'portrait',
  size: { width: 402, height: 874 },
  pixels: { width: 1206, height: 2622 },
  scale: 3,
} as const

describe('the text of a display and of insets', () => {
  it('gives dp with no unit, as on Android', () => {
    expect(describeDisplay(DISPLAY)).toBe(
      'portrait: 402 × 874 dp (1206 × 2622 px, scale 3)',
    )
    expect(describeInsets({ top: 62, right: 0, bottom: 34, left: 0 })).toBe(
      'top 62, right 0, bottom 34, left 0 dp',
    )
  })

  it('gives pt on an iOS simulator', () => {
    expect(describeDisplay({ ...DISPLAY, unit: 'pt' })).toBe(
      'portrait: 402 × 874 pt (1206 × 2622 px, scale 3)',
    )
    expect(
      describeInsets({ top: 62, right: 0, bottom: 34, left: 0 }, 'pt'),
    ).toBe('top 62, right 0, bottom 34, left 0 pt')
  })
})
