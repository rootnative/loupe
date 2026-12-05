import { describe, expect, it } from 'vitest'
import { type DisplayState } from '../../core/display'
import { recordedIosText } from '../../testing/fixtures'
import { fakeRunner } from '../../testing/ios-runner'
import { type IosTarget } from '../select'
import { insetsOfIosUi, readIosInsets } from './insets'
import { iosTreeOf } from './ui'

const TARGET: IosTarget = {
  udid: 'AAAAAAAA-0000-4000-8000-000000000001',
  name: 'iPhone 16 Pro',
  os: 'iOS 18.6',
}
const EXPO_GO = 'host.exp.Exponent'
const SHOTS = 'intel/b/screens/centred-defect'

/** The `tree` of a runner answer that round 11 recorded (job `intel`). */
const recordedTree = (file: string): unknown =>
  (JSON.parse(recordedIosText(`${SHOTS}/${file}`)) as { tree: unknown }).tree

/** The answer of `display` for Expo Go in front with this frame. */
const display = (orientation: string, width: number, height: number) => ({
  orientation,
  state: 'runningForeground',
  frame: { x: 0, y: 0, width, height },
  scale: 3,
})

const PORTRAIT: DisplayState = {
  orientation: 'portrait',
  size: { width: 402, height: 874 },
  pixels: { width: 1206, height: 2622 },
  scale: 3,
}

/** A tree with one window, and a probe node with this label. */
function treeWithProbe(label?: string): unknown {
  const frame = { x: 0, y: 0, width: 402, height: 874 }
  return {
    type: 'application',
    frame,
    children: [
      {
        type: 'window',
        frame,
        children: label
          ? [
              {
                type: 'other',
                label,
                frame: { x: 0, y: 0, width: 1, height: 1 },
              },
            ]
          : [],
      },
    ],
  }
}

const uiOf = (tree: unknown) => ({
  display: PORTRAIT,
  app: EXPO_GO,
  ...iosTreeOf(tree, TARGET),
})

describe('readIosInsets', () => {
  it.each([
    [
      'portrait',
      display('portrait', 402, 874),
      { top: 62, right: 0, bottom: 34, left: 0 },
    ],
    [
      'landscapeLeft',
      display('landscapeLeft', 874, 402),
      { top: 0, right: 62, bottom: 21, left: 62 },
    ],
  ] as const)(
    'gives the safe area of the recorded probe in %s',
    async (name, answer, safeArea) => {
      const { runner } = fakeRunner({
        display: answer,
        tree: { tree: recordedTree(`${name}.tree.json`) },
      })
      const reading = await readIosInsets(runner, TARGET, EXPO_GO)

      expect(reading).toMatchObject({ source: 'probe', safeArea, warnings: [] })
      expect(reading.systemBars).toBeUndefined()
      expect(reading.cutout).toBeUndefined()
      expect(reading.cutoutRects).toBeUndefined()
    },
  )

  it('warns when the probe gives another window than the screen', async () => {
    const { runner } = fakeRunner({
      display: display('landscapeLeft', 874, 402),
      tree: { tree: recordedTree('portrait.tree.json') },
    })
    const reading = await readIosInsets(runner, TARGET, EXPO_GO)

    expect(reading.warnings).toEqual([
      "The app's probe gives a window of 402 × 874 pt, but the screen is 874 × 402 pt. The app can be a moment behind a rotate: read again.",
    ])
  })
})

describe('insetsOfIosUi', () => {
  /** Safari with the probe of a page at `frame`, as round 13c recorded it. */
  function safari(
    frame: { x: number; y: number },
    window: { width: number; height: number },
    insets: string,
    display: DisplayState,
  ) {
    const label = `loupe:{"v":1,"insets":${insets},"window":${JSON.stringify(window)},"scale":3,"direction":"ltr","route":"/inset/defect"}`
    const tree = {
      type: 'application',
      frame: { x: 0, y: 0, ...display.size },
      children: [
        { type: 'other', label, frame: { ...frame, width: 1, height: 1 } },
      ],
    }
    return {
      display,
      app: 'com.apple.mobilesafari',
      ...iosTreeOf(tree, TARGET),
    }
  }

  const NONE = '{"top":0,"right":0,"bottom":0,"left":0}'

  it('gives the safe area of a web page from its frame, with no window warning', () => {
    const ui = safari(
      { x: 0, y: 62 },
      { width: 402, height: 678 },
      NONE,
      PORTRAIT,
    )

    expect(insetsOfIosUi(TARGET, ui)).toMatchObject({
      source: 'page',
      safeArea: { top: 62, right: 0, bottom: 134, left: 0 },
      warnings: [],
    })
  })

  // Landscape: the page is at x 62–812, y 83–402. The probe's 62 pt sides
  // don't count, as the page doesn't reach those edges; its bottom does.
  it('counts the probe inset only where the page reaches the edge', () => {
    const landscape: DisplayState = {
      orientation: 'landscape-left',
      size: { width: 874, height: 402 },
      pixels: { width: 2622, height: 1206 },
      scale: 3,
    }
    const ui = safari(
      { x: 62, y: 83 },
      { width: 750, height: 319 },
      '{"top":0,"right":62,"bottom":21,"left":62}',
      landscape,
    )

    expect(insetsOfIosUi(TARGET, ui).safeArea).toEqual({
      top: 83,
      right: 62,
      bottom: 21,
      left: 62,
    })
  })

  it('warns of the window for an app', () => {
    const ui = safari(
      { x: 0, y: 62 },
      { width: 402, height: 678 },
      NONE,
      PORTRAIT,
    )

    expect(insetsOfIosUi(TARGET, { ...ui, app: EXPO_GO }).warnings).toEqual([
      expect.stringContaining('402 × 678 pt'),
    ])
  })

  it('gives unsupported when the screen shows no probe', () => {
    expect(() => insetsOfIosUi(TARGET, uiOf(treeWithProbe()))).toThrow(
      expect.objectContaining({
        code: 'unsupported',
        message:
          "On an iOS simulator, loupe reads the safe area only from the app's probe, and on iPhone 16 Pro host.exp.Exponent shows no probe. Render <LoupeProbe /> of @rootnative/loupe-probe near the root of the app, inside its SafeAreaProvider, then try again. If the app renders one, this screen can be a native modal (modal, transparentModal or formSheet). A native modal hides the views under it from the tree, the probe too: render one more <LoupeProbe /> in the modal's screen.",
      }),
    )
  })

  it('gives unsupported when the probe has no SafeAreaProvider above it', () => {
    const label =
      'loupe:{"v":1,"window":{"width":402,"height":874},"scale":3,"direction":"ltr"}'

    expect(() => insetsOfIosUi(TARGET, uiOf(treeWithProbe(label)))).toThrow(
      expect.objectContaining({
        code: 'unsupported',
        message: expect.stringMatching(
          /the app's probe has no SafeAreaProvider above it, so it gives no insets\. Render <LoupeProbe \/> of @rootnative\/loupe-probe near the root of the app, inside its SafeAreaProvider, then try again\.$/,
        ),
      }),
    )
  })

  it('names no native modal for a web page with no probe', () => {
    const ui = { ...uiOf(treeWithProbe()), app: 'com.apple.mobilesafari' }

    expect(() => insetsOfIosUi(TARGET, ui)).toThrow(
      expect.objectContaining({
        code: 'unsupported',
        message: expect.stringMatching(
          /com\.apple\.mobilesafari shows no probe\. Render <LoupeProbe \/> of @rootnative\/loupe-probe near the root of the app, inside its SafeAreaProvider, then try again\.$/,
        ),
      }),
    )
  })

  it('gives unsupported when loupe cannot read the probe', () => {
    expect(() => insetsOfIosUi(TARGET, uiOf(treeWithProbe('loupe:{')))).toThrow(
      expect.objectContaining({
        code: 'unsupported',
        message: expect.stringContaining("loupe can't read the app's probe."),
      }),
    )
  })
})
