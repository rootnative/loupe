import { z } from 'zod'
import { defineCommand } from '../core/command'
import { deviceField } from '../core/device'
import { ensureRunner, stopRunner } from '../drivers/ios/runner'
import { selectDevice } from '../drivers/select'

const NO_RUNNER =
  'An Android device has no runner: loupe drives it through adb. Nothing to do.'

export const runnerCommand = defineCommand({
  name: 'runner',
  summary:
    "Start or stop loupe's runner on an iOS simulator: start it ahead of a test, and stop it at the end",
  details: [
    'loupe drives an iOS simulator through a runner, a small test app that it starts on the first call. That start can take minutes on a busy computer, and the runner then stays for 10 minutes after its last call.',
    '`runner start` pays the start ahead of a test, for example while Metro builds the app. With a runner that is ready, it returns at once.',
    "`runner stop` ends the runner. Run it at the end of a test, before you shut the simulator down: a runner that still runs can boot the simulator again. It doesn't shut the simulator down.",
    '`devices` shows the state of the runner of each simulator. On an Android device, both actions change nothing.',
  ].join('\n\n'),
  input: z.object({
    action: z
      .enum(['start', 'stop'])
      .describe(
        'start: start the runner and wait until it is ready. stop: end the runner.',
      ),
    timeout: z
      .number()
      .int()
      .positive()
      .optional()
      .describe(
        'With start: the time in ms to wait for a new runner. Default: 600000. A start that runs past it goes on, and the next call waits for it.',
      ),
    device: deviceField,
  }),
  positionals: ['action'],
  output: z.object({
    device: z
      .string()
      .describe('The UDID of the simulator, or the serial of the device.'),
    action: z.enum(['start', 'stop']).describe('What loupe did.'),
    runner: z
      .enum(['ready', 'none'])
      .describe('The state of the runner after the command.'),
    started: z
      .boolean()
      .optional()
      .describe(
        'With start: true when loupe started a new runner, false when one was ready or already starting.',
      ),
    stopped: z
      .boolean()
      .optional()
      .describe(
        'With stop: true when loupe stopped a runner, false when none ran.',
      ),
    ms: z.number().describe('Milliseconds that the command took.'),
    warnings: z
      .array(z.string())
      .describe(
        'What made the command do nothing, for example an Android device.',
      ),
  }),
  run: async ({ action, timeout, device }, context) => {
    const began = Date.now()
    const selected = await selectDevice(context, device)
    if (selected.platform === 'android') {
      return {
        device: selected.target.serial,
        action,
        runner: 'none' as const,
        ...(action === 'start' ? { started: false } : { stopped: false }),
        ms: Date.now() - began,
        warnings: [NO_RUNNER],
      }
    }
    const { target } = selected
    if (action === 'stop') {
      const stopped = await stopRunner(context, target)
      return {
        device: target.udid,
        action,
        runner: 'none' as const,
        stopped,
        ms: Date.now() - began,
        warnings: [],
      }
    }
    let started = false
    const client = await ensureRunner(
      {
        ...context,
        runnerStarted: (ms) => {
          started = true
          context.runnerStarted?.(ms)
        },
      },
      target,
      timeout === undefined ? {} : { startTimeout: timeout },
    )
    client.close()
    return {
      device: target.udid,
      action,
      runner: 'ready' as const,
      started,
      ms: Date.now() - began,
      warnings: [],
    }
  },
  format: ({ action, runner, started, stopped, device, warnings }) => {
    if (warnings.length > 0) return warnings.join('\n')
    if (action === 'start') {
      return started
        ? `Started the runner on ${device}: it's ${runner}`
        : `The runner on ${device} is ${runner} already`
    }
    return stopped
      ? `Stopped the runner on ${device}`
      : `No runner ran on ${device}`
  },
})
