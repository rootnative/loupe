export const ERROR_CODES = [
  'unknown_command',
  'invalid_input',
  'invalid_output',
  'tool_missing',
  'tool_failed',
  'timeout',
  'no_device',
  'device_ambiguous',
  'device_unavailable',
  'unsupported',
  'orientation_locked',
  'app_not_in_front',
  'not_idle',
  'element_not_found',
  'element_ambiguous',
  'no_handler',
  'no_server',
  'cancelled',
  'internal',
] as const

export type ErrorCode = (typeof ERROR_CODES)[number]

export interface LoupeErrorOptions extends ErrorOptions {
  /** See `LoupeError.transient`. */
  transient?: boolean
  /** See `LoupeError.stopped`. */
  stopped?: boolean
}

/** An error that a caller can act on by its code. */
export class LoupeError extends Error {
  readonly code: ErrorCode
  /**
   * True for an error that a second try can pass: one read of a busy
   * device that failed, such as a tool call over its time limit. A wait
   * goes on past it until its own timeout.
   */
  readonly transient: boolean
  /**
   * True when the app under test doesn't run: XCUITest lost its connection
   * to it, or its state is `notRunning`. A wait that read the app's screen
   * before doesn't go past it: the app can have crashed (LT78).
   */
  readonly stopped: boolean

  constructor(code: ErrorCode, message: string, options?: LoupeErrorOptions) {
    super(message, options)
    this.name = 'LoupeError'
    this.code = code
    this.transient = options?.transient === true
    this.stopped = options?.stopped === true
  }
}

/**
 * Throws `cancelled` when the caller cancelled the call. A long command
 * calls it at each point where it can stop with the device in a known
 * state, never in the middle of a touch.
 */
export function throwIfCancelled(signal: AbortSignal | undefined): void {
  if (signal?.aborted) {
    throw new LoupeError(
      'cancelled',
      'The call was cancelled, so loupe stopped.',
    )
  }
}
