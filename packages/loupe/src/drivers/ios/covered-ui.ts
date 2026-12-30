import { type CommandContext } from '../../core/context'
import { type IosTarget } from '../select'
import { requireIosApp, SPRINGBOARD } from './display'
import { withRunner } from './runner'
import { type RunnerClient } from './runner-client'
import { coverAdvice, describeCover, readSystemCover } from './system-cover'
import { type IosUi, readIosUi } from './ui'

/**
 * The tree of `app`, with a warning while an alert or the passcode sheet of
 * iOS covers it: that isn't in the tree. The home screen has it in its own.
 */
export async function readCoveredUi(
  runner: RunnerClient,
  target: IosTarget,
  app: string,
): Promise<IosUi & { warnings?: string[] }> {
  const ui = await readIosUi(runner, target, app)
  if (app === SPRINGBOARD) return ui
  const cover = await readSystemCover(runner, target)
  if (!cover) return ui
  return {
    ...ui,
    warnings: [
      `${describeCover(cover, app)}, and the nodes are the ones of the app under it. ${coverAdvice(cover)}`,
    ],
  }
}

/** `ui` on a simulator: `app` first, then the runner. */
export function uiWithCoverIos(
  context: CommandContext,
  target: IosTarget,
  app: string | undefined,
): Promise<IosUi & { warnings?: string[] }> {
  const inFront = requireIosApp(target, app)
  return withRunner(context, target, (runner) =>
    readCoveredUi(runner, target, inFront),
  )
}
