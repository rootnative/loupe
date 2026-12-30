import { type z } from 'zod'
import { inputSchema, type Registry, resultSchema } from './command'
import { busyNote, type CommandContext, createContext } from './context'
import { type ErrorCode, LoupeError } from './errors'

export interface CommandSuccess<T = unknown> {
  ok: true
  command: string
  data: T
}

export interface CommandFailure {
  ok: false
  command: string
  error: { code: ErrorCode; message: string }
}

export type CommandResult<T = unknown> = CommandSuccess<T> | CommandFailure

/** A failure after a call this long gives the time of the call. */
const LONG_CALL_MS = 60_000

/**
 * What a failure adds to its message, so that a slow device or a busy
 * computer shows as the cause: the time of a long call, with the part that
 * the start of the iOS runner took, and the load of a busy computer.
 */
function slowNotes(
  context: CommandContext,
  code: ErrorCode,
  ms: number,
  runnerStartMs: number | undefined,
): string {
  if (code === 'cancelled') return ''
  const long = ms >= LONG_CALL_MS
  const notes: string[] = []
  if (long) {
    const seconds = Math.round(ms / 1000)
    notes.push(
      runnerStartMs === undefined
        ? `This call ran ${seconds} s.`
        : `This call ran ${seconds} s, ${Math.round(runnerStartMs / 1000)} s of it to start the iOS runner.`,
    )
  }
  if (long || code === 'timeout' || code === 'not_idle') {
    const busy = busyNote(context)
    if (busy) notes.push(busy)
  }
  return notes.map((note) => ` ${note}`).join('')
}

function describeIssues(error: z.ZodError): string {
  return error.issues
    .map((issue) => `${issue.path.join('.') || 'input'}: ${issue.message}`)
    .join('; ')
}

function failure(
  command: string,
  code: ErrorCode,
  message: string,
): CommandFailure {
  return { ok: false, command, error: { code, message } }
}

/**
 * Checks the input, runs the command, and checks the output. It never
 * throws: each problem comes back as a failure with a code.
 */
export async function runCommand(
  registry: Registry,
  name: string,
  input: unknown,
  context: CommandContext = createContext(),
): Promise<CommandResult> {
  const command = registry.get(name)
  if (!command) {
    return failure(name, 'unknown_command', `"${name}" is not a command.`)
  }

  const parsedInput = inputSchema(command).safeParse(input)
  if (!parsedInput.success) {
    return failure(name, 'invalid_input', describeIssues(parsedInput.error))
  }
  // A call can wait behind another one, and its caller can cancel it there.
  if (context.signal?.aborted) {
    return failure(
      name,
      'cancelled',
      `The call was cancelled before ${name} started, so loupe didn't run it.`,
    )
  }

  // The command gets its own input: `adbPort` goes to adb through the context.
  const { adbPort, ...own } = parsedInput.data as { adbPort?: number }
  let runnerStartMs: number | undefined
  const timed: CommandContext = {
    ...context,
    ...(adbPort === undefined ? {} : { adbPort }),
    runnerStarted: (ms) => {
      runnerStartMs = (runnerStartMs ?? 0) + ms
      context.runnerStarted?.(ms)
    },
  }

  let raw: unknown
  const started = Date.now()
  try {
    raw = await command.run(own, timed)
  } catch (error) {
    if (error instanceof LoupeError) {
      return failure(
        name,
        error.code,
        `${error.message}${slowNotes(context, error.code, Date.now() - started, runnerStartMs)}`,
      )
    }
    return failure(
      name,
      'internal',
      error instanceof Error ? error.message : String(error),
    )
  }

  if (
    runnerStartMs !== undefined &&
    typeof raw === 'object' &&
    raw !== null &&
    !Array.isArray(raw)
  ) {
    raw = { ...raw, runnerStartMs }
  }
  const parsedOutput = resultSchema(command).safeParse(raw)
  if (!parsedOutput.success) {
    return failure(
      name,
      'invalid_output',
      `The command gave a result that its schema refuses. ${describeIssues(parsedOutput.error)}`,
    )
  }

  return { ok: true, command: name, data: parsedOutput.data }
}
