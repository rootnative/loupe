import {
  type CheckOptions,
  IMAGE_RULES,
  RULE_CHECKS,
  type RuleName,
  type RuleResult,
  type ScreenCheck,
  verdictOf,
} from '../../core/check'
import { withoutKeyboard } from '../../core/element'
import { LoupeError } from '../../core/errors'
import { NO_INSETS } from '../../core/insets'
import { type Image } from '../../core/png'
import {
  hitSlopsOnScreen,
  pressablesOnScreen,
  turnedOnScreen,
} from '../../core/probe'
import { decodeCapture, requireSameScreen } from '../../core/screenshot'
import { checkedPageOf, pageLinks, pageZoom } from '../../core/web'
import { type IosTarget } from '../select'
import { insetsOfIosUi, withModalHint } from './insets'
import { type RunnerClient } from './runner-client'
import { captureIos } from './screenshot'
import { requireNoCover } from './system-cover'
import { type IosUi, readIosUi } from './ui'

export interface CheckedIos {
  check: ScreenCheck
  ui: IosUi
  /** The screenshot of the checked screen, when one was taken. */
  png?: Buffer
}

/** The inset rule with no probe: it can't run, so it doesn't pass, and says why. */
function noInsetRule(target: IosTarget, ui: IosUi, why: string): RuleResult {
  return {
    rule: 'inset',
    passed: false,
    ran: false,
    checked: 0,
    findings: [],
    warnings: [
      withModalHint(
        `The inset rule didn't run: ${why}, and on ${target.name} loupe takes the safe area only from the probe. Render <LoupeProbe /> of @rootnative/loupe-probe in the app, or leave inset out of rules.`,
        ui,
      ),
    ],
  }
}

/**
 * Runs the rules on a screen that `readIosUi` gave. The safe area comes
 * from the probe; with none, the inset rule doesn't run (`safeAreaSource:
 * "none"`), and the others take no insets. A screenshot comes when a rule
 * of `IMAGE_RULES` runs or `shot` asks for one; it must have the size of the
 * tree's screen, else `not_idle`. An alert or the passcode sheet of iOS over
 * the app fails the check: it isn't in the tree, so each rule could pass on a
 * screen that a person can't use. loupe looks for it after the screenshot, so
 * it also finds one that came since the tree.
 */
export async function checkIosUi(
  runner: RunnerClient,
  target: IosTarget,
  app: string,
  ui: IosUi,
  names: readonly RuleName[],
  options: CheckOptions = {},
  shot = false,
): Promise<CheckedIos> {
  let safeArea = NO_INSETS
  let source: 'probe' | 'page' = 'probe'
  let warnings: string[] = []
  let noProbe: string | undefined
  try {
    const reading = insetsOfIosUi(target, ui)
    safeArea = reading.safeArea
    source = reading.source === 'page' ? 'page' : 'probe'
    warnings = reading.warnings
  } catch (error) {
    if (!(error instanceof LoupeError && error.code === 'unsupported')) {
      throw error
    }
    noProbe = ui.probe
      ? "the app's probe gives no insets"
      : 'the screen shows no probe'
  }

  let png: Buffer | undefined
  let image: Image | undefined
  if (shot || names.some((name) => IMAGE_RULES.has(name))) {
    png = (await captureIos(runner, target, app)).png
    image = decodeCapture(png)
    requireSameScreen(ui.display.pixels, image)
  }
  await requireNoCover(
    runner,
    target,
    app,
    "the screen of the app can't be checked now",
  )
  // A web page: the rules take the page as the screen, with its own nodes.
  const pageWarnings: string[] = []
  const page = checkedPageOf(ui, pageWarnings)
  const screen = {
    platform: 'ios' as const,
    display: ui.display,
    app: ui.app,
    nodes: page?.nodes ?? withoutKeyboard(ui.nodes, ui.display.size),
    area: page?.page,
    direction: ui.probe?.report?.direction,
    hitSlops: hitSlopsOnScreen(ui.probe, pageZoom(ui)),
    hitSlopsCut: ui.probe?.report?.hitSlopsCut,
    turned: turnedOnScreen(ui.probe, pageZoom(ui)),
    turnedCut: ui.probe?.report?.turnedCut,
    pressables: pressablesOnScreen(ui.probe),
    pressablesCut: ui.probe?.report?.pressablesCut,
    links: pageLinks(ui),
    linksCut: ui.probe?.report?.linksCut,
    insets: { safeArea },
    image,
  }
  const results = names.map((name) =>
    name === 'inset' && noProbe
      ? noInsetRule(target, ui, noProbe)
      : RULE_CHECKS[name](screen, options),
  )
  return {
    check: {
      ...ui.display,
      app: ui.app,
      safeAreaSource: noProbe ? 'none' : source,
      ...verdictOf(screen, results, [
        ...new Set([...warnings, ...pageWarnings]),
      ]),
      results,
    },
    ui,
    png,
  }
}

/** Reads the screen while `app` is in front, and runs the rules on it. */
export async function checkIos(
  runner: RunnerClient,
  target: IosTarget,
  app: string,
  names: readonly RuleName[],
  options: CheckOptions = {},
  shot = false,
): Promise<CheckedIos> {
  const ui = await readIosUi(runner, target, app)
  return checkIosUi(runner, target, app, ui, names, options, shot)
}
