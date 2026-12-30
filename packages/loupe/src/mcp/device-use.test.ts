import {
  existsSync,
  mkdtempSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import { RECENT_USE_MS, trackDeviceUses } from './device-use'

const temp = mkdtempSync(path.join(tmpdir(), 'loupe-uses-'))
afterAll(() => rmSync(temp, { recursive: true, force: true }))

let folders = 0
const newFolder = (): string => path.join(temp, `state-${++folders}`)

const PHONE = { id: 'emulator-5554', name: 'emulator-5554' }
const SIMULATOR = {
  id: 'AAAAAAAA-0000-4000-8000-000000000001',
  name: 'iPhone 16 Pro',
}

/** Two servers on one state folder, with one clock. */
function twoServers(alive: (pid: number) => boolean = () => true) {
  const folder = newFolder()
  const clock = { now: 1_000_000 }
  const server = (pid: number) =>
    trackDeviceUses(folder, { pid, now: () => clock.now, isAlive: alive })
  return { folder, clock, first: server(101), second: server(202) }
}

describe('trackDeviceUses', () => {
  it('gives no warning to the only server on a device', () => {
    const { first, folder } = twoServers()

    expect(first.use(PHONE, 'tap')).toBeUndefined()
    expect(first.use(PHONE, 'check')).toBeUndefined()
    expect(readdirSync(folder)).toEqual(['use-emulator-5554-101.json'])
  })

  it('names the other server, the device, the command and the time', () => {
    const { first, second, clock } = twoServers()
    first.use(SIMULATOR, 'expo-open')
    clock.now += 12_000

    const warning = second.use(SIMULATOR, 'rotate')

    expect(warning).toContain(
      'Another loupe MCP server (process 101) used iPhone 16 Pro 12 s ago, for expo-open.',
    )
    expect(warning).toContain('Use another device')
  })

  it('warns the first server too, after the second one used the device', () => {
    const { first, second, clock } = twoServers()
    first.use(PHONE, 'tap')
    second.use(PHONE, 'theme')
    clock.now += 180_000

    expect(first.use(PHONE, 'check')).toContain(
      '(process 202) used emulator-5554 3 min ago, for theme.',
    )
  })

  it('names the newest use when more servers used the device', () => {
    const { first, second, folder, clock } = twoServers()
    first.use(PHONE, 'tap')
    clock.now += 5000
    second.use(PHONE, 'swipe')
    clock.now += 5000
    const third = trackDeviceUses(folder, {
      pid: 303,
      now: () => clock.now,
      isAlive: () => true,
    })

    expect(third.use(PHONE, 'ui')).toContain('(process 202)')
  })

  it('gives no warning for a use on another device', () => {
    const { first, second } = twoServers()
    first.use(PHONE, 'tap')

    expect(second.use(SIMULATOR, 'tap')).toBeUndefined()
  })

  it('gives no warning for a use that is older than the limit', () => {
    const { first, second, clock } = twoServers()
    first.use(PHONE, 'tap')
    clock.now += RECENT_USE_MS + 1

    expect(second.use(PHONE, 'tap')).toBeUndefined()

    clock.now -= 2
    expect(second.use(PHONE, 'tap')).toBeDefined()
  })

  it('gives no warning for a server that stopped, and removes its record', () => {
    const { first, second, folder } = twoServers((pid) => pid !== 101)
    first.use(PHONE, 'tap')

    expect(second.use(PHONE, 'tap')).toBeUndefined()
    expect(readdirSync(folder)).toEqual(['use-emulator-5554-202.json'])
  })

  it('keeps a serial with a host and a port out of the file name', () => {
    const { first, second, folder } = twoServers()
    const tcp = { id: '192.168.1.20:5555', name: '192.168.1.20:5555' }
    first.use(tcp, 'tap')

    expect(second.use(tcp, 'tap')).toContain('used 192.168.1.20:5555 0 s ago')
    expect(readdirSync(folder).some((name) => name.includes(':'))).toBe(false)
  })

  it('reads past a record that is no JSON, or that has other fields', () => {
    const { first, folder } = twoServers()
    first.use(PHONE, 'tap')
    writeFileSync(path.join(folder, 'use-emulator-5554-404.json'), 'not json')
    writeFileSync(path.join(folder, 'use-emulator-5554-505.json'), '{"pid":5}')

    expect(first.use(PHONE, 'tap')).toBeUndefined()
  })

  it('removes only its own records on release', () => {
    const { first, second, folder } = twoServers()
    first.use(PHONE, 'tap')
    first.use(SIMULATOR, 'tap')
    second.use(PHONE, 'tap')

    first.release()

    expect(readdirSync(folder)).toEqual(['use-emulator-5554-202.json'])
  })

  it('gives no warning and no error when it cannot write the folder', () => {
    const file = path.join(temp, 'a-file')
    writeFileSync(file, '')
    const uses = trackDeviceUses(path.join(file, 'state'), { pid: 101 })

    expect(uses.use(PHONE, 'tap')).toBeUndefined()
    expect(() => uses.release()).not.toThrow()
    expect(existsSync(path.join(file, 'state'))).toBe(false)
  })

  it('takes a process of this computer as running, and a free id as stopped', () => {
    const folder = newFolder()
    const other = trackDeviceUses(folder, { pid: process.ppid })
    other.use(PHONE, 'tap')
    const mine = trackDeviceUses(folder)

    expect(mine.use(PHONE, 'tap')).toContain(`(process ${process.ppid})`)

    // The largest id that a process can have is far below this one.
    const gone = trackDeviceUses(folder, { pid: 2 ** 30 })
    other.release()
    gone.use(PHONE, 'tap')
    expect(mine.use(PHONE, 'tap')).toBeUndefined()
  })
})
