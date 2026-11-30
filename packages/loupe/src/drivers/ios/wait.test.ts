import { describe, expect, it } from 'vitest'
import { encodePng } from '../../core/png'
import { recordedIosText } from '../../testing/fixtures'
import { fakeRunner } from '../../testing/ios-runner'
import { type IosTarget } from '../select'
import { waitForElementIos, waitStillIos } from './wait'

const TARGET: IosTarget = {
  udid: 'AAAAAAAA-0000-4000-8000-000000000001',
  name: 'iPhone 16 Pro',
  os: 'iOS 18.6',
}
const EXPO_GO = 'host.exp.Exponent'
/** For a wait that must end well before its time runs out. */
const AMPLE = { timeout: 5000, interval: 1 }
/** For a wait that must run out. */
const SHORT = { timeout: 50, interval: 1 }

const DISPLAY = {
  orientation: 'portrait',
  state: 'runningForeground',
  frame: { x: 0, y: 0, width: 402, height: 874 },
  scale: 3,
}

/** A 2 × 2 PNG of one grey, as the runner's answer. */
function shot(grey: number) {
  const data = new Uint8Array(16).fill(grey)
  for (let alpha = 3; alpha < 16; alpha += 4) data[alpha] = 255
  return { png: encodePng({ width: 2, height: 2, data }).toString('base64') }
}

const recordedTree = () =>
  (
    JSON.parse(
      recordedIosText('intel/b/screens/centred-defect/portrait.tree.json'),
    ) as { tree: unknown }
  ).tree

const EMPTY_TREE = {
  type: 'application',
  frame: DISPLAY.frame,
  children: [{ type: 'window', frame: DISPLAY.frame }],
}

describe('waitStillIos', () => {
  it('is still after two equal screenshots, each while the app is in front', async () => {
    const { runner, requests } = fakeRunner({
      display: DISPLAY,
      screenshot: shot(200),
    })

    expect(await waitStillIos(runner, TARGET, EXPO_GO, AMPLE)).toMatchObject({
      still: true,
      frames: 2,
    })
    // The first read of the command also asks whether the home screen
    // shows; later reads trust XCUITest's state.
    expect(requests.map(({ cmd }) => cmd)).toEqual([
      'display',
      'display',
      'screenshot',
      'display',
      'display',
      'screenshot',
      'display',
    ])
  })

  it('takes screenshots until two in a row are the same', async () => {
    const { runner } = fakeRunner({
      display: DISPLAY,
      screenshot: [shot(10), shot(20), shot(30), shot(30)],
    })

    expect(await waitStillIos(runner, TARGET, EXPO_GO, AMPLE)).toMatchObject({
      still: true,
      frames: 4,
    })
  })

  it('is not still when each screenshot differs until the time runs out', async () => {
    let grey = 0
    const { runner } = fakeRunner({ display: DISPLAY })
    const request = runner.request.bind(runner)
    runner.request = async (message, options) =>
      message.cmd === 'screenshot'
        ? { ok: true, ...shot((grey += 1)) }
        : request(message, options)

    const result = await waitStillIos(runner, TARGET, EXPO_GO, SHORT)

    expect(result.still).toBe(false)
    expect(result.frames).toBeGreaterThanOrEqual(2)
  })

  it('gives app_not_in_front, and takes no screenshot, while another app is in front', async () => {
    const { runner, requests } = fakeRunner({
      display: { ...DISPLAY, state: 'runningBackground', frame: undefined },
    })

    await expect(
      waitStillIos(runner, TARGET, EXPO_GO, AMPLE),
    ).rejects.toMatchObject({ code: 'app_not_in_front' })
    expect(requests.map(({ cmd }) => cmd)).toEqual(['display'])
  })
})

describe('waitForElementIos', () => {
  it('reads the tree until the element is on the screen', async () => {
    const { runner } = fakeRunner({
      display: DISPLAY,
      tree: [{ tree: EMPTY_TREE }, { tree: recordedTree() }],
    })
    const result = await waitForElementIos(
      runner,
      TARGET,
      EXPO_GO,
      { by: 'text', value: 'Centred title' },
      AMPLE,
    )

    expect(result.reads).toBe(2)
    expect(result.element).toMatchObject({
      text: 'Centred title',
      frame: { x: 48, y: 82, width: 210, height: 24 },
    })
  })

  it('goes on past another app in front, and finds the element by id', async () => {
    const { runner } = fakeRunner({
      display: [
        { ...DISPLAY, state: 'runningBackground', frame: undefined },
        DISPLAY,
      ],
      tree: { tree: recordedTree() },
    })
    const result = await waitForElementIos(
      runner,
      TARGET,
      EXPO_GO,
      { by: 'id', value: 'back' },
      AMPLE,
    )

    expect(result.reads).toBe(2)
    expect(result.element).toMatchObject({ label: 'Back', id: 'back' })
  })

  it('gives no element when none comes in the time, with the last error', async () => {
    const { runner } = fakeRunner({
      display: { ...DISPLAY, state: 'runningBackground', frame: undefined },
    })
    const result = await waitForElementIos(
      runner,
      TARGET,
      EXPO_GO,
      { by: 'label', value: 'Nowhere' },
      SHORT,
    )

    expect(result.element).toBeUndefined()
    expect(result.lastError?.code).toBe('app_not_in_front')
  })
})
