import {
  type RunnerAnswer,
  type RunnerClient,
  type RunnerRequest,
} from '../drivers/ios/runner-client'

/**
 * A runner that answers each command from a table, and keeps the requests.
 * A key is a command, or a command and an app (`display
 * com.apple.springboard`), which comes first. A list answers repeated
 * requests of its key in order, and its last answer repeats. A command
 * that isn't in the table answers `ok` alone.
 */
export function fakeRunner(
  answers: Record<string, RunnerAnswer | RunnerAnswer[]>,
): { runner: RunnerClient; requests: RunnerRequest[] } {
  const requests: RunnerRequest[] = []
  const counts: Record<string, number> = {}
  const runner: RunnerClient = {
    request: async (message) => {
      requests.push(message)
      const withApp = `${message.cmd} ${String(message.app)}`
      const key = withApp in answers ? withApp : message.cmd
      const count = (counts[key] = (counts[key] ?? 0) + 1)
      const answer = answers[key]
      const one = Array.isArray(answer)
        ? answer[Math.min(count, answer.length) - 1]
        : answer
      return { ok: true, ...one }
    },
    close: () => undefined,
  }
  return { runner, requests }
}
