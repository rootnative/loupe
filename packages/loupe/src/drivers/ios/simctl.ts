import { type CommandContext } from '../../core/context'
import { LoupeError } from '../../core/errors'
import { describeToolFailure, type ExecOptions } from '../../core/exec'
import { type IosTarget } from '../select'

export interface Simctl {
  /** Runs `xcrun simctl` and returns its stdout as text. */
  text(args: readonly string[], options?: ExecOptions): Promise<string>
}

/**
 * Runs `simctl` of the Xcode in use, through `xcrun` and the context. A
 * non-zero exit code fails with `tool_failed` and the output of the tool:
 * `xcrun` gives one when the Mac has no Xcode. The message never holds the
 * arguments.
 */
export function createSimctl({ exec }: CommandContext): Simctl {
  return {
    text: async (args, options) => {
      let result
      try {
        result = await exec('xcrun', ['simctl', ...args], options)
      } catch (error) {
        if (error instanceof LoupeError && error.code === 'tool_missing') {
          throw new LoupeError(
            'tool_missing',
            "loupe can't find xcrun. Install Xcode, then try again.",
            { cause: error },
          )
        }
        if (error instanceof LoupeError && error.code === 'timeout') {
          // The subcommand names the step, and is no secret: the arguments
          // after it can be.
          throw new LoupeError(
            'timeout',
            `${error.message.replace(/^xcrun\b/, `xcrun simctl ${args[0] ?? ''}`.trim())} A simulator that just booted, or a busy Mac, can be this slow: a second try often works.`,
            { cause: error, transient: error.transient },
          )
        }
        throw error
      }
      if (result.code !== 0) {
        throw new LoupeError(
          'tool_failed',
          describeToolFailure('simctl', result),
        )
      }
      return result.stdout.toString('utf8')
    },
  }
}

/**
 * How long loupe waits for `simctl get_app_container`, longer than the
 * 30 s of a tool call: right after a cold boot on a busy Mac it went past
 * 30 s two times in a row, then took 23.7 s.
 */
export const APP_CONTAINER_TIMEOUT_MS = 120_000

export interface AppContainerOptions {
  /** The data folder of the app, in place of its app folder. */
  data?: boolean
  /** Milliseconds between two progress notes while simctl runs. Default: 10 000. */
  noteEvery?: number
}

/**
 * The folder of `app` on the simulator. A progress note goes out while
 * simctl runs, so a client with a short limit for one call sees that it
 * runs. Its value stays under 1: a command counts its own steps from 1.
 */
export async function readAppContainer(
  context: CommandContext,
  target: IosTarget,
  app: string,
  { data = false, noteEvery = 10_000 }: AppContainerOptions = {},
): Promise<string> {
  const started = Date.now()
  const timer = setInterval(() => {
    const ms = Date.now() - started
    context.progress?.({
      progress: ms / APP_CONTAINER_TIMEOUT_MS,
      message: `simctl looks for the folder of ${app} on ${target.name}: ${Math.round(ms / 1000)} s so far. Right after a boot, or on a busy Mac, this can take more than 30 s.`,
    })
  }, noteEvery)
  try {
    const folder = await createSimctl(context).text(
      ['get_app_container', target.udid, app, ...(data ? ['data'] : [])],
      { timeout: APP_CONTAINER_TIMEOUT_MS },
    )
    return folder.trim()
  } finally {
    clearInterval(timer)
  }
}
