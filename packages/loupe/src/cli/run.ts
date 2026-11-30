import { registry as defaultRegistry } from '../commands'
import { type Registry } from '../core/command'
import {
  type CommandContext,
  createContext,
  type ProgressUpdate,
} from '../core/context'
import { LoupeError } from '../core/errors'
import { type CommandResult, runCommand } from '../core/run-command'
import { version } from '../version'
import { parseCommandArgs } from './flags'
import { commandHelp, globalHelp, mcpHelp } from './help'

export interface CliIO {
  out: (text: string) => void
  err: (text: string) => void
  /** True when a person reads the output in a terminal. */
  isTTY: boolean
  /**
   * Calls `listener` on the first Ctrl-C while a command runs. Gives the
   * function that stops the listening.
   */
  onInterrupt?: (listener: () => void) => () => void
}

const defaultIO: CliIO = {
  out: (text) => process.stdout.write(`${text}\n`),
  err: (text) => process.stderr.write(`${text}\n`),
  isTTY: process.stdout.isTTY === true,
  // `once`: a second Ctrl-C finds no listener, and Node quits at once.
  onInterrupt: (listener) => {
    process.once('SIGINT', listener)
    return () => process.off('SIGINT', listener)
  },
}

export const EXIT_OK = 0
export const EXIT_FAILED = 1
export const EXIT_USAGE = 2
/** 128 + SIGINT, as a shell gives for Ctrl-C. */
export const EXIT_CANCELLED = 130

const JSON_FLAGS = new Set(['--json', '--no-json'])
const PROGRESS_FLAG = '--progress'

/**
 * One line for each progress update: `loupe sweep: 3/45 portrait-light, …`.
 * A note with a message and no total gives the message alone: its value
 * (the start of the iOS runner) means nothing to a person.
 */
function progressLine(
  command: string,
  { progress, total, message }: ProgressUpdate,
): string {
  if (total === undefined && message) return `loupe ${command}: ${message}`
  const count = total === undefined ? `${progress}` : `${progress}/${total}`
  return `loupe ${command}: ${count}${message ? ` ${message}` : ''}`
}

async function mcp(
  args: readonly string[],
  io: CliIO,
  registry: Registry,
  context: CommandContext,
): Promise<number> {
  if (args.some((arg) => arg === '--help' || arg === '-h')) {
    io.out(mcpHelp())
    return EXIT_OK
  }
  if (args.length > 0) {
    io.err(`loupe mcp: "${args[0]}" is not an option of mcp.`)
    io.err('Run "loupe mcp --help" for its use.')
    return EXIT_USAGE
  }

  // The MCP SDK loads only for the server, so each other command starts fast.
  const { serveMcp } = await import('../mcp/server')
  await serveMcp({
    registry,
    context,
    onerror: (error) => io.err(`loupe mcp: ${error.message}`),
  })
  return EXIT_OK
}

function runnerStartOf(data: unknown): number | undefined {
  const ms =
    typeof data === 'object' && data !== null
      ? (data as { runnerStartMs?: unknown }).runnerStartMs
      : undefined
  return typeof ms === 'number' ? ms : undefined
}

function exitCodeOf(result: CommandResult): number {
  if (result.ok) return EXIT_OK
  const { code } = result.error
  if (code === 'cancelled') return EXIT_CANCELLED
  return code === 'unknown_command' || code === 'invalid_input'
    ? EXIT_USAGE
    : EXIT_FAILED
}

export async function run(
  argv: readonly string[],
  io: CliIO = defaultIO,
  registry: Registry = defaultRegistry,
  context: CommandContext = createContext(),
): Promise<number> {
  // The last of `--json` and `--no-json` wins. With neither, a terminal gets
  // text and a pipe gets JSON, so an agent never needs the flag.
  const jsonFlag = argv.findLast((arg) => JSON_FLAGS.has(arg))
  const json = jsonFlag ? jsonFlag === '--json' : !io.isTTY
  // Progress goes to stderr: with JSON only on request, so a script that
  // captures stderr with stdout still gets JSON alone.
  const showProgress = !json || argv.includes(PROGRESS_FLAG)
  const [first, ...rest] = argv.filter(
    (arg) => !JSON_FLAGS.has(arg) && arg !== PROGRESS_FLAG,
  )

  if (first === undefined || first === '--help' || first === '-h') {
    io.out(globalHelp(registry))
    return EXIT_OK
  }
  if (first === '--version' || first === '-v') {
    io.out(version)
    return EXIT_OK
  }
  if (first === 'mcp') return mcp(rest, io, registry, context)

  const report = (result: CommandResult): number => {
    const definition = registry.get(result.command)
    if (json) {
      io.out(JSON.stringify(result))
    } else if (result.ok) {
      const format = definition?.format
      io.out(format?.(result.data) ?? JSON.stringify(result.data, null, 2))
      const started = runnerStartOf(result.data)
      if (started !== undefined) {
        io.out(
          `The iOS runner started first, in ${Math.round(started / 1000)} s. The times above leave that out.`,
        )
      }
    } else {
      io.err(`loupe ${result.command}: ${result.error.message}`)
      if (exitCodeOf(result) === EXIT_USAGE) {
        io.err('Run "loupe --help" for the commands and their options.')
      }
    }
    // A check that ran but failed: the data is all there, and the exit
    // code says it failed.
    if (result.ok && definition?.passed?.(result.data) === false) {
      return EXIT_FAILED
    }
    return exitCodeOf(result)
  }

  const command = registry.get(first)
  if (!command) return report(await runCommand(registry, first, {}))

  let parsed
  try {
    parsed = parseCommandArgs(command, rest)
  } catch (error) {
    if (!(error instanceof LoupeError)) throw error
    return report({
      ok: false,
      command: command.name,
      error: { code: error.code, message: error.message },
    })
  }

  if (parsed.help) {
    io.out(commandHelp(command))
    return EXIT_OK
  }

  // The first Ctrl-C lets the command stop at a safe point: a sweep then
  // puts the orientation and the theme back.
  const controller = new AbortController()
  const stopListening = io.onInterrupt?.(() => {
    io.err(
      `loupe ${command.name}: stopping at the next safe point. Press Ctrl-C again to quit now.`,
    )
    controller.abort()
  })
  try {
    return report(
      await runCommand(registry, command.name, parsed.input, {
        ...context,
        signal: controller.signal,
        ...(showProgress
          ? {
              progress: (update: ProgressUpdate) =>
                io.err(progressLine(command.name, update)),
            }
          : {}),
      }),
    )
  } finally {
    stopListening?.()
  }
}
