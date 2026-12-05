import { type DisplayState } from '../../core/display'
import { type Element, type Selector } from '../../core/element'
import { LoupeError } from '../../core/errors'
import { NO_INSETS } from '../../core/insets'
import {
  type Axis,
  type ElementMeasure,
  type Line,
  measureElement,
  measureLine,
} from '../../core/measure'
import { type Insets } from '../../core/units'
import { type IosTarget } from '../select'
import { insetsOfIosUi, withModalHint } from './insets'
import { type RunnerClient } from './runner-client'
import { captureIos } from './screenshot'
import { readIosUi } from './ui'

/** The colour runs along a row or column of the upright screenshot. */
export async function measureLineIos(
  runner: RunnerClient,
  target: IosTarget,
  app: string,
  line: { axis: Axis; at: number },
  tolerance: number,
  minLength: number,
): Promise<DisplayState & { line: Line; warnings: string[] }> {
  const capture = await captureIos(runner, target, app)
  return {
    ...capture.display,
    line: measureLine(capture, line, tolerance, minLength),
    warnings: [],
  }
}

/**
 * Where an element sits on the screen and in the safe area. The safe area
 * comes from the probe; with none, `safeAreaSource` is `none` and the safe
 * area is the whole screen, with a warning.
 */
export async function measureElementIos(
  runner: RunnerClient,
  target: IosTarget,
  app: string,
  selector: Selector,
): Promise<
  DisplayState & {
    element: Element & ElementMeasure & { safeAreaSource: 'probe' | 'none' }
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
  return {
    ...ui.display,
    element: {
      ...measureElement(ui.nodes, ui.display.size, selector, safeArea),
      safeAreaSource: source,
    },
    warnings,
  }
}
