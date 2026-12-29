import { elementsOnScreen, type Selector } from '../../core/element'
import { type Image, type PixelRect } from '../../core/png'
import { decodeCapture } from '../../core/screenshot'
import { type UiNode } from '../../core/ui'
import {
  type ElementResult,
  type ScreenBefore,
  screenBeforeAction,
  type StillResult,
  type StillSource,
  waitAfter,
  type WaitInput,
  type Waited,
  waitForElement,
  waitForStill,
  type WaitOptions,
} from '../../core/wait'
import { type Browser, selectorNodes, withBrowserWarning } from '../../core/web'
import { type AndroidTarget } from './devices'
import { readSystemInsets, type SystemInsets } from './insets'
import { captureAndroid } from './screenshot'
import { readAndroidUi } from './ui'

/** The image with no system bars, in px: the clock ticks in the status bar. */
function withoutBars(
  image: Image,
  { systemBars, scale }: SystemInsets,
): PixelRect {
  const px = (dp: number) => Math.round(dp * scale)
  const x = px(systemBars.left)
  const y = px(systemBars.top)
  return {
    x,
    y,
    width: Math.max(0, image.width - x - px(systemBars.right)),
    height: Math.max(0, image.height - y - px(systemBars.bottom)),
  }
}

/**
 * The screenshots to compare, with the system bars left out, only while
 * `app` is in front. The bars come from `dumpsys`, read again when the
 * screen turns.
 */
export function stillSourceAndroid(
  target: AndroidTarget,
  app: string | undefined,
): StillSource {
  let insets: SystemInsets | undefined
  return {
    take: async () => (await captureAndroid(target, app)).png,
    decode: decodeCapture,
    regionOf: async (image) => {
      if (
        insets?.pixels.width !== image.width ||
        insets.pixels.height !== image.height
      ) {
        insets = await readSystemInsets(target)
      }
      return withoutBars(image, insets)
    },
  }
}

/**
 * Takes screenshots until two in a row are the same (see
 * `stillSourceAndroid`).
 */
export function waitStillAndroid(
  target: AndroidTarget,
  app: string | undefined,
  options: WaitOptions,
): Promise<StillResult> {
  return waitForStill(stillSourceAndroid(target, app), {
    ...options,
    signal: target.signal,
  })
}

/** Reads the tree until an element that `selector` names is on the screen. */
export async function waitForElementAndroid(
  target: AndroidTarget,
  app: string | undefined,
  selector: Selector,
  options: WaitOptions,
): Promise<ElementResult> {
  let browser: Browser | undefined
  let tree: readonly UiNode[] | undefined
  const result = await waitForElement(
    async () => {
      const ui = await readAndroidUi(target, app)
      tree = ui.nodes
      const found = selectorNodes(ui, selector)
      browser = found.browser
      return elementsOnScreen(found.nodes, selector, ui.display.size)[0]
    },
    { ...options, signal: target.signal },
  )
  return withBrowserWarning({ ...result, tree }, browser)
}

/** The wait after an action on Android (see `waitAfter`). */
export function waitAfterAction(
  target: AndroidTarget,
  app: string | undefined,
  input: WaitInput,
  action: string,
  before?: ScreenBefore,
  treeBefore?: readonly UiNode[],
): Promise<Waited | undefined> {
  return waitAfter(
    {
      element: (selector, options) =>
        waitForElementAndroid(target, app, selector, options),
      still: (options) => waitStillAndroid(target, app, options),
      before,
      treeBefore,
    },
    input,
    action,
  )
}

/** The screen before an action on Android (see `screenBeforeAction`). */
export function screenBeforeActionAndroid(
  target: AndroidTarget,
  app: string | undefined,
  input: WaitInput,
): Promise<ScreenBefore | undefined> {
  return screenBeforeAction(
    stillSourceAndroid(target, app),
    input,
    target.signal,
  )
}
