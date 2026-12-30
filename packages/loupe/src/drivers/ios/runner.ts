import { randomBytes } from 'node:crypto'
import {
  mkdirSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { createServer } from 'node:net'
import path from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import {
  busyNote,
  type CommandContext,
  type ProgressUpdate,
} from '../../core/context'
import { LoupeError, throwIfCancelled } from '../../core/errors'
import { stateFolder } from '../../core/state-folder'
import { version } from '../../version'
import { type IosTarget } from '../select'
import {
  boundClient,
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
const PROCESS_CHECK_MS = 5000

/**
 * The shortest wait for the app that a call gets after a runner start that
 * took most of its timeout: one more read can find the app already there.
 */
const LAST_LOOK_MS = 1000

/** What a later call needs to find the runner of one simulator again. */
interface RunnerRecord {
  udid: string
  port: number
  token: string
  pid: number
  /** The loupe that started it: another version starts its own runner. */
  version: string
  /**
   * Set until the runner answers: when xcodebuild started, in ms since
   * 1970. A start that runs past the timeout of its call goes on, and the
   * next call waits for it.
   */
  startedAt?: number
}

export interface RunnerOptions {
  /** Milliseconds to wait for a new runner to answer. Default: 600 000. */
  startTimeout?: number
  /**
   * When the call must end, in ms since 1970. A new start that runs past
   * it goes on after the call. None: the start waits up to `startTimeout`.
   */
  deadline?: number
  /**
   * Milliseconds between two checks that the xcodebuild of a start that an
   * earlier call began still runs. Default: 5000.
   */
  processCheck?: number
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

function writeRecord(file: string, record: RunnerRecord): void {
  writeFileSync(file, `${JSON.stringify(record)}\n`, { mode: 0o600 })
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
 * True when the pid runs the xcodebuild of this runner. A pid can go to
 * another process after its own ends, even to another xcodebuild, so loupe
 * takes it only when its arguments hold this runner's derived data folder.
 * loupe reads the arguments only for this test, and keeps no copy.
 */
async function runsRunner(
  context: CommandContext,
  pid: number,
  derived: string,
): Promise<boolean> {
  try {
    const ps = await context.exec('ps', ['-p', String(pid), '-o', 'args='])
    const args = ps.stdout.toString()
    return (
      ps.code === 0 &&
      args.includes('test-without-building') &&
      args.includes(derived)
    )
  } catch {
    // ps missing, or slow.
    return false
  }
}

/**
 * Stops the xcodebuild of an old runner, when it still runs. Else two
 * runners can run for one simulator.
 */
async function stopOldRun(
  context: CommandContext,
  pid: number,
  derived: string,
) {
  if (!(await runsRunner(context, pid, derived))) return
  try {
    await context.exec('kill', [String(pid)])
  } catch {
    // kill missing, or slow: the start goes on.
  }
}

/** A start of the runner that didn't answer yet. */
interface Starting {
  record: RunnerRecord & { startedAt: number }
  logFile: string
  /**
   * Undefined while xcodebuild runs. After it ends: how, as a part of a
   * sentence (" with 65"), or "" when loupe can't tell.
   */
  ended(): Promise<string | undefined>
  stop(): Promise<void>
}

/** The start that an earlier call began, for this call to wait for. */
function startedBefore(
  context: CommandContext,
  record: RunnerRecord & { startedAt: number },
  folder: string,
  { processCheck = PROCESS_CHECK_MS }: RunnerOptions,
): Starting {
  const derived = derivedFolder(folder, record.udid)
  let checked = Date.now()
  return {
    record,
    logFile: path.join(folder, `runner-${record.udid}.log`),
    async ended() {
      if (Date.now() - checked < processCheck) return undefined
      checked = Date.now()
      return (await runsRunner(context, record.pid, derived)) ? undefined : ''
    },
    stop: () => stopOldRun(context, record.pid, derived),
  }
}

/** The runner of the record, a start to wait for, or why loupe starts a new one. */
type Found =
  | { client: RunnerClient; starting?: undefined }
  | { client?: undefined; starting: Starting }
  | { client?: undefined; starting?: undefined; why: string | undefined }

/**
 * Throws when loupe's code on disk changed after this process started: its
 * runner would come from old code. Call it before loupe stops a runner too:
 * the one that runs can be of the new code, for another process.
 */
function refuseOldCode(context: CommandContext, target: IosTarget): void {
  const changed = context.codeChanged?.()
  if (!changed) return
  throw new LoupeError(
    'tool_failed',
    `loupe didn't start its iOS runner on ${target.name}: a runner that old code starts can wait minutes and fail. ${changed}`,
  )
}

/** The runner of the record, when it still answers to its token. */
async function running(
  context: CommandContext,
  target: IosTarget,
  record: RunnerRecord | undefined,
  folder: string,
  recordFile: string,
  options: RunnerOptions,
): Promise<Found> {
  if (!record) return { why: undefined }
  const { startedAt } = record
  if (startedAt !== undefined && record.version === version) {
    return startToWaitFor(
      context,
      target,
      { ...record, startedAt },
      folder,
      recordFile,
      options,
    )
  }
  const { ping = PING_MS, slowPing = SLOW_PING_MS } = options
  const derived = derivedFolder(folder, record.udid)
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
  try {
    refuseOldCode(context, target)
    await client?.request({ cmd: 'quit' }, { timeout: 5000 }).catch(() => {})
  } finally {
    client?.close()
  }
  await stopOldRun(context, record.pid, derived)
  return { why }
}

/**
 * The record of a start that an earlier call began: its runner when it
 * answers now, the start while its xcodebuild still runs, else why loupe
 * starts a new one.
 */
async function startToWaitFor(
  context: CommandContext,
  target: IosTarget,
  record: RunnerRecord & { startedAt: number },
  folder: string,
  recordFile: string,
  options: RunnerOptions,
): Promise<Found> {
  const { startTimeout = START_TIMEOUT_MS, ping = PING_MS } = options
  const client = await connectRunner(record.port, { token: record.token })
  if (client && (await answers(client, ping))) {
    const { startedAt: _startedAt, ...ready } = record
    writeRecord(recordFile, ready)
    return { client }
  }
  client?.close()
  const derived = derivedFolder(folder, record.udid)
  const young = Date.now() - record.startedAt < startTimeout
  if (young && (await runsRunner(context, record.pid, derived))) {
    return { starting: startedBefore(context, record, folder, options) }
  }
  refuseOldCode(context, target)
  await stopOldRun(context, record.pid, derived)
  return {
    why: young
      ? 'the start before ended before the runner answered'
      : `the start before didn't answer in ${Math.round(startTimeout / 1000)} s`,
  }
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

/** The first note of a call that waits for the start of an earlier call. */
function waitNote(
  target: IosTarget,
  ms: number,
  limit: number,
): ProgressUpdate {
  return {
    progress: Math.max(ms, 1) / limit,
    message: `The iOS runner that an earlier call started still starts on ${target.name}: ${Math.round(ms / 1000)} s so far. loupe waits for it.`,
  }
}

/**
 * Waits until the runner of the start answers, and keeps its record. At
 * `startTimeout` it stops xcodebuild. At the call's `deadline` it gives
 * `timeout` and lets the start go on, with its record, for the next call.
 */
async function waitForStart(
  context: CommandContext,
  target: IosTarget,
  recordFile: string,
  starting: Starting,
  {
    startTimeout = START_TIMEOUT_MS,
    poll = POLL_MS,
    noteEvery = NOTE_EVERY_MS,
    deadline,
  }: RunnerOptions,
): Promise<RunnerClient> {
  const { record, logFile } = starting
  const giveUp = async () => {
    await starting.stop()
    rmSync(recordFile, { force: true })
  }
  const waited = Date.now()
  let noted = waited
  for (;;) {
    if (context.signal?.aborted) {
      await giveUp()
      throwIfCancelled(context.signal)
    }
    if (Date.now() - noted >= noteEvery) {
      noted = Date.now()
      context.progress?.(
        startNote(target, noted - record.startedAt, startTimeout),
      )
    }
    const ended = await starting.ended()
    if (ended !== undefined) {
      rmSync(recordFile, { force: true })
      throw new RunnerEndedEarly(
        `xcodebuild ended${ended} before the iOS runner answered on ${target.name}. Its log is ${logFile}.`,
      )
    }
    const client = await connectRunner(record.port, {
      token: record.token,
      timeout: poll,
    })
    if (client) {
      if (await answers(client)) {
        const { startedAt, ...ready } = record
        writeRecord(recordFile, ready)
        context.progress?.(
          startedNote(target, Date.now() - startedAt, startTimeout),
        )
        context.runnerStarted?.(Date.now() - waited)
        return client
      }
      client.close()
    }
    const ms = Date.now() - record.startedAt
    if (ms >= startTimeout) {
      await giveUp()
      throw new LoupeError(
        'timeout',
        `The iOS runner didn't answer on ${target.name} in ${Math.round(startTimeout / 1000)} s, so loupe stopped it. Its log is ${logFile}.`,
      )
    }
    if (deadline !== undefined && Date.now() >= deadline) {
      throw new LoupeError(
        'timeout',
        `The iOS runner still starts on ${target.name}: ${Math.round(ms / 1000)} s so far, and the timeout of this call ran out. The start goes on: call again, and loupe waits for the same runner. A first start can take minutes on a busy Mac. Its log is ${logFile}.`,
      )
    }
    await sleep(poll)
  }
}

async function start(
  context: CommandContext,
  target: IosTarget,
  folder: string,
  recordFile: string,
  options: RunnerOptions,
  why?: string,
): Promise<RunnerClient> {
  const { startTimeout = START_TIMEOUT_MS, root } = options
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
  const busy = busyNote(context)
  if (busy) {
    context.progress?.({
      progress: 1 / startTimeout,
      message: `${busy} So the start of the iOS runner on ${target.name} can take minutes.`,
    })
  }

  const startedAt = Date.now()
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

  const record = {
    udid: target.udid,
    port,
    token,
    pid: run.pid,
    version,
    startedAt,
  }
  writeRecord(recordFile, record)
  const xcodebuild = run
  return waitForStart(
    context,
    target,
    recordFile,
    {
      record,
      logFile,
      ended: async () => {
        const exit = xcodebuild.exitCode()
        return exit === undefined ? undefined : ` with ${exit ?? 'a signal'}`
      },
      stop: async () => xcodebuild.kill(),
    },
    options,
  )
}

/**
 * A connection to the XCTest runner of the simulator. The first call for a
 * simulator starts the runner with `xcodebuild test-without-building`,
 * which takes from 10 seconds to more than 5 minutes, and keeps a record of
 * it. The runner stays after the command, and each later call connects to
 * it through the record. It stops by itself after `IDLE_SECONDS` with no
 * request, and when the simulator stops. Close the client after the
 * command; the runner stays. A start that runs past the `deadline` of its
 * call goes on, and the next call waits for that start.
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
    target,
    readRecord(recordFile),
    folder,
    recordFile,
    options,
  )
  if (found.client) return found.client
  let why: string | undefined
  if (found.starting) {
    const { startTimeout = START_TIMEOUT_MS } = options
    context.progress?.(
      waitNote(
        target,
        Date.now() - found.starting.record.startedAt,
        startTimeout,
      ),
    )
    try {
      return await waitForStart(
        context,
        target,
        recordFile,
        found.starting,
        options,
      )
    } catch (error) {
      if (!(error instanceof RunnerEndedEarly)) throw error
      why = 'the start before ended before the runner answered'
    }
  } else {
    why = found.why
  }
  refuseOldCode(context, target)
  try {
    return await start(context, target, folder, recordFile, options, why)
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

export interface WithRunnerOptions extends RunnerOptions {
  /**
   * The timeout of the call in ms, when a new start of the runner counts
   * in it: the start waits this long at most, then goes on after the call.
   * Each request of `use` ends at the same time.
   */
  limit?: number
}

/**
 * The time in ms that is left of a call's `timeout` for its wait, after a
 * runner start of `startMs` in the same call: at least one more look.
 */
export function waitLeft(timeout: number, startMs: number): number {
  if (startMs <= 0) return timeout
  return Math.max(timeout - startMs, Math.min(LAST_LOOK_MS, timeout))
}

/** The error of a wait that a runner start made short, with that cause. */
function shortWait(
  error: LoupeError,
  startMs: number,
  limit: number,
): LoupeError {
  return new LoupeError(
    error.code,
    `${error.message} The iOS runner start took ${Math.round(startMs / 1000)} s of the ${Math.round(limit / 1000)} s timeout of this call. The runner runs now, so the next call has the whole timeout.`,
    { cause: error, transient: error.transient, stopped: error.stopped },
  )
}

/**
 * Runs `use` with a connection to the runner, and closes the connection.
 * `use` gets the time in ms that a new start of the runner took in this
 * call, 0 when it ran already. When the runner stops during a request, the
 * error names the likely cause and the runner's log.
 */
export async function withRunner<T>(
  context: CommandContext,
  target: IosTarget,
  use: (client: RunnerClient, startMs: number) => Promise<T>,
  { limit, ...options }: WithRunnerOptions = {},
): Promise<T> {
  let startMs = 0
  const deadline = limit === undefined ? undefined : Date.now() + limit
  const client = await ensureRunner(
    {
      ...context,
      runnerStarted: (ms) => {
        startMs += ms
        context.runnerStarted?.(ms)
      },
    },
    target,
    deadline === undefined ? options : { ...options, deadline },
  )
  const bounded = boundClient(client, {
    // The same last look that `waitLeft` gives the wait.
    deadline:
      deadline === undefined
        ? undefined
        : Math.max(deadline, Date.now() + LAST_LOOK_MS),
    limit,
  })
  try {
    return await use(bounded, startMs)
  } catch (error) {
    if (error instanceof RunnerStopped) {
      throw explainStop(context, target, error)
    }
    if (
      limit !== undefined &&
      startMs > limit / 2 &&
      error instanceof LoupeError &&
      (error.code === 'timeout' || error.code === 'not_idle')
    ) {
      throw shortWait(error, startMs, limit)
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

/** What loupe's runner of a simulator does now. */
export type RunnerState = 'none' | 'starting' | 'ready'

/**
 * The state of the runner of the simulator, from its record: `starting`
 * while a call started it and it didn't answer yet, `ready` when its port
 * takes a connection. It sends the runner no request, and changes nothing.
 */
export async function runnerState(
  context: CommandContext,
  udid: string,
): Promise<RunnerState> {
  const record = readRecord(
    path.join(stateFolder(context), `runner-${udid}.json`),
  )
  if (!record) return 'none'
  if (record.startedAt !== undefined) return 'starting'
  const client = await connectRunner(record.port, { token: record.token })
  client?.close()
  return client ? 'ready' : 'none'
}

/** How long `stopRunner` waits for xcodebuild to end by itself. */
const STOP_WAIT_MS = 10_000

export interface StopOptions {
  /** Milliseconds to wait for xcodebuild to end after the runner quits. Default: 10 000. */
  wait?: number
  /** Milliseconds between two looks at xcodebuild. Default: 500. */
  poll?: number
}

/**
 * Stops the runner of the simulator, when one runs or starts, and removes
 * its record. It returns when the xcodebuild of the runner is gone: one
 * that still runs can start the runner again, and boot a simulator that
 * the caller shuts down next. So it waits for xcodebuild to end after the
 * runner quits, and stops it when it stays.
 */
export async function stopRunner(
  context: CommandContext,
  target: IosTarget,
  { wait = STOP_WAIT_MS, poll = 500 }: StopOptions = {},
): Promise<boolean> {
  const folder = stateFolder(context)
  const recordFile = path.join(folder, `runner-${target.udid}.json`)
  const record = readRecord(recordFile)
  rmSync(recordFile, { force: true })
  if (!record) return false
  const client = await connectRunner(record.port, { token: record.token })
  if (!client) {
    if (record.startedAt === undefined) return false
    const derived = derivedFolder(folder, record.udid)
    const starts = await runsRunner(context, record.pid, derived)
    await stopOldRun(context, record.pid, derived)
    return starts
  }
  await client.request({ cmd: 'quit' }, { timeout: 5000 }).catch(() => {})
  client.close()
  const derived = derivedFolder(folder, record.udid)
  const until = Date.now() + wait
  while (
    Date.now() < until &&
    (await runsRunner(context, record.pid, derived))
  ) {
    await sleep(poll)
  }
  await stopOldRun(context, record.pid, derived)
  return true
}
