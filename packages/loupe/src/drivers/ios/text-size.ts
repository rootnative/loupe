import { type CommandContext } from '../../core/context'
import { LoupeError } from '../../core/errors'
import {
  nearestIosTextSize,
  scaleOfIosTextSize,
  type TextSize,
} from '../../core/text-size'
import { type IosTarget } from '../select'
import { createSimctl } from './simctl'

/** The text size of the simulator, from `simctl ui … content_size`. */
export async function readTextSizeIos(
  context: CommandContext,
  target: IosTarget,
): Promise<TextSize> {
  const now = (
    await createSimctl(context).text(['ui', target.udid, 'content_size'])
  ).trim()
  const scale = scaleOfIosTextSize(now)
  if (scale === undefined) {
    throw new LoupeError(
      'tool_failed',
      `loupe can't read the text size of ${target.name}: simctl gave "${now.slice(0, 80)}".`,
    )
  }
  return { scale, setting: now }
}

/**
 * Sets the text size of the simulator to the size of iOS whose scale is the
 * nearest to `scale`, and reads it back. The setting stays after loupe
 * exits.
 */
export async function setTextSizeIos(
  context: CommandContext,
  target: IosTarget,
  scale: number,
): Promise<TextSize> {
  const wanted = nearestIosTextSize(scale)
  await createSimctl(context).text(['ui', target.udid, 'content_size', wanted])
  const now = await readTextSizeIos(context, target)
  if (now.setting !== wanted) {
    throw new LoupeError(
      'tool_failed',
      `iOS kept the text size ${now.setting} on ${target.name}, not ${wanted}.`,
    )
  }
  return now
}
