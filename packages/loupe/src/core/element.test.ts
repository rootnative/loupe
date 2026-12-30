import { describe, expect, it } from 'vitest'
import {
  describeElement,
  elementsOnScreen,
  findAboveKeyboard,
  findElement,
  keyboardFrameOf,
  screenAboveKeyboard,
  targetOf,
  withoutKeyboard,
} from './element'
import { type UiNode } from './ui'

const SCREEN = { width: 400, height: 800 }

function errorOf(run: () => unknown): unknown {
  try {
    run()
  } catch (error) {
    return error
  }
  return undefined
}

function node(fields: Partial<UiNode>, children?: UiNode[]): UiNode {
  return {
    type: 'android.widget.TextView',
    frame: { x: 0, y: 0, width: 100, height: 40 },
    ...fields,
    children,
  }
}

describe('targetOf', () => {
  it('takes a point, or one selector', () => {
    expect(targetOf({ x: 10, y: 20 })).toEqual({ point: { x: 10, y: 20 } })
    expect(targetOf({ text: 'OK' })).toEqual({
      selector: { by: 'text', value: 'OK' },
    })
    expect(targetOf({ id: 'submit' })).toEqual({
      selector: { by: 'id', value: 'submit' },
    })
    expect(targetOf({ hint: 'Field' })).toEqual({
      selector: { by: 'hint', value: 'Field' },
    })
  })

  it.each([
    [{}, 'Name one target'],
    [{ x: 10 }, 'A point needs both x and y.'],
    [{ x: 10, y: 20, text: 'OK' }, 'Name one target'],
    [{ text: 'OK', label: 'OK' }, 'Name one target'],
    [{ text: 'OK', hint: 'OK' }, 'one of text, label, hint and id'],
  ])('refuses %j', (input, message) => {
    expect(() => targetOf(input)).toThrow(message)
  })
})

describe('findElement', () => {
  const tree = [
    node(
      { type: 'android.widget.FrameLayout', frame: { x: 0, y: 0, ...SCREEN } },
      [
        node({
          text: 'Network & internet',
          id: 'android:id/title',
          frame: { x: 20, y: 100, width: 200, height: 40 },
        }),
        node({
          text: 'Connected devices',
          id: 'android:id/title',
          frame: { x: 20, y: 200, width: 200, height: 40 },
        }),
        node({
          label: 'Search settings',
          id: 'submitButton',
          frame: { x: 300, y: 20, width: 80, height: 40 },
        }),
        // A web page's field with only a placeholder (recorder round 13).
        node({
          type: 'android.widget.EditText',
          hint: 'Field',
          frame: { x: 16, y: 300, width: 368, height: 48 },
        }),
        node({
          text: 'Below',
          frame: { x: 20, y: 900, width: 200, height: 40 },
        }),
        node({
          text: 'Half',
          frame: { x: 20, y: 780, width: 200, height: 40 },
        }),
      ],
    ),
  ]

  it('finds the element by its whole text, and aims at its centre', () => {
    expect(
      findElement(tree, { by: 'text', value: 'Network & internet' }, SCREEN),
    ).toEqual({
      element: {
        type: 'android.widget.TextView',
        text: 'Network & internet',
        id: 'android:id/title',
        frame: { x: 20, y: 100, width: 200, height: 40 },
      },
      part: { x: 20, y: 100, width: 200, height: 40 },
      point: { x: 120, y: 120 },
    })
  })

  it('finds by label, and by an id with or without its package', () => {
    expect(
      findElement(tree, { by: 'label', value: 'Search settings' }, SCREEN)
        .point,
    ).toEqual({ x: 340, y: 40 })
    expect(
      findElement(tree, { by: 'id', value: 'submitButton' }, SCREEN).element
        .label,
    ).toBe('Search settings')
  })

  it('finds a field by its hint, which its text and label are not', () => {
    expect(findElement(tree, { by: 'hint', value: 'Field' }, SCREEN)).toEqual({
      element: {
        type: 'android.widget.EditText',
        hint: 'Field',
        frame: { x: 16, y: 300, width: 368, height: 48 },
      },
      part: { x: 16, y: 300, width: 368, height: 48 },
      point: { x: 200, y: 324 },
    })
    expect(
      errorOf(() => findElement(tree, { by: 'text', value: 'Field' }, SCREEN)),
    ).toMatchObject({ code: 'element_not_found' })
  })

  it('aims at the centre of the part on the screen', () => {
    expect(
      findElement(tree, { by: 'text', value: 'Half' }, SCREEN).point,
    ).toEqual({ x: 120, y: 790 })
  })

  it('names close texts when none matches', () => {
    expect(() =>
      findElement(tree, { by: 'text', value: 'network' }, SCREEN),
    ).toThrow(
      'No element on the screen has the text "network". Close ones: text "Network & internet" at (20, 100) 200 × 40.',
    )
  })

  it('names the same name of another kind first', () => {
    const buttons = ['Call', 'Install', 'Small', 'Tall', 'Wall', 'All'].map(
      (label, index) =>
        node({
          label,
          frame: { x: 20, y: index * 50, width: 200, height: 40 },
        }),
    )

    expect(() =>
      findElement(buttons, { by: 'text', value: 'All' }, SCREEN),
    ).toThrow(/ Close ones: label "All" at \(20, 250\) 200 × 40; label "Call"/)
  })

  it('names a text that holds the label of the query, and an id only for an id', () => {
    expect(() =>
      findElement(tree, { by: 'label', value: 'connected' }, SCREEN),
    ).toThrow(
      'No element on the screen has the label "connected". Close ones: text "Connected devices" at (20, 200) 200 × 40.',
    )
    expect(() =>
      findElement(tree, { by: 'id', value: 'Connected' }, SCREEN),
    ).toThrow(/^No element on the screen has the id "Connected"\.$/)
  })

  it('names the names with a word that starts as the first word of the query, when none holds it', () => {
    // A label that the app built from the texts of a card: the guess had
    // other marks between the parts.
    const cards = [
      node({
        label: 'Sin City, ★ 7.5, 2005',
        frame: { x: 16, y: 400, width: 120, height: 180 },
      }),
      node({
        label: 'Using the app',
        frame: { x: 16, y: 600, width: 120, height: 40 },
      }),
      node({
        text: 'Singles',
        frame: { x: 160, y: 400, width: 120, height: 40 },
      }),
    ]

    expect(() =>
      findElement(
        cards,
        { by: 'label', value: 'Sin City. ★ 7.5 · 2005' },
        SCREEN,
      ),
    ).toThrow(
      'No element on the screen has the label "Sin City. ★ 7.5 · 2005". Close ones: label "Sin City, ★ 7.5, 2005" at (16, 400) 120 × 180; text "Singles" at (160, 400) 120 × 40.',
    )
    // No word of two characters: no guess.
    expect(() =>
      findElement(cards, { by: 'label', value: '★ 7 5' }, SCREEN),
    ).toThrow(/^No element on the screen has the label "★ 7 5"\.$/)
  })

  it('says when the element is off the screen', () => {
    expect(() =>
      findElement(tree, { by: 'text', value: 'Below' }, SCREEN),
    ).toThrow(
      'The element with the text "Below" is in the tree, but not on the screen. Scroll it into view first.',
    )
  })

  describe('an element that its scroll view hides', () => {
    // A list between a top bar and a bottom bar, as XCUITest gives it: the
    // rows keep their whole frame under the bars.
    const row = (text: string, y: number, height = 60) =>
      node({ text, frame: { x: 0, y, width: 400, height } })
    const list = (rows: UiNode[]) => [
      node(
        {
          type: 'scrollView',
          scrollable: true,
          frame: { x: 0, y: 100, width: 400, height: 600 },
        },
        rows,
      ),
      node({ text: 'Home', frame: { x: 0, y: 700, width: 100, height: 80 } }),
    ]

    it("isn't found under a bar beside the scroll view, and the error names scroll-to", () => {
      const nodes = list([row('Entries', 710)])

      expect(
        errorOf(() =>
          findElement(nodes, { by: 'text', value: 'Entries' }, SCREEN),
        ),
      ).toMatchObject({
        code: 'element_not_found',
        message:
          'The element with the text "Entries" is in the tree at (0, 710) 400 × 60, but its scroll view doesn\'t show that part: another view, such as a bar, can be there. Scroll it into view with scroll-to first.',
      })
      expect(
        elementsOnScreen(nodes, { by: 'text', value: 'Entries' }, SCREEN),
      ).toEqual([])
    })

    it('is touched in the part that the scroll view shows', () => {
      const { point, element } = findElement(
        list([row('Entries', 660)]),
        { by: 'text', value: 'Entries' },
        SCREEN,
      )

      expect(point).toEqual({ x: 200, y: 680 })
      expect(element.frame).toEqual({ x: 0, y: 660, width: 400, height: 60 })
    })

    it('counts each scroll view around it', () => {
      const carousel = node(
        {
          type: 'scrollView',
          scrollable: true,
          frame: { x: 0, y: 690, width: 400, height: 80 },
        },
        [row('Under the bar', 705), row('Cut by the bar', 690, 80)],
      )
      const nodes = list([carousel])

      expect(
        elementsOnScreen(nodes, { by: 'text', value: 'Under the bar' }, SCREEN),
      ).toEqual([])
      expect(
        findElement(nodes, { by: 'text', value: 'Cut by the bar' }, SCREEN)
          .point,
      ).toEqual({ x: 200, y: 695 })
    })

    it("doesn't change an element outside a scroll view", () => {
      expect(
        findElement(list([]), { by: 'text', value: 'Home' }, SCREEN).point,
      ).toEqual({ x: 50, y: 740 })
    })
  })

  it('lists the elements when more than one matches', () => {
    expect(() =>
      findElement(tree, { by: 'id', value: 'title' }, SCREEN),
    ).toThrow(
      '2 elements on the screen have the id "title": android.widget.TextView at (20, 100) 200 × 40; android.widget.TextView at (20, 200) 200 × 40. Touch one by its point, or by another selector.',
    )
  })

  it("ends the list with the caller's hint", () => {
    expect(() =>
      findElement(
        tree,
        { by: 'id', value: 'title' },
        SCREEN,
        'Measure one by another selector.',
      ),
    ).toThrow(/× 40\. Measure one by another selector\.$/)
  })

  it('lists each match on the screen with elementsOnScreen, with no error', () => {
    const texts = (selector: Parameters<typeof elementsOnScreen>[1]) =>
      elementsOnScreen(tree, selector, SCREEN).map((element) => element.text)

    expect(texts({ by: 'id', value: 'title' })).toEqual([
      'Network & internet',
      'Connected devices',
    ])
    expect(texts({ by: 'text', value: 'Half' })).toEqual(['Half'])
    expect(texts({ by: 'text', value: 'Below' })).toEqual([])
    expect(texts({ by: 'text', value: 'Nothing' })).toEqual([])
  })

  it.each([
    ['Nothing', 'element_not_found'],
    ['Below', 'element_not_found'],
  ])('gives %s the code %s', (value, code) => {
    expect(
      errorOf(() => findElement(tree, { by: 'text', value }, SCREEN)),
    ).toMatchObject({ code })
  })

  it('gives element_ambiguous for more than one match', () => {
    expect(
      errorOf(() => findElement(tree, { by: 'id', value: 'title' }, SCREEN)),
    ).toMatchObject({ code: 'element_ambiguous' })
  })
})

describe('describeElement', () => {
  it('uses the text, then the label, then the hint, then the id, then the type', () => {
    const frame = { x: 0, y: 0, width: 1, height: 1 }
    expect(describeElement({ type: 'a.B', text: 'OK', frame })).toBe('"OK"')
    expect(describeElement({ type: 'a.B', label: 'Close', frame })).toBe(
      'label "Close"',
    )
    expect(
      describeElement({ type: 'a.B', hint: 'Field', id: 'x', frame }),
    ).toBe('hint "Field"')
    expect(describeElement({ type: 'a.B', id: 'x', frame })).toBe('#x')
    expect(describeElement({ type: 'a.B', frame })).toBe('B')
  })
})

describe('screenAboveKeyboard', () => {
  const PHONE = { width: 402, height: 874 }
  const bar = {
    type: 'other',
    id: 'SystemInputAssistantView',
    frame: { x: 0, y: 538, width: 402, height: 45 },
  }
  const keys = (y: number) => ({
    type: 'keyboard',
    frame: { x: 0, y, width: 402, height: 233 },
  })
  const window = (...children: UiNode[]): UiNode => ({
    type: 'window',
    frame: { x: 0, y: 0, ...PHONE },
    children,
  })

  it('gives the frame of the keys and the bar over them as the keyboard', () => {
    expect(keyboardFrameOf([window(bar, keys(583))], PHONE)).toEqual({
      x: 0,
      y: 538,
      width: 402,
      height: 278,
    })
    expect(keyboardFrameOf([window(keys(641))], PHONE)).toEqual({
      x: 0,
      y: 641,
      width: 402,
      height: 233,
    })
  })

  it('gives no keyboard for a tree with none, or with one off the screen', () => {
    expect(keyboardFrameOf([window()], PHONE)).toBeUndefined()
    expect(keyboardFrameOf([window(keys(874))], PHONE)).toBeUndefined()
  })

  describe('withoutKeyboard', () => {
    const at = (y: number, height: number, label: string) =>
      node({ type: 'button', label, frame: { x: 8, y, width: 68, height } })
    const labelsIn = (nodes: readonly UiNode[]): (string | undefined)[] =>
      nodes.flatMap(({ label, children = [] }) => [
        ...(label ? [label] : []),
        ...labelsIn(children),
      ])

    it('leaves out the keys, the bar, and the keys beside them', () => {
      const app = window(at(812, 62, 'Save'))
      const keyboard = window(bar, keys(583), at(806, 68, 'Emoji'))

      const [first, second] = withoutKeyboard([app, keyboard], PHONE)

      // The button of the app under the keyboard is in its own window.
      expect(first).toBe(app)
      expect(second?.children).toEqual([])
    })

    it('keeps a toolbar of the app over the keys, in the same window', () => {
      const keyboard = window(
        node({ frame: { x: 0, y: 494, width: 402, height: 380 } }, [
          at(494, 44, 'Done'),
          bar,
          keys(583),
          at(806, 68, 'Emoji'),
        ]),
      )

      expect(labelsIn(withoutKeyboard([keyboard], PHONE))).toEqual(['Done'])
    })

    it('changes nothing while no keyboard shows', () => {
      const hidden = window(keys(874), at(806, 68, 'Emoji'))

      expect(withoutKeyboard([hidden], PHONE)).toEqual([hidden])
    })
  })

  it('ends the screen at the bar of suggestions over the keys', () => {
    expect(screenAboveKeyboard([window(bar, keys(583))], PHONE)).toEqual({
      width: 402,
      height: 538,
    })
  })

  it('ends it at the keys with no bar', () => {
    expect(screenAboveKeyboard([window(keys(641))], PHONE)).toEqual({
      width: 402,
      height: 641,
    })
  })

  it('gives the whole screen with no keyboard, or one below the screen', () => {
    expect(screenAboveKeyboard([window()], PHONE)).toEqual(PHONE)
    // "Connect Hardware Keyboard" on, iOS 18.6.
    expect(screenAboveKeyboard([window(keys(946))], PHONE)).toEqual(PHONE)
  })
})

describe('findAboveKeyboard', () => {
  const byText = { by: 'text', value: 'Scroll the page' } as const
  const BUTTON = { x: 16, y: 136.76, width: 380.95, height: 48.76 }
  // Chrome can list a button with its text, and on a later read also the
  // text view inside it, with the same text.
  const textInside = node({
    text: 'Scroll the page',
    frame: { x: 16, y: 150.48, width: 380.95, height: 20.19 },
  })
  const button = (fields: Partial<UiNode> = {}, children = [textInside]) =>
    node(
      {
        type: 'android.widget.Button',
        text: 'Scroll the page',
        frame: BUTTON,
        clickable: true,
        ...fields,
      },
      children,
    )

  it('touches the match that takes a touch and holds the other one', () => {
    for (const free of [SCREEN, { width: 400, height: 500 }]) {
      const found = findAboveKeyboard([button()], byText, SCREEN, free)

      expect(found.element.type).toBe('android.widget.Button')
      expect(found.point).toEqual({
        x: BUTTON.x + BUTTON.width / 2,
        y: BUTTON.y + BUTTON.height / 2,
      })
    }
  })

  it('takes a long press as a touch too', () => {
    const tree = [button({ clickable: undefined, longClickable: true })]

    expect(findAboveKeyboard(tree, byText, SCREEN, SCREEN).element.type).toBe(
      'android.widget.Button',
    )
  })

  it('keeps element_ambiguous when the outer match takes no touch', () => {
    const tree = [button({ clickable: undefined })]

    expect(
      errorOf(() => findAboveKeyboard(tree, byText, SCREEN, SCREEN)),
    ).toMatchObject({ code: 'element_ambiguous' })
  })

  it('keeps element_ambiguous for two buttons side by side', () => {
    const tree = [button({}, []), button({ frame: { ...BUTTON, y: 300 } }, [])]

    expect(
      errorOf(() => findAboveKeyboard(tree, byText, SCREEN, SCREEN)),
    ).toMatchObject({ code: 'element_ambiguous' })
  })

  describe('with a bar over the element', () => {
    const bar = node({ frame: { x: 0, y: 100, width: 400, height: 80 } })
    const shown = { x: 0, y: 100, width: 400, height: 600 }
    const free = { x: 0, y: 180, width: 400, height: 520 }
    const underBar = (target: UiNode) =>
      target.frame.y < 180
        ? { view: bar, bars: new Set([bar]), shown, free }
        : undefined
    const at = (y: number, height = 40) =>
      node({
        text: 'Scroll the page',
        frame: { x: 0, y, width: 200, height },
      })
    const touch = (tree: UiNode[], above = SCREEN) =>
      findAboveKeyboard(tree, byText, SCREEN, above, underBar)

    it('aims at the part beside the bar', () => {
      expect(touch([at(120, 100)])).toMatchObject({
        part: { x: 0, y: 180, width: 200, height: 40 },
        point: { x: 100, y: 200 },
      })
    })

    it('takes the one match that no bar covers', () => {
      expect(touch([at(120), at(300)]).point).toEqual({ x: 100, y: 320 })
    })

    it.each([
      ['all of the element is under it', at(120)],
      ['a few dp of the element are beside it', at(145)],
    ])('refuses the touch when %s, and names the bar', (_, target) => {
      for (const above of [SCREEN, { width: 400, height: 500 }]) {
        expect(errorOf(() => touch([target], above))).toMatchObject({
          code: 'element_not_found',
          message:
            'The element with the text "Scroll the page" is on the screen, but a bar at (0, 100) 400 × 80, such as a sticky header, seems to cover it, so a touch there reaches the bar. Scroll it out from under the bar with scroll-to, then try again. When a screenshot shows the element, touch it by its point.',
        })
      }
    })
  })

  it('keeps element_ambiguous for a lookup that is no touch', () => {
    expect(
      errorOf(() => findElement([button()], byText, SCREEN)),
    ).toMatchObject({ code: 'element_ambiguous' })
  })
})
