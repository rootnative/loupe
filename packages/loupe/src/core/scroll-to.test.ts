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

describe('scrollTo with bars beside the scroll view', () => {
  const DISPLAY = {
    orientation: 'portrait' as const,
    size: { width: 402, height: 874 },
    pixels: { width: 1206, height: 2622 },
    scale: 3,
  }
  const VIEW = { x: 0, y: 126, width: 402, height: 634 }

  /**
   * A list from 126 to 760 pt between a top bar and a tab bar. `offset` is
   * the scroll at the start; a drag moves it by its length, from 0 to `most`.
   */
  function list(
    item: { y: number; height: number; sticky?: boolean },
    { offset = 0, most = 5000 } = {},
  ) {
    let at = offset
    const driver: ScrollToDriver = {
      platform: 'ios',
      read: async () => ({
        nodes: [
          {
            type: 'scrollView',
            frame: VIEW,
            scrollable: true as const,
            children: [
              {
                type: 'other',
                label: 'Card',
                frame: {
                  x: 0,
                  y: item.sticky ? item.y : item.y - at,
                  width: 402,
                  height: item.height,
                },
              },
              {
                type: 'staticText',
                text: 'Row',
                frame: { x: 0, y: 200 - at, width: 402, height: 20 },
              },
              {
                type: 'other',
                frame: { x: 0, y: 126 - at, width: 402, height: 6000 },
              },
            ],
          },
          {
            type: 'other',
            label: 'Home',
            frame: { x: 0, y: 760, width: 80, height: 80 },
          },
        ],
        display: DISPLAY,
      }),
      drag: async (from, to) => {
        at = Math.min(most, Math.max(0, at + from.y - to.y))
      },
    }
    return driver
  }
  const card = { by: 'label', value: 'Card' } as const
  const whole = ({ y, height }: { y: number; height: number }) =>
    y >= VIEW.y && y + height <= VIEW.y + VIEW.height

  it('drags on while the element is on the screen, but under the tab bar', async () => {
    const result = await scrollTo(list({ y: 780, height: 40 }), card, {
      direction: 'down',
      maxScrolls: 20,
    })

    expect(result.scrolls).toBe(1)
    expect(whole(result.element.frame)).toBe(true)
  })

  it('says where the element is when the scroll view stops first', async () => {
    await expect(
      scrollTo(list({ y: 780, height: 40 }, { most: 0 }), card, {
        direction: 'down',
        maxScrolls: 20,
      }),
    ).rejects.toMatchObject({
      code: 'element_not_found',
      message:
        'The element with the label "Card" is at (0, 780) 402 × 40, outside the part that its scroll view shows: the scroll view stopped moving after 1 drag down. Another view, such as a bar, can be at that place.',
    })
  })

  it.each([
    ['up', 300],
    ['up', 440],
    ['down', 440],
  ] as const)(
    'drags %s until a card of %i pt shows as a whole',
    async (direction, height) => {
      const start =
        direction === 'up'
          ? list({ y: 1000, height }, { offset: 1000 + height - 130 })
          : list({ y: 755, height })
      const result = await scrollTo(start, card, { direction, maxScrolls: 20 })

      expect(whole(result.element.frame)).toBe(true)
    },
  )

  it("doesn't drag the top of an element out that is longer than the view", async () => {
    const result = await scrollTo(list({ y: 740, height: 2000 }), card, {
      direction: 'down',
      maxScrolls: 20,
    })

    expect(result.scrolls).toBe(3)
    expect(result.element.frame.y).toBeGreaterThanOrEqual(VIEW.y)
  })

  it('makes one short drag for a sticky element at the edge', async () => {
    const result = await scrollTo(
      list({ y: 720, height: 40, sticky: true }),
      card,
      { direction: 'down', maxScrolls: 20 },
    )

    expect(result.scrolls).toBe(1)
  })

  it('finds an item of the bar with no drag', async () => {
    const result = await scrollTo(
      list({ y: 780, height: 40 }),
      { by: 'label', value: 'Home' },
      { direction: 'down', maxScrolls: 20 },
    )

    expect(result.scrolls).toBe(0)
  })
})

describe('scrollTo with a scroll view inside the page', () => {
  const DISPLAY = {
    orientation: 'landscape-left' as const,
    size: { width: 874, height: 402 },
    pixels: { width: 2622, height: 1206 },
    scale: 3,
  }
  // The frames of a recorded page on an iPhone 16 Pro: a vertical carousel
  // with one item per screen, higher than the part of the page that shows,
  // and 25 pt free on each side of it.
  const PAGE = { x: 62, y: 64, width: 750, height: 317 }
  const CAROUSEL = { x: 87, y: 1233, width: 700, height: 360 }
  const ITEMS = 5
  const MOST = 1765

  /**
   * The touch goes to the view under its first point. A drag on the carousel
   * goes one item on when it's longer than a quarter of the item, else the
   * carousel snaps back.
   */
  function page({ whole = true, start = 0, carousel = CAROUSEL } = {}) {
    const platform = whole ? ('ios' as const) : ('android' as const)
    const type = (ios: string, android: string) => (whole ? ios : android)
    let at = start
    let item = 0
    const taken = { page: 0, carousel: 0 }
    const read = () => {
      const top = carousel.y - at
      const button = { x: 103, y: 1716 - at, width: 196, height: 205 }
      const inPage = ({ y, height }: { y: number; height: number }) =>
        whole || (y < PAGE.y + PAGE.height && y + height > PAGE.y)
      return [
        {
          type: type('scrollView', 'android.widget.ScrollView'),
          frame: PAGE,
          scrollable: true as const,
          children: [
            {
              type: 'other',
              frame: { x: 62, y: 64 - at, width: 750, height: 2082 },
            },
            {
              type: type('scrollView', 'android.widget.ScrollView'),
              frame: { ...carousel, y: top },
              scrollable: true as const,
              children: Array.from({ length: ITEMS }, (_, index) => ({
                type: 'other',
                label: `Item ${index + 1}`,
                frame: {
                  ...carousel,
                  y: top + (index - item) * carousel.height,
                },
              })).filter(({ frame }) => inPage(frame)),
            },
            { type: 'button', label: 'Below', frame: button },
          ].filter(({ frame }) => inPage(frame)),
        },
      ]
    }
    const driver: ScrollToDriver = {
      platform,
      read: async () => ({ nodes: read(), display: DISPLAY }),
      drag: async (from, to) => {
        const top = carousel.y - at
        const onCarousel =
          from.x >= carousel.x &&
          from.x <= carousel.x + carousel.width &&
          from.y >= top &&
          from.y <= top + carousel.height
        const length = from.y - to.y
        if (onCarousel) {
          taken.carousel += 1
          if (length > carousel.height / 4) item = Math.min(ITEMS - 1, item + 1)
        } else {
          taken.page += 1
          at = Math.min(MOST, Math.max(0, at + length))
        }
      },
    }
    return { driver, taken }
  }
  const below = { by: 'label', value: 'Below' } as const
  const down = { direction: 'down', maxScrolls: 20 } as const
  const inPage = ({ y, height }: { y: number; height: number }) =>
    y >= PAGE.y && y + height <= PAGE.y + PAGE.height

  it.each([
    ['from the top', 0],
    ['from a place where the carousel fills the page', 1200],
    ['from a place where the page cuts the element', 1360],
  ])('drags the page that holds the element, %s', async (_, start) => {
    const { driver, taken } = page({ start })

    const result = await scrollTo(driver, below, down)

    expect(inPage(result.element.frame)).toBe(true)
    expect(taken.carousel).toBe(0)
    expect(result.scrollView?.frame).toEqual(PAGE)
  })

  it('goes on with the page when the scroll view inside it is at its end', async () => {
    const { driver, taken } = page({ whole: false, start: 1200 })

    const result = await scrollTo(driver, below, down)

    expect(inPage(result.element.frame)).toBe(true)
    expect(taken.carousel).toBe(ITEMS)
    expect(taken.page).toBeGreaterThan(0)
  })

  it('drags only the view that `in` names', async () => {
    const { driver, taken } = page({ whole: false, start: 1200 })
    const named: ScrollToDriver = {
      ...driver,
      read: async () => {
        const ui = await driver.read()
        const [first] = ui.nodes
        return {
          ...ui,
          nodes: [
            {
              ...first!,
              children: first!.children?.map((node) =>
                node.scrollable ? { ...node, id: 'carousel' } : node,
              ),
            },
          ],
        }
      },
    }

    await expect(
      scrollTo(named, below, { ...down, in: 'carousel' }),
    ).rejects.toMatchObject({
      code: 'element_not_found',
      message:
        'The element with the label "Below" didn\'t show: the scroll view stopped moving after 5 drags down.',
    })
    expect(taken.page).toBe(0)
  })

  it('stops when each scroll view is at its end', async () => {
    const { driver, taken } = page({ whole: false, start: 1200 })

    await expect(
      scrollTo(driver, { by: 'label', value: 'Nowhere' }, down),
    ).rejects.toMatchObject({
      code: 'element_not_found',
      message: expect.stringMatching(
        /^The element with the label "Nowhere" didn't show: the scroll view stopped moving after \d+ drags down\.$/,
      ),
    })
    expect(taken.page).toBeGreaterThan(1)
    expect(taken.carousel + taken.page).toBeLessThan(20)
  })
})

describe('scrollTo with a sticky header in the scroll view', () => {
  const DISPLAY = {
    orientation: 'landscape-left' as const,
    size: { width: 874, height: 402 },
    pixels: { width: 2622, height: 1206 },
    scale: 3,
  }
  // The frames of a recorded page on an iPhone 16 Pro: a search field and
  // chips, 128 pt high, that stick to the top of the scroll view.
  const VIEW = { x: 62, y: 64, width: 750, height: 317 }
  const HEADER = { y: 422, height: 128 }
  const FREE_TOP = VIEW.y + HEADER.height

  interface Item {
    label: string
    y: number
    height: number
  }

  /**
   * Rows of 40 pt, `items` over them, and the header. A drag moves the
   * content by its length less `slop`: a real touch loses 0 to 20 pt before
   * the content follows. On Android the
   * tree cuts each frame at the edge of the view, and leaves out what is
   * outside it.
   */
  function page({
    items,
    offset = 0,
    most = 4000,
    slop = 20,
    platform = 'ios' as 'ios' | 'android',
    header = HEADER as { y: number; height: number } | null,
  }: {
    items: Item[]
    offset?: number
    most?: number
    slop?: number
    platform?: 'ios' | 'android'
    header?: { y: number; height: number } | null
  }) {
    let at = offset
    const drags: [Point, Point][] = []
    const place = (y: number, height: number) => {
      const frame = { x: VIEW.x, y, width: VIEW.width, height }
      if (platform === 'ios') return frame
      const top = Math.max(y, VIEW.y)
      const bottom = Math.min(y + height, VIEW.y + VIEW.height)
      return bottom > top ? { ...frame, y: top, height: bottom - top } : null
    }
    const node = (label: string, y: number, height: number) => {
      const frame = place(y, height)
      return frame ? [{ type: 'button', label, frame }] : []
    }
    const driver: ScrollToDriver = {
      platform,
      read: async () => {
        const top = header ? Math.max(VIEW.y, header.y - at) : 0
        const bar = header && place(top, header.height)
        return {
          nodes: [
            {
              type:
                platform === 'ios' ? 'scrollView' : 'android.widget.ScrollView',
              frame: VIEW,
              scrollable: true as const,
              children: [
                ...Array.from({ length: 60 }, (_, index) =>
                  node(`Row ${index + 1}`, 64 + index * 80 - at, 40),
                ).flat(),
                ...items.flatMap(({ label, y, height }) =>
                  node(label, y - at, height),
                ),
                ...(bar
                  ? [
                      {
                        type: 'other',
                        frame: bar,
                        children: node('Search', top + 12, 56),
                      },
                    ]
                  : []),
              ],
            },
          ],
          display: DISPLAY,
        }
      },
      drag: async (from, to) => {
        drags.push([from, to])
        const length = from.y - to.y
        const moved = Math.sign(length) * Math.max(0, Math.abs(length) - slop)
        at = Math.min(most, Math.max(0, at + moved))
      },
    }
    return { driver, drags }
  }
  const to = (value: string) => ({ by: 'label', value }) as const
  const platforms = [['ios'], ['android']] as const

  it.each(platforms)(
    'brings an element out from under the header after the first drag, on %s',
    async (platform) => {
      // The first drag moves it from 385 to 215 pt. A header of 200 pt, to
      // 264 pt, covers all of it there.
      const { driver, drags } = page({
        items: [{ label: 'Target', y: 985, height: 24 }],
        header: { y: 422, height: 200 },
        offset: 600,
        platform,
      })

      const { element, scrolls } = await scrollTo(driver, to('Target'), {
        direction: 'down',
        maxScrolls: 10,
      })

      expect(element.frame.y).toBeGreaterThanOrEqual(264)
      expect(element.frame.y + 24).toBeLessThanOrEqual(VIEW.y + VIEW.height)
      expect(scrolls).toBe(drags.length)
      expect(scrolls).toBeGreaterThan(1)
      expect(scrolls).toBeLessThanOrEqual(4)
    },
  )

  it.each(platforms)(
    'drags on, up, while the element is only under the header, on %s',
    async (platform) => {
      const { driver } = page({
        items: [{ label: 'Target', y: 1000, height: 24 }],
        offset: 1400,
        platform,
      })

      const { element } = await scrollTo(driver, to('Target'), {
        direction: 'up',
        maxScrolls: 10,
      })

      expect(element.frame.y).toBeGreaterThanOrEqual(FREE_TOP)
    },
  )

  it.each([
    ['ios', 0],
    ['ios', 20],
    ['android', 0],
    ['android', 20],
  ] as const)(
    "doesn't push the top of a tall card under the header, on %s, with a slop of %i pt",
    async (platform, slop) => {
      // Each start puts the card at another place after the last full drag.
      for (let offset = 400; offset < 580; offset += 10) {
        const { driver } = page({
          items: [{ label: 'Target', y: 1500, height: 237 }],
          offset,
          slop,
          platform,
        })

        const { element } = await scrollTo(driver, to('Target'), {
          direction: 'down',
          maxScrolls: 20,
        })

        expect(element.frame.y, `from ${offset}`).toBeGreaterThanOrEqual(
          FREE_TOP,
        )
      }
    },
  )

  it.each([0, 20])(
    'shows a card as a whole that fits beside the header, with a slop of %i pt',
    async (slop) => {
      for (let offset = 400; offset < 580; offset += 10) {
        const { driver } = page({
          items: [{ label: 'Target', y: 1500, height: 120 }],
          offset,
          slop,
        })

        const { element } = await scrollTo(driver, to('Target'), {
          direction: 'down',
          maxScrolls: 20,
        })

        const { y, height } = element.frame
        expect(y, `from ${offset}`).toBeGreaterThanOrEqual(FREE_TOP)
        expect(y + height, `from ${offset}`).toBeLessThanOrEqual(
          VIEW.y + VIEW.height,
        )
      }
    },
  )

  it.each([
    ['ios', 'down'],
    ['ios', 'up'],
    ['android', 'down'],
    ['android', 'up'],
  ] as const)(
    'brings out an element that the header covers before the first drag, on %s, %s',
    async (platform, direction) => {
      const { driver, drags } = page({
        items: [{ label: 'Target', y: 1000, height: 24 }],
        offset: 896,
        platform,
      })

      const { element, scrolls } = await scrollTo(driver, to('Target'), {
        direction,
        maxScrolls: 10,
      })

      expect(element.frame.y).toBeGreaterThanOrEqual(FREE_TOP)
      expect(element.frame.y + 24).toBeLessThanOrEqual(VIEW.y + VIEW.height)
      expect(scrolls).toBe(drags.length)
      expect(scrolls).toBeGreaterThan(0)
      expect(scrolls).toBeLessThanOrEqual(2)
    },
  )

  it.each(platforms)(
    'leaves enough of a tall card beside the header for a touch, on %s',
    async (platform) => {
      // It starts with 1 to 23 pt beside the header.
      for (let beside = 1; beside < 24; beside += 2) {
        const { driver } = page({
          items: [{ label: 'Target', y: 1000, height: 237 }],
          offset: 1000 + 237 - FREE_TOP - beside,
          platform,
        })

        const { element } = await scrollTo(driver, to('Target'), {
          direction: 'down',
          maxScrolls: 10,
        })

        expect(
          element.frame.y + element.frame.height - FREE_TOP,
          `from ${beside}`,
        ).toBeGreaterThanOrEqual(8)
      }
    },
  )

  it.each(platforms)(
    'makes no drag for the same element on a page with no header, on %s',
    async (platform) => {
      const { driver, drags } = page({
        items: [{ label: 'Target', y: 1000, height: 24 }],
        offset: 896,
        header: null,
        platform,
      })

      await scrollTo(driver, to('Target'), { direction: 'down', maxScrolls: 9 })

      expect(drags).toEqual([])
    },
  )

  it('starts each drag below the header that it knows', async () => {
    const { driver, drags } = page({
      items: [{ label: 'Target', y: 900, height: 24 }],
      offset: 1600,
    })

    await scrollTo(driver, to('Target'), { direction: 'up', maxScrolls: 20 })

    const later = drags.slice(1)
    expect(later.length).toBeGreaterThan(1)
    expect(later.flat().every(({ y }) => y >= FREE_TOP)).toBe(true)
  })

  it('needs few more drags than on a page with no header', async () => {
    const options = { direction: 'up', maxScrolls: 40 } as const
    const items = [{ label: 'Target', y: 900, height: 24 }]
    const plain = page({ items, offset: 3400, header: null })
    const covered = page({ items, offset: 3400 })

    const { scrolls } = await scrollTo(plain.driver, to('Target'), options)
    const result = await scrollTo(covered.driver, to('Target'), options)

    expect(result.scrolls).toBeLessThanOrEqual(scrolls * 1.25)
  })

  it('finds an element of the header where a drag makes it stick', async () => {
    const { driver } = page({ items: [], header: { y: 500, height: 128 } })

    const { element, scrolls } = await scrollTo(driver, to('Search'), {
      direction: 'down',
      maxScrolls: 9,
    })

    expect(element.frame.y).toBeGreaterThanOrEqual(VIEW.y + 12)
    expect(scrolls).toBeLessThanOrEqual(2)
  })

  it('takes the same drags as before on a page with no bar', async () => {
    const { driver } = page({
      items: [{ label: 'Target', y: 985, height: 24 }],
      offset: 600,
      header: null,
      platform: 'android',
    })

    const { element, scrolls } = await scrollTo(driver, to('Target'), {
      direction: 'down',
      maxScrolls: 10,
    })

    expect(scrolls).toBe(1)
    expect(element.frame.y).toBeCloseTo(215, 0)
  })

  it('says that the element stays under the header', async () => {
    // The page is too short to bring it out: at the top, the header is over it.
    const { driver } = page({
      items: [{ label: 'Target', y: 80, height: 24 }],
      header: { y: 64, height: 128 },
      offset: 60,
    })

    await expect(
      scrollTo(
        driver,
        { by: 'label', value: 'Target' },
        { direction: 'up', maxScrolls: 5 },
      ),
    ).rejects.toMatchObject({
      code: 'element_not_found',
      message: expect.stringContaining('stays under a bar'),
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
