import { describe, expect, it } from 'vitest'
import { findElement, type Selector } from '../../core/element'
import { type UiNode } from '../../core/ui'
import { type Rect } from '../../core/units'
import { aimAtFileIcon } from './file-grid'

const SAFARI = 'com.apple.mobilesafari'
const SCREEN = { width: 402, height: 874 }

const rect = (x: number, y: number, width: number, height: number): Rect => ({
  x,
  y,
  width,
  height,
})

// The frames of the file picker of iOS 18.6 on an iPhone 16 Pro. `up` is how
// far the files are scrolled under the navigation bar.
function picker(cell: UiNode): UiNode[] {
  return [
    {
      type: 'navigationBar',
      frame: rect(0, 72, 402, 108),
      children: [
        {
          type: 'staticText',
          text: 'On My iPhone',
          frame: rect(146, 86, 110, 26),
        },
      ],
    },
    {
      type: 'collectionView',
      id: 'File View',
      scrollable: true,
      frame: rect(0, 72, 402, 802),
      children: [cell],
    },
  ]
}

const inGrid = (up = 0) =>
  picker({
    type: 'cell',
    id: 'notes, txt',
    clickable: true,
    frame: rect(140, 190 - up, 122, 206),
    children: [
      { type: 'image', frame: rect(170, 194 - up, 63, 84) },
      {
        type: 'button',
        label: 'Download',
        clickable: true,
        frame: rect(240, 262 - up, 20, 20),
      },
      {
        type: 'staticText',
        text: 'notes',
        frame: rect(143, 285 - up, 116, 23),
      },
      {
        type: 'staticText',
        text: '20 bytes',
        frame: rect(143, 332 - up, 116, 17),
      },
    ],
  })

const inList = picker({
  type: 'cell',
  id: 'notes, txt',
  clickable: true,
  frame: rect(0, 244, 402, 64),
  children: [
    { type: 'image', frame: rect(20, 254, 40, 44) },
    { type: 'staticText', text: 'notes', frame: rect(80, 254, 254, 24) },
  ],
})

function aim(nodes: UiNode[], selector: Selector, app = SAFARI) {
  return aimAtFileIcon(nodes, findElement(nodes, selector, SCREEN), app).point
}
const NAME = { by: 'text', value: 'notes' } as const

describe('aimAtFileIcon', () => {
  it.each([
    ['text', 'notes'],
    ['text', '20 bytes'],
    ['id', 'notes, txt'],
  ] as const)('aims at the icon for the %s "%s"', (by, value) => {
    expect(aim(inGrid(), { by, value })).toEqual({ x: 201.5, y: 236 })
  })

  it('aims at the part of the icon under the navigation bar that shows', () => {
    expect(aim(inGrid(40), NAME)).toEqual({ x: 201.5, y: 209 })
  })

  it.each([
    ['the navigation bar covers the icon', inGrid(100), NAME, SAFARI, 196.5],
    ['the files are in a list', inList, NAME, SAFARI, 266],
    [
      'it is a button in the cell',
      inGrid(),
      { by: 'label', value: 'Download' },
      SAFARI,
      272,
    ],
    ['it is the Files app', inGrid(), NAME, 'com.apple.DocumentsApp', 296.5],
    [
      'it is outside the files',
      inGrid(),
      { by: 'text', value: 'On My iPhone' },
      SAFARI,
      99,
    ],
  ] as const)('keeps the aim when %s', (_, nodes, selector, app, y) => {
    expect(aim([...nodes], selector, app).y).toBe(y)
  })
})
