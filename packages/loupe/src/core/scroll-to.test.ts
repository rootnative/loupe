import { describe, expect, it } from 'vitest'
import { LoupeError } from './errors'
import { scrollTo, type ScrollToDriver } from './scroll-to'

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
