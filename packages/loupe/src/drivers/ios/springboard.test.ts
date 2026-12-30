import { describe, expect, it } from 'vitest'
import { landscapeAlert, locationAlert } from '../../testing/ios-cover'
import { fakeRunner } from '../../testing/ios-runner'
import { type UiNode } from '../../core/ui'
import { type IosTarget } from '../select'
import { readSpringboard } from './springboard'

const TARGET: IosTarget = {
  udid: 'AAAAAAAA-0000-4000-8000-000000000001',
  name: 'iPhone 16 Pro',
  os: 'iOS 18.6',
}
const SPRINGBOARD = 'com.apple.springboard'

const flat = (nodes: readonly UiNode[]): UiNode[] =>
  nodes.flatMap((node) => [node, ...flat(node.children ?? [])])

const read = async (tree: object, orientation: string) => {
  const { runner, requests } = fakeRunner({
    display: { orientation },
    [`tree ${SPRINGBOARD}`]: { tree },
  })
  const { nodes, size } = await readSpringboard(runner, TARGET)
  const frameOf = (label: string) =>
    flat(nodes).find(
      (node) => node.type !== 'staticText' && node.label === label,
    )?.frame
  return { size, frameOf, requests }
}

describe('readSpringboard', () => {
  it.each([
    ['landscape-left', 'landscapeLeft'],
    ['landscape-right', 'landscapeRight'],
  ] as const)(
    'turns an alert over an app in %s to its place on the screen',
    async (side, device) => {
      const { size, frameOf } = await read(landscapeAlert(side), device)

      expect(size).toEqual({ width: 874, height: 402 })
      expect(frameOf('Allow “Safari” to use your location?')).toEqual({
        x: 302,
        y: expect.closeTo(60.67, 1),
        width: 270,
        height: 260,
      })
      // As in the screenshot: under each other, from the top.
      expect(frameOf('Allow Once')?.y).toBeCloseTo(188, 1)
      expect(frameOf('Allow While Using App')?.y).toBeCloseTo(232.33, 1)
      expect(frameOf('Don’t Allow')?.y).toBeCloseTo(276.67, 1)
    },
  )

  it('leaves an alert in portrait, with no other read', async () => {
    const { size, frameOf, requests } = await read(locationAlert(), 'portrait')

    expect(size).toEqual({ width: 402, height: 874 })
    expect(frameOf('Allow Once')).toEqual({
      x: 66,
      y: 448,
      width: 270,
      height: 44,
    })
    expect(requests).toEqual([{ cmd: 'tree', app: SPRINGBOARD }])
  })

  it("gives unsupported when it can't tell which side is up", async () => {
    await expect(
      read(landscapeAlert('landscape-left'), 'faceUp'),
    ).rejects.toMatchObject({
      code: 'unsupported',
      message: expect.stringContaining('the device orientation is faceUp'),
    })
  })
})
