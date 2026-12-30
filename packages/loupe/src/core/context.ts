import { availableParallelism, loadavg } from 'node:os'
import { LoupeError } from './errors'
import {
  type Exec,
  nodeExec,
  nodeSpawnDetached,
  type SpawnDetached,
} from './exec'

/** How busy this computer is. */
export interface HostLoad {
  /** The load average of the last minute. */
  average: number
  /** The number of CPUs that can run at the same time. */
  cpus: number
}

/** The time of a tap, as `Date.now()` gives it, by device and process. */
export type WaitTaps = Map<string, number>

/** The device that a command works on. */
export interface UsedDevice {
  /** The serial of an Android device, or the UDID of a simulator. */
  id: string
  /** What a message calls it. */
  name: string
}

/** How far a long command is. `progress` grows with each update. */
export interface ProgressUpdate {
  progress: number
  total?: number
  message?: string
}

/**
 * Everything a command takes from the machine it runs on. A test passes a
 * fake context that replays recorded tool output.
 */
export interface CommandContext {
  exec: Exec
  /** Starts a tool that stays after the command: the iOS runner. */
  spawnDetached: SpawnDetached
  env: Readonly<Record<string, string | undefined>>
  /**
   * HTTP to a server on this machine, such as Metro. `createContext` gives
   * `localFetch`, which refuses every other host.
   */
  fetch: typeof fetch
  /** The system of this machine, as `process.platform` gives it. */
  hostPlatform: NodeJS.Platform
  /**
   * Aborts when the caller cancels the call: Ctrl-C in the CLI, or a
   * cancel from the MCP client. A long command stops at its next safe
   * point; a tool that runs isn't stopped.
   */
  signal?: AbortSignal
  /** Takes the progress of a long command, for the caller to show. */
  progress?: (update: ProgressUpdate) => void
  /**
   * Takes the time that a new iOS runner took to start. `runCommand` gives
   * it in the result, because the command's own times leave it out.
   */
  runnerStarted?: (ms: number) => void
  /**
   * The load of this computer now. An error names a busy computer, because
   * it makes each device and tool slow. None: loupe doesn't name it.
   */
  hostLoad?: () => HostLoad
  /**
   * A warning when loupe's code on disk changed after this process started,
   * so the call runs the old code: the MCP server sets it. A new iOS runner
   * doesn't start from old code. None: the code on disk runs.
   */
  codeChanged?: () => string | undefined
  /**
   * When loupe last tapped Wait in an "isn't responding" dialog, for each
   * Android device and process. The MCP server keeps it between two calls,
   * so `dismiss` sees that a dialog shows again. None: `dismiss` sees that
   * only in one call.
   */
  waitTaps?: WaitTaps
  /**
   * The port of adb's server for this call, from the `adbPort` input. None:
   * adb takes the port in `ANDROID_ADB_SERVER_PORT`, or 5037.
   */
  adbPort?: number
  /**
   * Takes the device that a command picked. The MCP server records it, to
   * say when another server uses the same device. None: no record.
   */
  deviceUsed?: (device: UsedDevice) => void
}

/** A load average of this many for each CPU makes a computer busy. */
const BUSY_PER_CPU = 2

/** A sentence that names a busy computer, or undefined for a calm one. */
export function busyNote(context: CommandContext): string | undefined {
  const load = context.hostLoad?.()
  if (!load || load.cpus <= 0 || load.average < BUSY_PER_CPU * load.cpus) {
    return undefined
  }
  return `The load average of this computer is ${Math.round(load.average)}, with ${load.cpus} CPUs. A busy computer makes the devices, the iOS runner and Metro slow.`
}

const LOOPBACK = new Set(['127.0.0.1', 'localhost', '[::1]'])

/**
 * `fetch` for this machine only: loupe makes no call over the network, and
 * the README says so.
 */
export const localFetch: typeof fetch = async (input, init) => {
  const url = new URL(input instanceof Request ? input.url : input)
  if (!LOOPBACK.has(url.hostname)) {
    throw new LoupeError(
      'internal',
      `loupe calls only servers on this machine, not ${url.host}.`,
    )
  }
  return fetch(input, init)
}

/**
 * The real context: child processes, the environment of this process, and
 * HTTP to this machine.
 */
export function createContext(): CommandContext {
  return {
    exec: nodeExec,
    spawnDetached: nodeSpawnDetached,
    env: process.env,
    fetch: localFetch,
    hostPlatform: process.platform,
    hostLoad: () => ({
      average: loadavg()[0] ?? 0,
      cpus: availableParallelism(),
    }),
    waitTaps: new Map(),
  }
}
