import {
  type RunnerAnswer,
  type RunnerClient,
  type RunnerRequest,
  XCTEST_IDLE_WAIT_MS,
} from '../drivers/ios/runner-client'

/** The commands that make XCUITest send an event, then wait for idle. */
const EVENTS = new Set([
  'tap',
  'doubleTap',
  'hold',
  'drag',
  'type',
  'home',
  'activate',
])

const sendsEvent = (message: RunnerRequest) =>
  EVENTS.has(message.cmd) ||
  (message.cmd === 'orientation' && message.set !== undefined)

const NO_COVER: Record<string, RunnerAnswer | RunnerAnswer[]> = {
  'tree com.apple.springboard': { tree: {} },
}

/**
 * A runner that answers each command from a table, and keeps the requests.
 * A key is a command, or a command and an app (`display
 * com.apple.springboard`), which comes first. A list answers repeated
 * requests of its key in order, and its last answer repeats. A command
 * that isn't in the table answers `ok` alone. A request that sends an
 * event with a limit that isn't longer than XCUITest's idle wait fails, so
 * each test of an action checks that limit. With no answer for the tree of
 * Springboard in the table, iOS shows nothing over the app.
 */
export function fakeRunner(
  answers: Record<string, RunnerAnswer | RunnerAnswer[]>,
): { runner: RunnerClient; requests: RunnerRequest[] } {
  const table = { ...NO_COVER, ...answers }
  const requests: RunnerRequest[] = []
  const counts: Record<string, number> = {}
  const runner: RunnerClient = {
    request: async (message, options) => {
      if (
        sendsEvent(message) &&
        options?.timeout !== undefined &&
        options.timeout <= XCTEST_IDLE_WAIT_MS
      ) {
        throw new Error(
          `"${message.cmd}" waits ${options.timeout} ms, not longer than XCUITest's idle wait.`,
        )
      }
      requests.push(message)
      const withApp = `${message.cmd} ${String(message.app)}`
      const key = withApp in table ? withApp : message.cmd
      const count = (counts[key] = (counts[key] ?? 0) + 1)
      const answer = table[key]
      const one = Array.isArray(answer)
        ? answer[Math.min(count, answer.length) - 1]
        : answer
      return { ok: true, ...one }
    },
    close: () => undefined,
  }
  return { runner, requests }
}
