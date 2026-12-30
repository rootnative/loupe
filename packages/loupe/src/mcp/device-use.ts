import {
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import path from 'node:path'
import { type UsedDevice } from '../core/context'

/** A use this long ago doesn't count: the other agent can be done. */
export const RECENT_USE_MS = 10 * 60_000

/** What a server writes about its last call on a device. */
interface UseRecord {
  pid: number
  /** The time of the call, in ms since the epoch. */
  last: number
  command: string
}

export interface DeviceUses {
  /**
   * Records that this server uses the device for `command`, and gives a
   * warning when another server that still runs used it a short time ago.
   * A record that it can't read or write gives no warning, never an error.
   */
  use(device: UsedDevice, command: string): string | undefined
  /** Removes the records of this server. */
  release(): void
}

export interface DeviceUseOptions {
  pid?: number
  now?: () => number
  /** True when a process with this id runs. */
  isAlive?: (pid: number) => boolean
}

function runs(pid: number): boolean {
  try {
    process.kill(pid, 0)
    return true
  } catch (error) {
    // The process of another user is there, but takes no signal from this one.
    return (error as NodeJS.ErrnoException).code === 'EPERM'
  }
}

/** A serial can hold a host and a port, and a file name can't hold a colon. */
const fileIdOf = (id: string): string => encodeURIComponent(id)

function readUse(file: string): UseRecord | undefined {
  try {
    const { pid, last, command } = JSON.parse(
      readFileSync(file, 'utf8'),
    ) as Partial<UseRecord>
    return typeof pid === 'number' &&
      typeof last === 'number' &&
      typeof command === 'string'
      ? { pid, last, command }
      : undefined
  } catch {
    return undefined
  }
}

function ago(ms: number): string {
  const seconds = Math.max(0, Math.round(ms / 1000))
  return seconds < 120 ? `${seconds} s` : `${Math.round(seconds / 60)} min`
}

/**
 * The record of which MCP server uses which device, in `folder`: one small
 * file for each server and device. Only a server has a record. A call of
 * the CLI is a new process each time, so loupe can't tell two agents on the
 * CLI apart.
 */
export function trackDeviceUses(
  folder: string,
  {
    pid: own = process.pid,
    now = Date.now,
    isAlive = runs,
  }: DeviceUseOptions = {},
): DeviceUses {
  const written = new Set<string>()

  /** The newest use of the device by another server that still runs. */
  function otherUse(device: UsedDevice): UseRecord | undefined {
    const start = `use-${fileIdOf(device.id)}-`
    let newest: UseRecord | undefined
    for (const name of readdirSync(folder)) {
      if (!name.startsWith(start) || !name.endsWith('.json')) continue
      const file = path.join(folder, name)
      const use = readUse(file)
      if (!use || use.pid === own) continue
      if (!isAlive(use.pid)) {
        rmSync(file, { force: true })
        continue
      }
      if (now() - use.last > RECENT_USE_MS) continue
      if (!newest || use.last > newest.last) newest = use
    }
    return newest
  }

  return {
    use(device, command) {
      try {
        mkdirSync(folder, { recursive: true, mode: 0o700 })
        const other = otherUse(device)
        const file = path.join(folder, `use-${fileIdOf(device.id)}-${own}.json`)
        const record: UseRecord = { pid: own, last: now(), command }
        writeFileSync(file, `${JSON.stringify(record)}\n`, { mode: 0o600 })
        written.add(file)
        if (!other) return undefined
        return `Another loupe MCP server (process ${other.pid}) used ${device.name} ${ago(now() - other.last)} ago, for ${other.command}. Two agents on one device change each other's screen: the app in front, the orientation, the theme and RTL. So a result of this call can show the screen of the other agent. Use another device, or wait until the other agent is done.`
      } catch {
        return undefined
      }
    },
    release() {
      for (const file of written) rmSync(file, { force: true })
      written.clear()
    },
  }
}
