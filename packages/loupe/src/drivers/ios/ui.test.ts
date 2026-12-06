import { describe, expect, it } from 'vitest'
import { type UiNode } from '../../core/ui'
import { type Rect } from '../../core/units'
import { recordedIosText } from '../../testing/fixtures'
import { fakeRunner } from '../../testing/ios-runner'
import { type IosTarget } from '../select'
import { iosTreeOf, readIosUi } from './ui'

const TARGET: IosTarget = {
  udid: 'AAAAAAAA-0000-4000-8000-000000000001',
  name: 'iPhone 16 Pro',
  os: 'iOS 18.6',
}
const EXPO_GO = 'host.exp.Exponent'

/** The `tree` of a runner answer that round 11 recorded (job `intel`). */
const recordedTree = (file: string): unknown =>
  (JSON.parse(recordedIosText(`intel/b/${file}`)) as { tree: unknown }).tree

function flat(nodes: readonly UiNode[]): UiNode[] {
  return nodes.flatMap((node) => [node, ...flat(node.children ?? [])])
}

const find = (nodes: readonly UiNode[], test: (node: UiNode) => boolean) =>
  flat(nodes).find(test)

describe('iosTreeOf', () => {
  it('gives the windows of the app, with the probe out of the tree', () => {
    const { nodes, probe } = iosTreeOf(
      recordedTree('screens/centred-defect/portrait.tree.json'),
      TARGET,
    )

    expect(nodes.map(({ type, frame }) => [type, frame])).toEqual([
      ['window', { x: 0, y: 0, width: 402, height: 874 }],
      ['window', { x: 0, y: 0, width: 402, height: 874 }],
      ['window', { x: 0, y: 0, width: 402, height: 874 }],
    ])
    expect(probe?.report).toMatchObject({
      insets: { top: 62, right: 0, bottom: 34, left: 0 },
      window: { width: 402, height: 874 },
      route: '/centred/defect',
    })
    expect(
      find(nodes, (node) => node.label?.startsWith('loupe:') ?? false),
    ).toBeUndefined()
  })

  it('gives the words of a static text as text, and a testID as id', () => {
    const { nodes } = iosTreeOf(
      recordedTree('screens/centred-defect/portrait.tree.json'),
      TARGET,
    )

    expect(find(nodes, (node) => node.id === 'bar-title')).toMatchObject({
      type: 'staticText',
      text: 'Centred title',
      frame: { x: 48, y: 82, width: 210, height: 24 },
    })
    // A Pressable with no role is an "other" with its label: the tree
    // doesn't tell that a person can touch it.
    expect(find(nodes, (node) => node.id === 'back')).toEqual({
      type: 'other',
      label: 'Back',
      id: 'back',
      frame: { x: 0, y: 70, width: 48, height: 48 },
    })
  })

  it('leaves out the echo of a static text, so a text names one element', () => {
    const { nodes } = iosTreeOf(
      recordedTree('screens/centred-defect/portrait.tree.json'),
      TARGET,
    )

    expect(
      flat(nodes).filter((node) => node.text === 'Centred title'),
    ).toHaveLength(1)
    expect(find(nodes, (node) => node.id === 'bar-title')?.children).toBe(
      undefined,
    )
  })

  it('gives the frames of a screen in landscape', () => {
    const { nodes } = iosTreeOf(
      recordedTree('screens/centred-defect/landscapeLeft.tree.json'),
      TARGET,
    )

    expect(nodes[0]?.frame).toEqual({ x: 0, y: 0, width: 874, height: 402 })
  })

  it("turns the keyboard's nodes, which XCUITest gives in portrait, on a screen in landscape", () => {
    // Safari in landscape-left on iOS 18.5 (CI run 47558397195): the window
    // of the keyboard has the frame of the screen, but its nodes are in
    // portrait.
    const safari = (keyboard: Rect) => ({
      type: 'application',
      children: [
        {
          type: 'window',
          frame: { x: 0, y: 0, width: 874, height: 402 },
          children: [
            {
              type: 'textField',
              label: 'Address',
              frame: { x: 217, y: 7, width: 439, height: 36 },
            },
          ],
        },
        {
          type: 'window',
          frame: { x: 0, y: 0, width: 874, height: 402 },
          children: [
            {
              type: 'other',
              frame: { x: 0, y: 0, width: 402, height: 874 },
              children: [
                {
                  type: 'button',
                  label: 'Emoji',
                  frame: { x: -4, y: 8, width: 68, height: 68 },
                },
                { type: 'keyboard', frame: keyboard },
              ],
            },
          ],
        },
      ],
    })
    const landscape = { width: 874, height: 402 }
    const frames = (nodes: readonly UiNode[]) =>
      flat(nodes).map(({ type, frame }) => [type, frame])

    expect(
      frames(
        iosTreeOf(safari({ x: 2, y: 75, width: 179, height: 724 }), TARGET, {
          orientation: 'landscape-left',
          size: landscape,
        }).nodes,
      ),
    ).toEqual([
      ['window', { x: 0, y: 0, width: 874, height: 402 }],
      ['textField', { x: 217, y: 7, width: 439, height: 36 }],
      ['window', { x: 0, y: 0, width: 874, height: 402 }],
      ['other', { x: 0, y: 0, width: 874, height: 402 }],
      // The bottom left corner, as an iPhone shows it in landscape.
      ['button', { x: 8, y: 338, width: 68, height: 68 }],
      ['keyboard', { x: 75, y: 221, width: 724, height: 179 }],
    ])

    // In landscape-right, the keyboard is along the right edge of the
    // device, which comes to the bottom.
    const right = iosTreeOf(
      safari({ x: 221, y: 75, width: 179, height: 724 }),
      TARGET,
      { orientation: 'landscape-right', size: landscape },
    )
    expect(
      find(right.nodes, (node) => node.type === 'keyboard')?.frame,
    ).toEqual({ x: 75, y: 221, width: 724, height: 179 })

    // With no screen, the frames are as the runner gave them.
    const raw = iosTreeOf(
      safari({ x: 2, y: 75, width: 179, height: 724 }),
      TARGET,
    )
    expect(find(raw.nodes, (node) => node.type === 'keyboard')?.frame).toEqual({
      x: 2,
      y: 75,
      width: 179,
      height: 724,
    })
  })

  it.each([
    ['portrait', 'portrait.tree.json', { width: 402, height: 874 }],
    ['landscape-left', 'landscapeLeft.tree.json', { width: 874, height: 402 }],
  ] as const)(
    'leaves a recorded app screen in %s as the runner gave it',
    (orientation, file, size) => {
      const tree = recordedTree(`screens/centred-defect/${file}`)

      expect(iosTreeOf(tree, TARGET, { orientation, size }).nodes).toEqual(
        iosTreeOf(tree, TARGET).nodes,
      )
    },
  )

  it('gives an alert in a window of its own, with its buttons', () => {
    const { nodes } = iosTreeOf(recordedTree('touch/alert.tree.json'), TARGET)
    const alert = nodes.at(-1)

    expect(nodes).toHaveLength(4)
    expect(find([alert!], (node) => node.type === 'alert')).toMatchObject({
      label: 'Probe alert',
    })
    expect(
      flat([alert!])
        .filter((node) => node.clickable)
        .map(({ type, label }) => [type, label]),
    ).toEqual([
      ['button', 'Cancel'],
      ['button', 'OK'],
    ])
    expect(
      find(nodes, (node) => node.text === 'Close this alert.'),
    ).toMatchObject({ type: 'staticText' })
  })

  it('gives a text field with its placeholder as hint', () => {
    const { nodes } = iosTreeOf(recordedTree('touch/alert.tree.json'), TARGET)

    expect(find(nodes, (node) => node.id === 'field')).toEqual({
      type: 'textField',
      id: 'field',
      hint: 'Field',
      frame: { x: 17, y: 661, width: 368, height: 46 },
      clickable: true,
    })
  })

  // The recorder named the file for the close it tried, but the share
  // sheet has no "Close" that it found by label then, so it's still open.
  it('gives the share sheet in the tree of the app', () => {
    const { nodes } = iosTreeOf(
      recordedTree('screens/sheets/share-closed.tree.json'),
      TARGET,
    )

    expect(
      find(nodes, (node) => node.id === 'header.closeButton'),
    ).toMatchObject({ type: 'button', label: 'Close', clickable: true })
    expect(
      find(nodes, (node) => node.id === 'activityCollectionView'),
    ).toMatchObject({ type: 'collectionView', scrollable: true })
    expect(
      flat(nodes)
        .filter((node) => node.type === 'cell')
        .map(({ label, clickable }) => [label, clickable]),
    ).toEqual([
      ['Reminders', true],
      ['More', true],
      ['Copy', true],
      ['Save to Files', true],
    ])
  })

  it('gives a switch with its state', () => {
    const { nodes } = iosTreeOf(
      {
        type: 'application',
        children: [
          {
            type: 'switch',
            label: 'Wi-Fi',
            value: '1',
            frame: { x: 0, y: 0, width: 51, height: 31 },
          },
          {
            type: 'switch',
            label: 'Bluetooth',
            value: '0',
            disabled: true,
            frame: { x: 0, y: 40, width: 51, height: 31 },
          },
        ],
      },
      TARGET,
    )

    expect(nodes).toEqual([
      {
        type: 'switch',
        label: 'Wi-Fi',
        frame: { x: 0, y: 0, width: 51, height: 31 },
        clickable: true,
        checkable: true,
        checked: true,
      },
      {
        type: 'switch',
        label: 'Bluetooth',
        frame: { x: 0, y: 40, width: 51, height: 31 },
        clickable: true,
        checkable: true,
        disabled: true,
      },
    ])
  })

  it('marks a scroll view whose vertical bar is at 100 % as at its end', () => {
    // The probe app's /scroll/defect on the iPhone 16 Pro simulator (iOS
    // 18.6): the bar gave "0%" at the top, "33%" part way, "100%" at the end.
    const page = (vertical: string, horizontal = '0%') =>
      iosTreeOf(
        {
          type: 'application',
          children: [
            {
              type: 'scrollView',
              frame: { x: 0, y: 62, width: 402, height: 778 },
              children: [
                {
                  type: 'other',
                  label: 'Vertical scroll bar, 2 pages',
                  value: vertical,
                  frame: { x: 369, y: 62, width: 30, height: 778 },
                },
                {
                  type: 'other',
                  label: 'Horizontal scroll bar, 1 page',
                  value: horizontal,
                  frame: { x: 0, y: 807, width: 402, height: 30 },
                },
              ],
            },
          ],
        },
        TARGET,
      ).nodes[0]

    expect(page('100%')).toMatchObject({ scrolledToEnd: true })
    // French writes a space before the percent sign.
    expect(page('100\u202f%')).toMatchObject({ scrolledToEnd: true })
    for (const value of ['0%', '33%']) {
      expect(page(value)).not.toHaveProperty('scrolledToEnd')
    }
    expect(page('0%', '100%')).not.toHaveProperty('scrolledToEnd')
  })

  it('gives tool_failed with no tree, or a node with no frame', () => {
    expect(() => iosTreeOf(undefined, TARGET)).toThrow(
      expect.objectContaining({ code: 'tool_failed' }),
    )
    expect(() =>
      iosTreeOf(
        { type: 'application', children: [{ type: 'window' }] },
        TARGET,
      ),
    ).toThrow(
      expect.objectContaining({
        code: 'tool_failed',
        message: 'The iOS runner on iPhone 16 Pro gave a node with no frame.',
      }),
    )
  })
})

describe('readIosUi', () => {
  it('reads the tree between two display reads of the app in front', async () => {
    const display = {
      orientation: 'portrait',
      state: 'runningForeground',
      frame: { x: 0, y: 0, width: 402, height: 874 },
      scale: 3,
    }
    const { runner, requests } = fakeRunner({
      display,
      tree: {
        tree: recordedTree('screens/centred-defect/portrait.tree.json'),
      },
    })
    const ui = await readIosUi(runner, TARGET, EXPO_GO)

    expect(ui.display).toEqual({
      orientation: 'portrait',
      size: { width: 402, height: 874 },
      pixels: { width: 1206, height: 2622 },
      scale: 3,
      unit: 'pt',
    })
    expect(ui.app).toBe(EXPO_GO)
    expect(ui.nodes).toHaveLength(3)
    expect(ui.probe?.report?.route).toBe('/centred/defect')
    expect(requests).toEqual([
      { cmd: 'display', app: EXPO_GO },
      { cmd: 'display', app: 'com.apple.springboard' },
      { cmd: 'tree', app: EXPO_GO },
      { cmd: 'display', app: EXPO_GO },
    ])
  })
})
