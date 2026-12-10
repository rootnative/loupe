import { type ProbeLink } from './report'

/** The most links that the report holds, so the label stays small. */
export const MAX_LINKS = 200

/** The elements that a browser gives the link role. */
const LINKS = 'a[href], [role="link"]'

const TEXT_NODE = 3

/** A box this much larger than its text, in CSS px, is larger: less is rounding. */
const TEXT_SLACK = 1

interface Box {
  left: number
  top: number
  right: number
  bottom: number
  width: number
  height: number
}

/** The parts of the DOM that the read uses. */
interface DomNode {
  readonly nodeType: number
  readonly textContent: string | null
  readonly childNodes: ArrayLike<DomNode>
}

interface LinkElement extends DomNode {
  getAttribute(name: string): string | null
  getBoundingClientRect(): Box
}

interface TextRange {
  selectNodeContents(node: DomNode): void
  getBoundingClientRect(): Box
}

interface WebDocument {
  querySelectorAll(selectors: string): ArrayLike<LinkElement>
  createRange(): TextRange
}

export interface LinkReading {
  links: ProbeLink[]
  /** True when the read stopped at `MAX_LINKS` with more links to give. */
  cut: boolean
}

const nameOf = (value: string | null): string | undefined =>
  value?.replace(/\s+/g, ' ').trim() || undefined

const hundredths = (value: number) => Math.round(value * 100) / 100

/**
 * The size of the text inside an element: the box of its text nodes, which
 * Safari gives as a link's frame. Only text nodes count: a range over the
 * whole element also takes the box of each element inside it, such as the
 * state layer of a button.
 */
function textSize(
  document: WebDocument,
  element: LinkElement,
): { width: number; height: number } {
  const range = document.createRange()
  let left = Infinity
  let top = Infinity
  let right = -Infinity
  let bottom = -Infinity
  const stack: DomNode[] = [element]
  for (let node = stack.pop(); node; node = stack.pop()) {
    if (node.nodeType !== TEXT_NODE) {
      stack.push(...Array.from(node.childNodes))
      continue
    }
    if (!node.textContent?.trim()) continue
    range.selectNodeContents(node)
    const box = range.getBoundingClientRect()
    left = Math.min(left, box.left)
    top = Math.min(top, box.top)
    right = Math.max(right, box.right)
    bottom = Math.max(bottom, box.bottom)
  }
  return left === Infinity
    ? { width: 0, height: 0 }
    : { width: right - left, height: bottom - top }
}

/**
 * The box of each link on a web page whose box is larger than its text,
 * with the names that loupe matches to an element of the UI tree: its
 * `aria-label`, or the text inside it. Safari's tree gives a link the frame
 * of its text, so a button that renders as a link looks as small as its
 * text there. A link whose box is its text, such as a link in a sentence,
 * is left out: Safari's frame is right for it, and a page with many links
 * keeps a small label. A link with no box (`display: none`) is left out
 * too. Undefined off the web, and when the read fails: a development helper
 * must never crash the app.
 */
export function readLinks(
  document: WebDocument | undefined = (globalThis as { document?: WebDocument })
    .document,
): LinkReading | undefined {
  try {
    if (typeof document?.querySelectorAll !== 'function') return undefined
    const found = new Map<string, ProbeLink>()
    for (const element of Array.from(document.querySelectorAll(LINKS))) {
      const label = nameOf(element.getAttribute('aria-label'))
      const text = nameOf(element.textContent)
      if (!label && !text) continue
      const box = element.getBoundingClientRect()
      if (!(box.width > 0 && box.height > 0)) continue
      const run = textSize(document, element)
      if (
        box.width <= run.width + TEXT_SLACK &&
        box.height <= run.height + TEXT_SLACK
      ) {
        continue
      }
      const link = {
        label,
        text,
        width: hundredths(box.width),
        height: hundredths(box.height),
      }
      const key = JSON.stringify(link)
      if (!found.has(key) && found.size >= MAX_LINKS) {
        return { links: [...found.values()], cut: true }
      }
      found.set(key, link)
    }
    return { links: [...found.values()], cut: false }
  } catch {
    return undefined
  }
}
