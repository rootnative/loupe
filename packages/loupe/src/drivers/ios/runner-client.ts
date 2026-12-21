import { connect, type Socket } from 'node:net'
import { LoupeError, throwIfCancelled } from '../../core/errors'

/**
 * How long loupe waits for the answer to one request. XCUITest answers
 * after the app is idle, and on a busy Mac one tree took more than 30 s
 * (M3.12: Springboard's tree at a load average of 100 on an 8 GB Intel
 * Mac, and XCUITest tried again). A runner that hangs still fails.
 */
const REQUEST_TIMEOUT_MS = 120_000

/**
 * After XCUITest sends an event, it waits up to this long for the app to go
 * idle, then goes on with no error ("App animations complete notification
 * not received, will attempt to continue").
 */
export const XCTEST_IDLE_WAIT_MS = 60_000

/**
 * How long loupe waits for the answer to a request that sends an event: a
 * touch, a key, a turn, the home button or an app switch. A limit equal to
 * XCUITest's idle wait ran out 1.2 s before the answer of a tap that
 * worked, so this one also gives the event 30 s on a busy Mac.
 */
export const EVENT_TIMEOUT_MS = XCTEST_IDLE_WAIT_MS + 30_000

/** One request to the runner: a command and its fields. */
export interface RunnerRequest {
  cmd: string
  [field: string]: unknown
}

/** What the runner gave for a request that worked, with its time in ms. */
export type RunnerAnswer = Record<string, unknown>

export interface RunnerClient {
  /**
   * Sends one request and gives its answer. It fails with `tool_failed`
   * when the runner couldn't do it or closed the connection, and with
   * `timeout` when no answer comes in time. One request at a time.
   */
  request(
    message: RunnerRequest,
    options?: { timeout?: number },
  ): Promise<RunnerAnswer>
  close(): void
}

const CONNECT_TIMEOUT_MS = 2000

/**
 * The runner stopped while it did a request: its connection closed with no
 * answer. `withRunner` adds the likely cause and the runner's log.
 */
export class RunnerStopped extends LoupeError {
  constructor(cmd: string) {
    super(
      'tool_failed',
      `The iOS runner stopped while it did "${cmd}". The next call starts it again. A touch or a key of this call can have run or not: read the screen before you go on.`,
    )
  }
}

export interface ConnectOptions {
  /** Goes into each request: a runner with a token takes no other. */
  token?: string
  /** Milliseconds to wait for the connection. Default: 2000. */
  timeout?: number
}

const seconds = (ms: number): string =>
  ms >= 1000 && ms % 1000 === 0 ? `${ms / 1000} s` : `${ms} ms`

/**
 * Connects to the XCTest runner on 127.0.0.1:`port`, never on another
 * address. Gives undefined when nothing listens there, so the caller can
 * start the runner. The runner takes one JSON object per line and gives
 * one per line, with the `id` of its request.
 */
export function connectRunner(
  port: number,
  { token, timeout = CONNECT_TIMEOUT_MS }: ConnectOptions = {},
): Promise<RunnerClient | undefined> {
  return new Promise((resolve) => {
    const socket = connect({ host: '127.0.0.1', port })
    const timer = setTimeout(() => {
      socket.destroy()
      resolve(undefined)
    }, timeout)
    socket.once('connect', () => {
      clearTimeout(timer)
      resolve(clientOf(socket, token))
    })
    socket.once('error', () => {
      clearTimeout(timer)
      resolve(undefined)
    })
  })
}

interface Waiting {
  id: number
  cmd: string
  resolve: (answer: RunnerAnswer) => void
  reject: (error: LoupeError) => void
}

/**
 * XCUITest's error for an element that went away while it read the
 * screen: the screen changed under the read (M3.12: Expo Go while it
 * started).
 */
const SCREEN_CHANGED = /kAXErrorInvalidUIElement/
/**
 * XCUITest's error when the app's main thread stays busy for 60 s while it
 * reads the screen (M3.12: Expo Go while it loaded an app, on a busy Mac).
 */
const APP_BUSY = /XCTPerformOnMainRunLoop work timed out/
/**
 * XCUITest's error when the simulator gives no screenshot in time (M3.12:
 * the Intel Mac at a load average of 100 to 300).
 */
const SHOT_TIMED_OUT = /Timed out while requesting screenshot/
/**
 * XCUITest's error when the app doesn't give its tree in time: an app that
 * still starts, as right after a stop for a reload, or a busy one.
 */
const SNAPSHOT_TIMED_OUT = /Timed out snapshotting/
/**
 * XCUITest's error when the app's process ends while the runner reads it:
 * "Failed to get matching snapshot: Lost connection to the application
 * (pid …)". Expo Go gave it when it crashed after a link.
 */
const LOST_APP = /Lost connection to the application/

function failure(cmd: string, answer: Record<string, unknown>): LoupeError {
  const reason =
    typeof answer.error === 'string' ? answer.error : 'It gave no reason.'
  if (SCREEN_CHANGED.test(reason)) {
    return new LoupeError(
      'not_idle',
      `The screen changed while the iOS runner did "${cmd}": an element went away. Try again when the screen keeps still.`,
    )
  }
  if (APP_BUSY.test(reason)) {
    return new LoupeError(
      'not_idle',
      `The app was too busy for the iOS runner to do "${cmd}" in 60 s. Try again when the screen keeps still.`,
    )
  }
  if (SNAPSHOT_TIMED_OUT.test(reason)) {
    return new LoupeError(
      'not_idle',
      `The app didn't give the iOS runner its screen in time for "${cmd}": it can still start, or be busy. Try again in a moment.`,
      { transient: true },
    )
  }
  if (LOST_APP.test(reason)) {
    return new LoupeError(
      'app_not_in_front',
      `XCUITest lost its connection to the app while the iOS runner did "${cmd}": the app stopped. It can have crashed: open it again, and read the simulator's log for the cause.`,
      { stopped: true },
    )
  }
  if (SHOT_TIMED_OUT.test(reason)) {
    return new LoupeError(
      'not_idle',
      'The simulator gave the iOS runner no screenshot in time, because the Mac is busy. Try again when the Mac is less busy.',
    )
  }
  return new LoupeError(
    'tool_failed',
    `The iOS runner couldn't do "${cmd}": ${reason}`,
  )
}

function clientOf(socket: Socket, token?: string): RunnerClient {
  let buffer = ''
  let waiting: Waiting | undefined
  let nextId = 1

  const settle = (): Waiting | undefined => {
    const current = waiting
    waiting = undefined
    return current
  }
  const fail = (text: string): void => {
    settle()?.reject(new LoupeError('tool_failed', text))
  }

  socket.setEncoding('utf8')
  socket.on('data', (chunk: string) => {
    buffer += chunk
    for (let end; (end = buffer.indexOf('\n')) >= 0;) {
      const line = buffer.slice(0, end)
      buffer = buffer.slice(end + 1)
      let answer: Record<string, unknown>
      try {
        answer = JSON.parse(line) as Record<string, unknown>
      } catch {
        fail("The iOS runner gave an answer that isn't JSON.")
        continue
      }
      // An answer to a request that already ran out of time.
      if (!waiting || answer.id !== waiting.id) continue
      const current = settle()
      if (answer.ok === true) current?.resolve(answer)
      else current?.reject(failure(current.cmd, answer))
    }
  })
  socket.on('error', () => fail('The connection to the iOS runner failed.'))
  socket.on('close', () => {
    const current = settle()
    current?.reject(new RunnerStopped(current.cmd))
  })

  return {
    request(message, { timeout = REQUEST_TIMEOUT_MS } = {}) {
      if (waiting) {
        throw new LoupeError(
          'internal',
          'The iOS runner takes one request at a time.',
        )
      }
      return new Promise<RunnerAnswer>((resolve, reject) => {
        const id = nextId++
        const timer = setTimeout(() => {
          // The connection ends here, so a late answer can't go to the
          // next request.
          waiting = undefined
          socket.destroy()
          reject(
            new LoupeError(
              'timeout',
              `The iOS runner gave no answer to "${message.cmd}" in ${seconds(timeout)}.`,
            ),
          )
        }, timeout)
        waiting = {
          id,
          cmd: message.cmd,
          resolve: (answer) => {
            clearTimeout(timer)
            resolve(answer)
          },
          reject: (error) => {
            clearTimeout(timer)
            reject(error)
          },
        }
        socket.write(`${JSON.stringify({ ...message, id, token })}\n`)
      })
    },
    close() {
      socket.destroy()
    },
  }
}

export interface BoundOptions {
  /** When the call must end, in ms since 1970. None: no end. */
  deadline?: number
  /** The call's timeout in ms, for the message at the deadline. */
  limit?: number
  /** The call's cancel: a request that runs then stops at once. */
  signal?: AbortSignal
}

const roundSeconds = (ms: number): string => `${Math.round(ms / 1000)} s`

/**
 * A client whose requests end at the deadline of the call, and at once
 * when the caller cancels the call. loupe then stops to wait for the
 * answer, but the runner can still do the request: a touch or a key can
 * have run.
 */
export function boundClient(
  client: RunnerClient,
  { deadline, limit, signal }: BoundOptions,
): RunnerClient {
  const timeoutText = limit === undefined ? '' : ` (${roundSeconds(limit)})`
  const ranOut = (cmd: string, running: boolean) =>
    new LoupeError(
      'timeout',
      running
        ? `The timeout of this call${timeoutText} ran out while the iOS runner did "${cmd}". The request can have run or not: read the screen before you go on.`
        : `The timeout of this call${timeoutText} ran out before loupe asked the iOS runner for "${cmd}".`,
    )
  const cancelled = (cmd: string) =>
    new LoupeError(
      'cancelled',
      `The call was cancelled while the iOS runner did "${cmd}", so loupe stopped. The request can have run or not: read the screen before you go on.`,
    )

  return {
    async request(message, { timeout = REQUEST_TIMEOUT_MS } = {}) {
      throwIfCancelled(signal)
      const left = deadline === undefined ? Infinity : deadline - Date.now()
      if (left <= 0) throw ranOut(message.cmd, false)
      const cut = left < timeout
      const pending = client.request(message, {
        timeout: cut ? Math.ceil(left) : timeout,
      })
      try {
        return await untilCancelled(pending, signal, () => {
          client.close()
          return cancelled(message.cmd)
        })
      } catch (error) {
        if (cut && error instanceof LoupeError && error.code === 'timeout') {
          throw ranOut(message.cmd, true)
        }
        throw error
      }
    },
    close: () => client.close(),
  }
}

/** `pending`, or the error of `onCancel` as soon as the signal aborts. */
function untilCancelled<T>(
  pending: Promise<T>,
  signal: AbortSignal | undefined,
  onCancel: () => LoupeError,
): Promise<T> {
  if (!signal) return pending
  return new Promise<T>((resolve, reject) => {
    const abort = () => reject(onCancel())
    signal.addEventListener('abort', abort, { once: true })
    void pending
      .then(resolve, reject)
      .finally(() => signal.removeEventListener('abort', abort))
  })
}
