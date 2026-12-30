import { type DisplayState } from '../../core/display'
import { type Element, type Selector } from '../../core/element'
import { LoupeError } from '../../core/errors'
import { NO_INSETS } from '../../core/insets'
import {
  type ElementMeasure,
  type Ink,
  type Line,
  measureElement,
  measureElementInk,
  measureShot,
  type ShotTarget,
} from '../../core/measure'
import { type Capture } from '../../core/screenshot'
import { type Insets } from '../../core/units'
import { type IosTarget } from '../select'
import { insetsOfIosUi, withModalHint } from './insets'
import { type RunnerClient } from './runner-client'
import { captureIos } from './screenshot'
import { requireNoCover } from './system-cover'
import { readIosUi } from './ui'

/**
 * The screenshot for the colours of `app`. An alert or the passcode sheet of
 * iOS covers a part of the app and dims the rest, so with one there it fails.
 */
async function captureColours(
  runner: RunnerClient,
  target: IosTarget,
  app: string,
): Promise<Capture> {
  const capture = await captureIos(runner, target, app)
  await requireNoCover(
    runner,
    target,
    app,
    "the screenshot doesn't show the colours of the app",
  )
  return capture
}

/** The colour runs of a line, or the ink in a box, of the upright screenshot. */
export async function measureShotIos(
  runner: RunnerClient,
  target: IosTarget,
  app: string,
  shot: ShotTarget,
  options: { tolerance: number; minLength: number },
): Promise<DisplayState & { line?: Line; ink?: Ink; warnings: string[] }> {
  const capture = await captureColours(runner, target, app)
  return {
    ...capture.display,
    ...measureShot(capture, shot, options),
    warnings: [],
  }
}

/**
 * Where an element sits on the screen and in the safe area. The safe area
 * comes from the probe; with none, `safeAreaSource` is `none` and the safe
 * area is the whole screen, with a warning. With `inkTolerance`, it also
 * takes a screenshot, for the ink in the frame of the element.
 */
export async function measureElementIos(
  runner: RunnerClient,
  target: IosTarget,
  app: string,
  selector: Selector,
  inkTolerance?: number,
): Promise<
  DisplayState & {
    element: Element & ElementMeasure & { safeAreaSource: 'probe' | 'none' }
    ink?: Ink
    warnings: string[]
  }
> {
  const ui = await readIosUi(runner, target, app)
  let safeArea: Insets = NO_INSETS
  let source: 'probe' | 'none' = 'probe'
  let warnings: string[]
  try {
    const reading = insetsOfIosUi(target, ui)
    safeArea = reading.safeArea
    warnings = reading.warnings
  } catch (error) {
    if (!(error instanceof LoupeError && error.code === 'unsupported')) {
      throw error
    }
    source = 'none'
    warnings = [
      withModalHint(
        `The screen shows no probe with insets, so the safe area here is the whole screen: on ${target.name} loupe takes the safe area only from the probe. Render <LoupeProbe /> of @rootnative/loupe-probe in the app.`,
        ui,
      ),
    ]
  }
  const { display } = ui
  const element = measureElement(ui.nodes, display.size, selector, safeArea)
  return {
    ...display,
    element: { ...element, safeAreaSource: source },
    ...(inkTolerance !== undefined && {
      ink: measureElementInk(
        await captureColours(runner, target, app),
        display.pixels,
        element.frame,
        inkTolerance,
      ),
    }),
    warnings,
  }
}
