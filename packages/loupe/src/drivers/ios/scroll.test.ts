import { describe, expect, it } from 'vitest'
import { type IosTarget } from '../select'
import { type RunnerClient, type RunnerRequest } from './runner-client'
import { scrollToIosWith } from './scroll'

const TARGET: IosTarget = {
  udid: 'AAAAAAAA-0000-4000-8000-000000000001',
  name: 'iPhone 16 Pro',
  os: 'iOS 18.6',
}
const SETTINGS = 'com.apple.Preferences'
const SCREEN = { x: 0, y: 0, width: 402, height: 874 }
const DOWN = { direction: 'down', maxScrolls: 5 } as const

/** A list page: a scroll view over the screen with rows of 80 pt. */
function page(...rows: string[]) {
  return {
    type: 'application',
    frame: SCREEN,
    children: [
      {
        type: 'window',
        frame: SCREEN,
        children: [
          {
            type: 'scrollView',
            frame: SCREEN,
            children: rows.map((label, index) => ({
              type: 'staticText',
              label,
              frame: { x: 16, y: 100 + index * 80, width: 370, height: 40 },
            })),
          },
        ],
      },
    ],
  }
}

/** A runner over list pages: a drag shows the next page, up to the last. */
function listRunner(...pages: unknown[]) {
  const requests: RunnerRequest[] = []
  let shown = 0
  const runner: RunnerClient = {
    request: async (message) => {
      requests.push(message)
      if (message.cmd === 'display') {
        return {
          ok: true,
          orientation: 'portrait',
          state: 'runningForeground',
          frame: SCREEN,
          scale: 3,
        }
      }
      if (message.cmd === 'tree') return { ok: true, tree: pages[shown] }
      if (message.cmd === 'drag') shown = Math.min(shown + 1, pages.length - 1)
      return { ok: true }
    },
    close: () => undefined,
  }
  const drags = () => requests.filter(({ cmd }) => cmd === 'drag')
  return { runner, drags }
}

describe('scrollToIosWith', () => {
  it('gives an element in view with no drag', async () => {
    const { runner, drags } = listRunner(page('General', 'Privacy'))
    const result = await scrollToIosWith(
      runner,
      TARGET,
      SETTINGS,
      { by: 'text', value: 'Privacy' },
      DOWN,
    )

    expect(result).toMatchObject({
      scrolls: 0,
      element: { text: 'Privacy', frame: { y: 180 } },
    })
    expect(drags()).toEqual([])
  })

  it('drags slowly with a hold until the element shows', async () => {
    const { runner, drags } = listRunner(
      page('General', 'Camera'),
      page('Focus', 'Screen Time'),
      page('Apps', 'Developer'),
    )
    const result = await scrollToIosWith(
      runner,
      TARGET,
      SETTINGS,
      { by: 'text', value: 'Developer' },
      DOWN,
    )

    expect(result).toMatchObject({
      scrolls: 2,
      element: { text: 'Developer' },
      scrollView: { type: 'scrollView' },
    })
    expect(drags()[0]).toMatchObject({
      app: SETTINGS,
      x: 201,
      pressMs: 50,
      holdEndMs: 300,
    })
    // 60 % of the view, in 800 ms.
    const { y = 0, toY = 0, velocity } = drags()[0] as Record<string, number>
    expect(y - toY).toBeCloseTo(524.4, 1)
    expect(velocity).toBeCloseTo(655.5, 1)
  })

  it('gives element_not_found when the list stops moving', async () => {
    const { runner, drags } = listRunner(page('General', 'Camera'))

    await expect(
      scrollToIosWith(
        runner,
        TARGET,
        SETTINGS,
        { by: 'text', value: 'Nowhere' },
        DOWN,
      ),
    ).rejects.toMatchObject({
      code: 'element_not_found',
      message:
        'The element with the text "Nowhere" didn\'t show: the scroll view stopped moving after 1 drag down.',
    })
    expect(drags()).toHaveLength(1)
  })
})
