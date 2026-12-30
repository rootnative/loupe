import { keyboardFrameOf } from '../../core/element'
import { type CommandContext } from '../../core/context'
import { LoupeError } from '../../core/errors'
import { type InsetsReading } from '../../core/insets'
import { round2 } from '../../core/units'
import { browserOf, pageSafeArea, webPageOf } from '../../core/web'
import { type IosTarget } from '../select'
import { requireIosApp } from './display'
import { withRunner } from './runner'
import { type RunnerClient } from './runner-client'
import { type IosUi, readIosUi } from './ui'

/** Half a point: closer than that is rounding. */
const TOLERANCE = 0.5

const ADD_PROBE =
  'Render <LoupeProbe /> of @rootnative/loupe-probe near the root of the app, inside its SafeAreaProvider, then try again.'

const MODAL_HIDES_PROBE =
  "If the app renders one, this screen can be a native modal (modal, transparentModal or formSheet). A native modal hides the views under it from the tree, the probe too: render one more <LoupeProbe /> in the modal's screen."

/**
 * `message` with the native modal case, for an app screen that shows no
 * probe: an agent then looks for a modal, not only for a missing probe. A
 * web page and a screen with a probe get `message` as it is.
 */
export function withModalHint(message: string, ui: IosUi): string {
  return ui.probe || browserOf(ui.app) !== undefined
    ? message
    : `${message} ${MODAL_HIDES_PROBE}`
}

/**
 * The safe area of the screen that `ui` read, from the app's probe. iOS
 * gives loupe no system numbers, so with no probe that has insets, it's
 * `unsupported`. A probe window that isn't the screen gives a warning: the
 * app can be a moment behind a rotate. On a web page, the safe area comes
 * from the page's frame (`pageSafeArea`).
 */
function safeAreaOfIosUi(target: IosTarget, ui: IosUi): InsetsReading {
  const warnings = [...(ui.probe?.warnings ?? [])]
  const report = ui.probe?.report

  // On a web page, the probe gives the page's insets, not the screen's.
  if (browserOf(ui.app) !== undefined) {
    const page = webPageOf(ui, warnings)?.page
    if (page) {
      const safeArea = pageSafeArea(
        page,
        ui.display.size,
        report?.insets,
        0.5 / ui.display.scale,
      )
      return { ...ui.display, source: 'page', safeArea, warnings }
    }
  }
  if (!report?.insets) {
    const why = !ui.probe
      ? `${ui.app} shows no probe`
      : report
        ? "the app's probe has no SafeAreaProvider above it, so it gives no insets"
        : "loupe can't read the app's probe"
    throw new LoupeError(
      'unsupported',
      withModalHint(
        `On an iOS simulator, loupe reads the safe area only from the app's probe, and on ${target.name} ${why}. ${ADD_PROBE}`,
        ui,
      ),
    )
  }

  const { size } = ui.display
  const { window } = report
  // On a web page, the probe's window is the page, which the browser's
  // bars make smaller than the screen.
  if (
    browserOf(ui.app) === undefined &&
    (Math.abs(window.width - size.width) > TOLERANCE ||
      Math.abs(window.height - size.height) > TOLERANCE)
  ) {
    warnings.push(
      `The app's probe gives a window of ${round2(window.width)} × ${round2(window.height)} pt, but the screen is ${round2(size.width)} × ${round2(size.height)} pt. The app can be a moment behind a rotate: read again.`,
    )
  }
  return {
    ...ui.display,
    source: 'probe',
    safeArea: report.insets,
    warnings,
  }
}

/**
 * The insets of the screen that `ui` read: its safe area, and the frame of
 * the keyboard when the tree has one.
 */
export function insetsOfIosUi(target: IosTarget, ui: IosUi): InsetsReading {
  const reading = safeAreaOfIosUi(target, ui)
  const keyboard = keyboardFrameOf(ui.nodes, ui.display.size)
  return keyboard ? { ...reading, keyboard } : reading
}

/** Reads the tree of `app`, then its safe area (see `insetsOfIosUi`). */
export async function readIosInsets(
  runner: RunnerClient,
  target: IosTarget,
  app: string,
): Promise<InsetsReading> {
  return insetsOfIosUi(target, await readIosUi(runner, target, app))
}

/** `insets` on a simulator: `app` first, then the runner. */
export async function insetsIos(
  context: CommandContext,
  target: IosTarget,
  app: string | undefined,
): Promise<InsetsReading> {
  const inFront = requireIosApp(target, app)
  return withRunner(context, target, (runner) =>
    readIosInsets(runner, target, inFront),
  )
}
