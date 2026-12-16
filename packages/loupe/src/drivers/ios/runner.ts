import { randomBytes } from 'node:crypto'
import {
  mkdirSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { createServer } from 'node:net'
import { homedir } from 'node:os'
import path from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import { type CommandContext, type ProgressUpdate } from '../../core/context'
import { LoupeError, throwIfCancelled } from '../../core/errors'
import { version } from '../../version'
import { type IosTarget } from '../select'
import {
  connectRunner,
  type RunnerClient,
  RunnerStopped,
} from './runner-client'
import { findRunner } from './runner-files'

/** A runner with no request for this long stops by itself. */
export const IDLE_SECONDS = 600

/** On a busy Mac, the first start after a boot can take more than 5 minutes. */
const START_TIMEOUT_MS = 600_000
const POLL_MS = 500
const NOTE_EVERY_MS = 10_000

/** What a later call needs to find the runner of one simulator again. */
interface RunnerRecord {
  udid: string
  port: number
  token: string
  pid: number
  /** The loupe that started it: another version starts its own runner. */
  version: string
}

export interface RunnerOptions {
  /** Milliseconds to wait for a new runner to answer. Default: 600 000. */
  startTimeout?: number
  /** Milliseconds between two tries to connect. Default: 500. */
  poll?: number
  /** Milliseconds between two progress notes while a new runner starts. Default: 10 000. */
  noteEvery?: number
  /** The folder of the package with the runner, for tests. */
  root?: string
  /** Milliseconds for the first ping to the runner of a record. Default: 5 000. */
  ping?: number
  /** Milliseconds for the ping after a first with no answer. Default: 20 000. */
  slowPing?: number
}

/**
 * Where loupe keeps the record and the log of each runner. The record has
 * the token, so only the user can read the folder and the file.
 */
export function stateFolder({ env }: CommandContext): string {
  return (
    env.LOUPE_STATE_DIR ??
    path.join(env.HOME ?? homedir(), 'Library', 'Caches', 'loupe')
  )
}

function readRecord(file: string): RunnerRecord | undefined {
  try {
    const record = JSON.parse(readFileSync(file, 'utf8')) as RunnerRecord
    return typeof record.port === 'number' && typeof record.token === 'string'
      ? record
      : undefined
  } catch {
    return undefined
  }
}

/** A port that no process listens on now. */
function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const server = createServer()
    server.once('error', reject)
    server.listen(0, '127.0.0.1', () => {
      const address = server.address()
      const port = typeof address === 'object' && address ? address.port : 0
      server.close(() => resolve(port))
    })
  })
}

const PING_MS = 5000

/**
 * The second ping to a runner of a record that missed the first. On a busy
 * Mac (a load of 134) a live runner can miss 5 s, and a new start costs
 * minutes, so loupe waits longer once before it gives the runner up.
 */
const SLOW_PING_MS = 20_000

async function answers(
  client: RunnerClient,
  timeout = PING_MS,
): Promise<boolean> {
  try {
    await client.request({ cmd: 'ping' }, { timeout })
    return true
  } catch {
    return false
  }
}

/** The folder where xcodebuild writes the result bundles of one runner. */
function derivedFolder(folder: string, udid: string): string {
  return path.join(folder, `derived-${udid}`)
}

/**
 * Stops the xcodebuild of an old runner, when it still runs. A pid can go to
 * another process after its own ends, even to another xcodebuild, so loupe
 * stops it only when its arguments hold this runner's derived data folder.
 * Else two runners can run for one simulator. loupe reads the arguments
 * only for this test, and keeps no copy.
 */
async function stopOldRun(
  context: CommandContext,
  pid: number,
  derived: string,
) {
  try {
    const ps = await context.exec('ps', ['-p', String(pid), '-o', 'args='])
    const args = ps.stdout.toString()
    if (
      ps.code !== 0 ||
      !args.includes('test-without-building') ||
      !args.includes(derived)
    ) {
      return
    }
    await context.exec('kill', [String(pid)])
  } catch {
    // ps or kill missing, or slow: the start goes on.
  }
}

/** The runner of the record, or why loupe starts a new one. */
type Found =
  { client: RunnerClient } | { client?: undefined; why: string | undefined }

/** The runner of the record, when it still answers to its token. */
async function running(
  context: CommandContext,
  record: RunnerRecord | undefined,
  derived: string,
  { ping = PING_MS, slowPing = SLOW_PING_MS }: RunnerOptions,
): Promise<Found> {
  if (!record) return { why: undefined }
  const connect = () => connectRunner(record.port, { token: record.token })
  let client = await connect()
  let why: string
  if (!client) {
    why = 'the old one was gone'
  } else if (record.version !== version) {
    why = `the old one was of loupe ${record.version}`
  } else if (await answers(client, ping)) {
    return { client }
  } else {
    // A request that gets no answer closes its connection.
    client = await connect()
    if (client && (await answers(client, slowPing))) return { client }
    why = `the old one didn't answer a ping in ${(ping + slowPing) / 1000} s`
  }
  if (client) {
    await client.request({ cmd: 'quit' }, { timeout: 5000 }).catch(() => {})
    client.close()
  }
  await stopOldRun(context, record.pid, derived)
  return { why }
}

/**
 * A progress note while a new runner starts, so a client with a short
 * limit for one call sees that it runs. Its value stays under 1: a command
 * counts its own steps from 1 after the start.
 */
function startNote(
  target: IosTarget,
  ms: number,
  limit: number,
): ProgressUpdate {
  return {
    progress: ms / limit,
    message: `The iOS runner starts on ${target.name}: ${Math.round(ms / 1000)} s so far. The first start can take minutes; the next calls use the same runner.`,
  }
}

/** The first note of a start that takes the place of an old runner. */
function againNote(
  target: IosTarget,
  why: string,
  limit: number,
): ProgressUpdate {
  return {
    progress: 1 / limit,
    message: `loupe starts a new iOS runner on ${target.name}: ${why}.`,
  }
}

/** The last note of a start, with its time. */
function startedNote(
  target: IosTarget,
  ms: number,
  limit: number,
): ProgressUpdate {
  return {
    progress: Math.max(ms, 1) / limit,
    message: `The iOS runner started on ${target.name} in ${Math.round(ms / 1000)} s. The next calls use the same runner.`,
  }
}

/** xcodebuild ended before the runner answered: one more start can work. */
class RunnerEndedEarly extends LoupeError {
  constructor(message: string) {
    super('tool_failed', message)
  }
}

async function start(
  context: CommandContext,
  target: IosTarget,
  folder: string,
  recordFile: string,
  {
    startTimeout = START_TIMEOUT_MS,
    poll = POLL_MS,
    noteEvery = NOTE_EVERY_MS,
    root,
  }: RunnerOptions,
  why?: string,
): Promise<RunnerClient> {
  const xctestrun = findRunner(root)
  const port = await freePort()
  const token = randomBytes(16).toString('hex')
  const logFile = path.join(folder, `runner-${target.udid}.log`)
  // xcodebuild writes a result bundle there at each start.
  const derived = derivedFolder(folder, target.udid)
  mkdirSync(folder, { recursive: true, mode: 0o700 })
  rmSync(derived, { recursive: true, force: true })
  // The log of the run before: it says why that runner ended.
  try {
    renameSync(logFile, path.join(folder, `runner-${target.udid}.1.log`))
  } catch {
    // No log yet.
  }
  if (why !== undefined) {
    context.progress?.(againNote(target, why, startTimeout))
  }

  let run
  try {
    run = await context.spawnDetached(
      'xcodebuild',
      [
        'test-without-building',
        '-xctestrun',
        xctestrun,
        '-destination',
        `id=${target.udid}`,
        '-derivedDataPath',
        derived,
      ],
      {
        // xcodebuild gives a TEST_RUNNER_<name> variable to the test as <name>.
        env: {
          TEST_RUNNER_LOUPE_PORT: String(port),
          TEST_RUNNER_LOUPE_TOKEN: token,
          TEST_RUNNER_LOUPE_IDLE_SECONDS: String(IDLE_SECONDS),
        },
        logFile,
      },
    )
  } catch (error) {
    if (error instanceof LoupeError && error.code === 'tool_missing') {
      throw new LoupeError(
        'tool_missing',
        "loupe can't find xcodebuild. Install Xcode, then try again.",
        { cause: error },
      )
    }
    throw error
  }

  const started = Date.now()
  let noted = started
  while (Date.now() - started < startTimeout) {
    try {
      throwIfCancelled(context.signal)
    } catch (error) {
      run.kill()
      throw error
    }
    if (Date.now() - noted >= noteEvery) {
      noted = Date.now()
      context.progress?.(startNote(target, noted - started, startTimeout))
    }
    const exit = run.exitCode()
    if (exit !== undefined) {
      throw new RunnerEndedEarly(
        `xcodebuild ended with ${exit ?? 'a signal'} before the iOS runner answered on ${target.name}. Its log is ${logFile}.`,
      )
    }
    const client = await connectRunner(port, { token, timeout: poll })
    if (client) {
      if (await answers(client)) {
        const record: RunnerRecord = {
          udid: target.udid,
          port,
          token,
          pid: run.pid,
          version,
        }
        writeFileSync(recordFile, `${JSON.stringify(record)}\n`, {
          mode: 0o600,
        })
        const ms = Date.now() - started
        context.progress?.(startedNote(target, ms, startTimeout))
        context.runnerStarted?.(ms)
        return client
      }
      client.close()
    }
    await sleep(poll)
  }
  run.kill()
  throw new LoupeError(
    'timeout',
    `The iOS runner didn't answer on ${target.name} in ${Math.round(startTimeout / 1000)} s, so loupe stopped it. Its log is ${logFile}.`,
  )
}

/**
 * A connection to the XCTest runner of the simulator. The first call for a
 * simulator starts the runner with `xcodebuild test-without-building`,
 * which takes from 10 seconds to more than 5 minutes, and keeps a record of
 * it. The runner stays after the command, and each later call connects to
 * it through the record. It stops by itself after `IDLE_SECONDS` with no
 * request, and when the simulator stops. Close the client after the
 * command; the runner stays.
 */
export async function ensureRunner(
  context: CommandContext,
  target: IosTarget,
  options: RunnerOptions = {},
): Promise<RunnerClient> {
  const folder = stateFolder(context)
  const recordFile = path.join(folder, `runner-${target.udid}.json`)
  const found = await running(
    context,
    readRecord(recordFile),
    derivedFolder(folder, target.udid),
    options,
  )
  if (found.client) return found.client
  try {
    return await start(context, target, folder, recordFile, options, found.why)
  } catch (error) {
    if (!(error instanceof RunnerEndedEarly)) throw error
    // In a long session the runner can stop, and xcodebuild can then end
    // at once with 65 while the old run still ends: the next start works.
    try {
      return await start(context, target, folder, recordFile, options)
    } catch (again) {
      if (!(again instanceof RunnerEndedEarly)) throw again
      const first = path.join(folder, `runner-${target.udid}.1.log`)
      throw new LoupeError(
        'tool_failed',
        `${again.message} loupe started it two times; the log of the first start is ${first}.`,
        { cause: again },
      )
    }
  }
}

/**
 * Runs `use` with a connection to the runner, and closes the connection.
 * When the runner stops during a request, the error names the likely cause
 * and the runner's log.
 */
export async function withRunner<T>(
  context: CommandContext,
  target: IosTarget,
  use: (client: RunnerClient) => Promise<T>,
  options: RunnerOptions = {},
): Promise<T> {
  const client = await ensureRunner(context, target, options)
  try {
    return await use(client)
  } catch (error) {
    if (error instanceof RunnerStopped) {
      throw explainStop(context, target, error)
    }
    throw error
  } finally {
    client.close()
  }
}

/**
 * Two loupe installs on one simulator, or one install with two state
 * folders, run the same runner app, and each keeps its own record. So each
 * start of a runner stops the other's app (seen on an iOS 18.6 simulator,
 * three times in a row). The runner's log says so only seconds after the
 * stop, so the error names the cause as a likely one.
 */
function explainStop(
  context: CommandContext,
  target: IosTarget,
  error: RunnerStopped,
): LoupeError {
  const logFile = path.join(stateFolder(context), `runner-${target.udid}.log`)
  return new LoupeError(
    'tool_failed',
    `${error.message} Another loupe that starts its runner on ${target.name} stops this one: another install, or the same one with another LOUPE_STATE_DIR. Run one loupe for each simulator at a time. The runner's log is ${logFile}.`,
    { cause: error },
  )
}

/** Stops the runner of the simulator, when one runs, and removes its record. */
export async function stopRunner(
  context: CommandContext,
  target: IosTarget,
): Promise<boolean> {
  const recordFile = path.join(
    stateFolder(context),
    `runner-${target.udid}.json`,
  )
  const record = readRecord(recordFile)
  rmSync(recordFile, { force: true })
  if (!record) return false
  const client = await connectRunner(record.port, { token: record.token })
  if (!client) return false
  await client.request({ cmd: 'quit' }, { timeout: 5000 }).catch(() => {})
  client.close()
  return true
}
