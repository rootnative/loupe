import { describe, expect, it } from 'vitest'
import { LoupeError } from './errors'
import { scrollTo, type ScrollToDriver } from './scroll-to'
import { type Point } from './units'

describe('scrollTo', () => {
  it("gives internal, not the caller's input error, when loupe's own drag is off the screen", async () => {
    const page = {
      type: 'scrollView',
      frame: { x: 0, y: 0, width: 402, height: 874 },
      scrollable: true as const,
      children: [
        {
          type: 'other',
          frame: { x: 0, y: 0, width: 402, height: 2000 },
        },
      ],
    }
    const driver: ScrollToDriver = {
      platform: 'ios',
      read: async () => ({
        nodes: [page],
        display: {
          orientation: 'portrait',
          size: { width: 402, height: 874 },
          pixels: { width: 1206, height: 2622 },
          scale: 3,
        },
      }),
      drag: async () => {
        throw new LoupeError(
          'invalid_input',
          '(201, 949.4) is off the screen, which is 402 × 874 pt in portrait. Points are in pt, not px.',
        )
      },
    }

    await expect(
      scrollTo(
        driver,
        { by: 'label', value: 'Far away' },
        { direction: 'down', maxScrolls: 3 },
      ),
    ).rejects.toMatchObject({
      code: 'internal',
      message: expect.stringMatching(
        /^loupe computed a drag off the screen for the scroll view \(0, 0\) 402 × 874: /,
      ),
    })
  })
})

describe('scrollTo with the keyboard on the screen', () => {
  const SCREEN = { x: 0, y: 0, width: 402, height: 874 }
  const DISPLAY = {
    orientation: 'portrait' as const,
    size: { width: 402, height: 874 },
    pixels: { width: 1206, height: 2622 },
    scale: 3,
  }
  // Round 11's keyboard on an iPhone 16 Pro: the bar of suggestions from
  // 538 pt, the keys from 583 pt.
  const KEYBOARD = {
    type: 'window',
    frame: SCREEN,
    children: [
      {
        type: 'other',
        id: 'SystemInputAssistantView',
        frame: { x: 0, y: 538, width: 402, height: 45 },
      },
      { type: 'keyboard', frame: { x: 0, y: 583, width: 402, height: 233 } },
    ],
  }

  /**
   * A sheet's form whose Save button is under the keyboard, as in the
   * device check of 2026-12-09. A drag moves the content by its length, up
   * to `most` pt.
   */
  function form(most: number) {
    let offset = 0
    const drags: [Point, Point][] = []
    const driver: ScrollToDriver = {
      platform: 'ios',
      read: async () => ({
        nodes: [
          {
            type: 'scrollView',
            frame: SCREEN,
            scrollable: true as const,
            children: [
              {
                type: 'button',
                label: 'Save',
                id: 'form-save',
                frame: { x: 16, y: 620 - offset, width: 96, height: 40 },
              },
            ],
          },
          KEYBOARD,
        ],
        display: DISPLAY,
      }),
      drag: async (from, to) => {
        drags.push([from, to])
        offset = Math.min(most, offset + from.y - to.y)
      },
    }
    return { driver, drags }
  }

  it('drags above the keyboard until the element shows above it', async () => {
    const { driver, drags } = form(400)

    const result = await scrollTo(
      driver,
      { by: 'id', value: 'form-save' },
      { direction: 'down', maxScrolls: 5 },
    )

    expect(result.scrolls).toBeGreaterThan(0)
    const { y, height } = result.element.frame
    expect(y + height).toBeLessThanOrEqual(538)
    expect(drags.flat().every((point) => point.y < 538)).toBe(true)
  })

  it('says that the element stays under the keyboard when the view stops', async () => {
    const { driver } = form(0)

    await expect(
      scrollTo(
        driver,
        { by: 'id', value: 'form-save' },
        { direction: 'down', maxScrolls: 5 },
      ),
    ).rejects.toMatchObject({
      code: 'element_not_found',
      message:
        'The element with the id "form-save" stays under the keyboard: the scroll view stopped moving after 1 drag down. The app doesn\'t move its content above the keyboard.',
    })
  })
})

describe("scrollTo on a web page under Safari's bars", () => {
  const SCREEN = { x: 0, y: 0, width: 402, height: 874 }
  const DISPLAY = {
    orientation: 'portrait' as const,
    size: { width: 402, height: 874 },
    pixels: { width: 1206, height: 2622 },
    scale: 3,
  }
  // Safari's own bars in portrait on an iPhone 16 Pro, with no probe on the
  // page: the address bar from 748 pt, the toolbar from 796 pt.
  const BARS = {
    type: 'other',
    frame: SCREEN,
    children: [
      {
        type: 'button',
        label: 'Page Menu',
        frame: { x: 28, y: 748, width: 50.33, height: 45 },
      },
      {
        type: 'textField',
        label: 'Address',
        frame: { x: 166.67, y: 758.33, width: 69, height: 24.33 },
      },
      {
        type: 'toolbar',
        label: 'Toolbar',
        frame: { x: 0, y: 796, width: 402, height: 44 },
      },
    ],
  }

  /**
   * A page whose "Contact" title starts under Safari's toolbar. A drag
   * moves the page by its length, up to `most` pt.
   */
  function page(most: number, app = 'com.apple.mobilesafari') {
    let offset = 0
    const drags: [Point, Point][] = []
    const driver: ScrollToDriver = {
      platform: 'ios',
      app,
      read: async () => ({
        app,
        nodes: [
          {
            type: 'window',
            frame: SCREEN,
            children: [
              {
                type: 'webView',
                frame: SCREEN,
                scrollable: true as const,
                children: [
                  {
                    type: 'staticText',
                    text: 'Contact',
                    frame: { x: 41, y: 807 - offset, width: 172, height: 34 },
                  },
                ],
              },
              BARS,
            ],
          },
        ],
        display: DISPLAY,
      }),
      drag: async (from, to) => {
        drags.push([from, to])
        offset = Math.min(most, offset + from.y - to.y)
      },
    }
    return { driver, drags }
  }

  it("drags above Safari's bars until the element shows above them", async () => {
    const { driver, drags } = page(600)

    const result = await scrollTo(
      driver,
      { by: 'text', value: 'Contact' },
      { direction: 'down', maxScrolls: 5 },
    )

    expect(result.scrolls).toBeGreaterThan(0)
    const { y, height } = result.element.frame
    expect(y + height).toBeLessThanOrEqual(748)
    expect(drags.flat().every((point) => point.y < 748)).toBe(true)
  })

  it("says that the element stays under Safari's bars when the page stops", async () => {
    const { driver } = page(0)

    await expect(
      scrollTo(
        driver,
        { by: 'text', value: 'Contact' },
        { direction: 'down', maxScrolls: 5 },
      ),
    ).rejects.toMatchObject({
      code: 'element_not_found',
      message:
        'The element with the text "Contact" stays under Safari\'s own bars: the scroll view stopped moving after 1 drag down. The page doesn\'t scroll it out from under them.',
    })
  })

  it('takes the whole screen in an app, where no browser has bars', async () => {
    const { driver, drags } = page(600, 'com.example.app')

    const result = await scrollTo(
      driver,
      { by: 'text', value: 'Contact' },
      { direction: 'down', maxScrolls: 5 },
    )

    expect(result.scrolls).toBe(0)
    expect(drags).toEqual([])
  })
})
