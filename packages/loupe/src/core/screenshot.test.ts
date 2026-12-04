import { describe, expect, it } from 'vitest'
import { type DisplayState } from './display'
import { decodePng, encodePng } from './png'
import { cropToPage } from './screenshot'
import { type WebScreen } from './web'

// A screen of 100 × 200 px at scale 2: 50 × 100 dp.
const DISPLAY: DisplayState = {
  orientation: 'portrait',
  size: { width: 50, height: 100 },
  pixels: { width: 100, height: 200 },
  scale: 2,
}
const PNG = encodePng({
  width: 100,
  height: 200,
  data: new Uint8Array(100 * 200 * 4).fill(255),
})

/** A page whose probe sits at 0,10 dp, with a window of 50 × 60 dp. */
function screen(app: string): WebScreen {
  return {
    display: DISPLAY,
    app,
    nodes: [],
    probe: {
      report: {
        window: { width: 50, height: 60 },
        scale: 2,
        direction: 'ltr',
      },
      frame: { x: 0, y: 10, width: 0.5, height: 0.5 },
      warnings: [],
    },
  }
}

describe('cropToPage', () => {
  it('cuts the screenshot of a web page to the page', () => {
    const image = decodePng(cropToPage(PNG, screen('com.apple.mobilesafari')))

    expect([image.width, image.height]).toEqual([100, 120])
  })

  it('keeps the screenshot of an app whole', () => {
    expect(cropToPage(PNG, screen('host.exp.exponent'))).toBe(PNG)
  })
})
