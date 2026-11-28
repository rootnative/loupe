import { describe, expect, it } from 'vitest'
import { decodePng, type Image } from '../../core/png'
import { fakeContext } from '../../testing/fake-exec'
import { recordedIos } from '../../testing/fixtures'
import { pngHeader } from '../../testing/png'
import { type IosTarget } from '../select'
import { SPRINGBOARD } from './display'
import { type RunnerClient, type RunnerRequest } from './runner-client'
import { captureIos, screenshotIos } from './screenshot'

const TARGET: IosTarget = {
  udid: 'AAAAAAAA-0000-4000-8000-000000000001',
  name: 'iPhone 16 Pro',
  os: 'iOS 18.6',
}
const SHOTS = 'intel/b/screens/centred-defect'
const APP = 'host.exp.Exponent'

type Answer = Record<string, unknown>

/**
 * A runner that answers each command from a table, and keeps the requests.
 * A list answers repeated requests in order, and its last answer repeats.
 */
function fakeRunner(answers: Record<string, Answer | Answer[]>) {
  const requests: RunnerRequest[] = []
  const counts: Record<string, number> = {}
  const runner: RunnerClient = {
    request: async (message) => {
      requests.push(message)
      const answer = answers[message.cmd]
      const count = (counts[message.cmd] = (counts[message.cmd] ?? 0) + 1)
      const one = Array.isArray(answer)
        ? answer[Math.min(count, answer.length) - 1]
        : answer
      return { ok: true, ...one }
    },
    close: () => undefined,
  }
  return { runner, requests }
}

/** The answer of `display` for an app in front with this frame. */
const display = (
  orientation: string,
  width: number,
  height: number,
): Answer => ({
  orientation,
  state: 'runningForeground',
  frame: { x: 0, y: 0, width, height },
  scale: 3,
})
const PORTRAIT = display('portrait', 402, 874)

const shot = (png: Buffer) => ({ png: png.toString('base64'), scale: 3 })

function pixel({ width, data }: Image, x: number, y: number): number[] {
  return [...data.subarray((y * width + x) * 4, (y * width + x) * 4 + 3)]
}

describe('captureIos', () => {
  it('gives a portrait screen as the runner gave it, with the display in pt', async () => {
    const png = pngHeader(1206, 2622)
    const { runner, requests } = fakeRunner({
      display: PORTRAIT,
      screenshot: shot(png),
    })

    expect(await captureIos(runner, TARGET, APP)).toEqual({
      png,
      pixels: { width: 1206, height: 2622 },
      display: {
        orientation: 'portrait',
        size: { width: 402, height: 874 },
        pixels: { width: 1206, height: 2622 },
        scale: 3,
      },
    })
    expect(requests).toEqual([
      { cmd: 'display', app: APP },
      { cmd: 'screenshot' },
      { cmd: 'display', app: APP },
    ])
  })

  it.each([
    ['landscapeLeft', 'landscape-left'],
    ['landscapeRight', 'landscape-right'],
  ])(
    'turns the recorded %s screen upright',
    async (name, orientation) => {
      const { runner } = fakeRunner({
        display: display(name, 874, 402),
        screenshot: shot(recordedIos(`${SHOTS}/${name}.png`)),
      })
      const capture = await captureIos(runner, TARGET, APP)

      expect(capture.pixels).toEqual({ width: 2622, height: 1206 })
      expect(capture.display).toEqual({
        orientation,
        size: { width: 874, height: 402 },
        pixels: { width: 2622, height: 1206 },
        scale: 3,
      })
      // The bar of the app is at the top, the page below it, and the black
      // home indicator at the bottom, in the middle.
      const image = decodePng(capture.png)
      const [barRed = 0, , barBlue = 0] = pixel(image, 600, 100)
      const [pageRed = 0, , pageBlue = 0] = pixel(image, 1311, 800)
      expect(barBlue).toBeGreaterThan(barRed)
      expect(pageRed).toBeGreaterThan(pageBlue)
      expect(Math.max(...pixel(image, 1311, 1175))).toBeLessThan(40)
    },
    30_000,
  )

  it('keeps a screen in portrait when the device turns but the app does not', async () => {
    const png = pngHeader(1206, 2622)
    const { runner } = fakeRunner({
      display: { ...display('landscapeLeft', 402, 874), home: true },
      screenshot: shot(png),
    })
    const capture = await captureIos(runner, TARGET, SPRINGBOARD)

    expect(capture.png.equals(png)).toBe(true)
    expect(capture.display.orientation).toBe('portrait')
  })

  it('gives app_not_in_front, and takes no screenshot, when the app is not in front', async () => {
    const { runner, requests } = fakeRunner({
      display: {
        orientation: 'portrait',
        state: 'runningBackground',
        scale: 3,
      },
    })

    await expect(
      captureIos(runner, TARGET, 'com.example.app'),
    ).rejects.toMatchObject({ code: 'app_not_in_front' })
    expect(requests).toHaveLength(1)
  })

  it('takes the screen again when it turned during the screenshot', async () => {
    const png = pngHeader(1206, 2622)
    const { runner, requests } = fakeRunner({
      display: [display('landscapeLeft', 874, 402), PORTRAIT],
      screenshot: shot(png),
    })
    const capture = await captureIos(runner, TARGET, APP)

    expect(capture.display.orientation).toBe('portrait')
    expect(requests.map((request) => request.cmd)).toEqual([
      'display',
      'screenshot',
      'display',
      'display',
      'screenshot',
      'display',
    ])
  })

  it('gives not_idle when the screen turns during each of 3 screenshots', async () => {
    const landscape = display('landscapeLeft', 874, 402)
    const { runner, requests } = fakeRunner({
      display: [PORTRAIT, landscape, PORTRAIT, landscape, PORTRAIT, landscape],
      screenshot: shot(pngHeader(1206, 2622)),
    })

    await expect(captureIos(runner, TARGET, APP)).rejects.toMatchObject({
      code: 'not_idle',
      message:
        'The screen of iPhone 16 Pro turned while loupe took it, 3 times. Wait until it keeps still, then try again.',
    })
    expect(requests.filter(({ cmd }) => cmd === 'screenshot')).toHaveLength(3)
  })

  it('gives tool_failed with no PNG, or with one of another size', async () => {
    const none = fakeRunner({ display: PORTRAIT, screenshot: { png: '' } })
    await expect(captureIos(none.runner, TARGET, APP)).rejects.toMatchObject({
      code: 'tool_failed',
      message: "The iOS runner on iPhone 16 Pro didn't give a PNG.",
    })

    const other = fakeRunner({
      display: PORTRAIT,
      screenshot: shot(pngHeader(1179, 2556)),
    })
    await expect(captureIos(other.runner, TARGET, APP)).rejects.toMatchObject({
      code: 'tool_failed',
      message:
        'The screenshot of iPhone 16 Pro is 1179 × 2556 px, but loupe expected 1206 × 2622 px for the screen.',
    })
  })
})

describe('screenshotIos', () => {
  it('gives invalid_input with no app, and starts no runner', async () => {
    // With no fake to start, a runner start would fail with another error.
    const { context } = fakeContext(
      () => undefined,
      { LOUPE_STATE_DIR: '/nonexistent/loupe-state' },
      'darwin',
    )

    await expect(
      screenshotIos(context, TARGET, undefined),
    ).rejects.toMatchObject({ code: 'invalid_input' })
  })
})
