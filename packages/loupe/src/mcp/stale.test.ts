import {
  mkdirSync,
  mkdtempSync,
  rmSync,
  utimesSync,
  writeFileSync,
} from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import {
  type CodeState,
  codeFolder,
  LOOK_EVERY_MS,
  readCodeState,
  watchCode,
} from './stale'

const folders: string[] = []

afterEach(() => {
  for (const folder of folders.splice(0)) {
    rmSync(folder, { recursive: true, force: true })
  }
})

/** A package folder with a `package.json` and a code folder `src`. */
function tempPackage(version = '0.0.0-alpha.8'): string {
  const root = mkdtempSync(path.join(os.tmpdir(), 'loupe-stale-'))
  folders.push(root)
  writeFileSync(path.join(root, 'package.json'), JSON.stringify({ version }))
  mkdirSync(path.join(root, 'src', 'core'), { recursive: true })
  return root
}

function touch(file: string, seconds: number): void {
  writeFileSync(file, '')
  utimesSync(file, seconds, seconds)
}

describe('readCodeState', () => {
  it('gives the version and the newest change of a code file, not of a test', () => {
    const root = tempPackage()
    const src = path.join(root, 'src')
    touch(path.join(src, 'bin.ts'), 1_000)
    touch(path.join(src, 'core', 'check.ts'), 2_000)
    touch(path.join(src, 'core', 'check.test.ts'), 3_000)

    expect(readCodeState(root, src)).toEqual({
      version: '0.0.0-alpha.8',
      newest: 2_000_000,
    })
  })
})

describe('codeFolder', () => {
  it('gives the top folder of the package that holds the code', () => {
    const root = tempPackage()

    expect(codeFolder(path.join(root, 'src', 'core'))).toBe(
      path.join(root, 'src'),
    )
  })
})

describe('watchCode', () => {
  function clock() {
    let time = 0
    return {
      now: () => time,
      wait: (ms: number) => {
        time += ms
      },
    }
  }

  it('gives no warning before the code changes, or before a minute', () => {
    const state: CodeState = { version: 'a.7', newest: 1 }
    const { now, wait } = clock()
    const stale = watchCode(() => ({ ...state }), now)

    wait(LOOK_EVERY_MS)
    expect(stale()).toBeUndefined()
    state.newest = 2
    wait(LOOK_EVERY_MS - 1)
    expect(stale()).toBeUndefined()
    wait(1)
    expect(stale()).toMatch(
      /^loupe's code on disk changed after this MCP server started/,
    )
  })

  it('names both versions when the version changed, and keeps the warning', () => {
    const state: CodeState = { version: '0.0.0-alpha.6', newest: 1 }
    const { now, wait } = clock()
    const stale = watchCode(() => ({ ...state }), now)

    state.version = '0.0.0-alpha.7'
    wait(LOOK_EVERY_MS)
    const warning =
      'This loupe MCP server started with 0.0.0-alpha.6, and loupe on disk is now 0.0.0-alpha.7: each call still runs 0.0.0-alpha.6. Reconnect the MCP server to run the new code. The CLI runs it now.'
    expect(stale()).toBe(warning)
    state.version = '0.0.0-alpha.6'
    expect(stale()).toBe(warning)
  })

  it('gives no warning when a read fails', () => {
    let fail = false
    const { now, wait } = clock()
    const stale = watchCode(() => {
      if (fail) throw new Error('the volume is gone')
      return { version: 'a.7', newest: 1 }
    }, now)

    fail = true
    wait(LOOK_EVERY_MS)
    expect(stale()).toBeUndefined()
  })
})
