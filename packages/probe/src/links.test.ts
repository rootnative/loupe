import { describe, expect, it } from 'vitest'
import { MAX_LINKS, readLinks } from './links'

interface Size {
  width: number
  height: number
}

const at = (x: number, { width, height }: Size) => ({
  left: x,
  top: 0,
  right: x + width,
  bottom: height,
  width,
  height,
})

interface FakeNode {
  nodeType: number
  textContent: string | null
  childNodes: FakeNode[]
  box?: ReturnType<typeof at>
}

/** A text node, and the box of its text when a range selects it. */
const text = (value: string, x = 0, width = 0, height = 0): FakeNode => ({
  nodeType: 3,
  textContent: value,
  childNodes: [],
  box: at(x, { width, height }),
})

const element = (children: FakeNode[]): FakeNode => ({
  nodeType: 1,
  textContent: children.map((child) => child.textContent).join(''),
  childNodes: children,
})

interface TestLink {
  label?: string
  children: FakeNode[]
  box: Size
}

/** A link whose text "Open in Maps" sits in a button of 224 × 40. */
const button = (
  name = 'Open in Maps',
  box = { width: 224.328125, height: 40 },
) => ({
  children: [text(name, 26, 172.95, 17.14)],
  box,
})

/** A page with these links; it keeps each selector that the read asks. */
function page(links: TestLink[]) {
  const selectors: string[] = []
  return {
    selectors,
    querySelectorAll(selector: string) {
      selectors.push(selector)
      return links.map(({ label, children, box }) => ({
        ...element(children),
        getAttribute: (name: string) =>
          name === 'aria-label' ? (label ?? null) : null,
        getBoundingClientRect: () => at(0, box),
      }))
    },
    createRange() {
      let selected: FakeNode | undefined
      return {
        selectNodeContents(node: FakeNode) {
          selected = node
        },
        getBoundingClientRect: () =>
          selected?.box ?? at(0, { width: 0, height: 0 }),
      }
    },
  }
}

describe('readLinks', () => {
  it('gives each link whose box is larger than its text, with its names and its size', () => {
    const document = page([
      button(),
      {
        label: 'Settings',
        children: [text('\u{F0493}', 12, 24, 24)],
        box: { width: 48, height: 48 },
      },
    ])

    expect(readLinks(document)).toEqual({
      links: [
        { text: 'Open in Maps', width: 224.33, height: 40 },
        { label: 'Settings', text: '\u{F0493}', width: 48, height: 48 },
      ],
      cut: false,
    })
    expect(document.selectors).toEqual(['a[href], [role="link"]'])
  })

  it('leaves out a link whose box is its text, a link with no name, and a link with no box', () => {
    const document = page([
      {
        children: [text('Read more', 0, 70, 20)],
        box: { width: 70.5, height: 20 },
      },
      button('  '),
      button('Hidden', { width: 0, height: 0 }),
      button('Shown'),
    ])

    expect(readLinks(document)?.links).toEqual([
      { text: 'Shown', width: 224.33, height: 40 },
    ])
  })

  it('takes the box of the text nodes inside the link, not of its elements', () => {
    // A state layer over the whole button has no text, and a blank text node
    // between two elements draws nothing.
    const children = [
      element([]),
      element([text('Open', 16, 40, 18)]),
      text(' ', 0, 300, 300),
      element([text('Maps', 60, 40, 18)]),
    ]

    expect(
      readLinks(page([{ children, box: { width: 100, height: 18 } }]))?.links,
    ).toEqual([{ text: 'Open Maps', width: 100, height: 18 }])
    expect(
      readLinks(page([{ children, box: { width: 84, height: 18 } }]))?.links,
    ).toEqual([])
  })

  it('joins the white space of a name', () => {
    const document = page([
      { ...button('Open\n  in   Maps '), label: ' Open \n map ' },
    ])

    expect(readLinks(document)?.links).toEqual([
      { label: 'Open map', text: 'Open in Maps', width: 224.33, height: 40 },
    ])
  })

  it('gives each link once', () => {
    expect(readLinks(page([button(), button()]))?.links).toHaveLength(1)
  })

  it('stops at the limit, and says so', () => {
    const links = Array.from({ length: MAX_LINKS + 1 }, (_, index) =>
      button(`Link ${index}`),
    )

    const reading = readLinks(page(links))

    expect(reading?.links).toHaveLength(MAX_LINKS)
    expect(reading?.cut).toBe(true)
    expect(readLinks(page(links.slice(1)))?.cut).toBe(false)
  })

  it('gives nothing off the web, and when the read fails', () => {
    // Node, as React Native, has no global document.
    expect(readLinks()).toBeUndefined()
    expect(
      readLinks({
        querySelectorAll: () => {
          throw new Error('not a document')
        },
        createRange: () => {
          throw new Error('not a document')
        },
      }),
    ).toBeUndefined()
  })
})
