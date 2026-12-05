import { readdirSync, readFileSync, statSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { packageFolder } from '../core/package-folder'

/** How often a server looks at its code on disk, in ms. */
export const LOOK_EVERY_MS = 60_000

/** What tells one copy of loupe's code on disk from another. */
export interface CodeState {
  /** The version in `package.json`. */
  version: string
  /** The newest change of a code file, in ms since the epoch. */
  newest: number
}

/**
 * The folder of the code that runs: `src` when loupe runs from its source,
 * `dist` in the package.
 */
export function codeFolder(
  here = path.dirname(fileURLToPath(import.meta.url)),
): string {
  const root = packageFolder(here)
  const [top] = path.relative(root, here).split(path.sep)
  return top ? path.join(root, top) : here
}

/** The state of the code in `codeDir`, of the package in `packageDir`. */
export function readCodeState(packageDir: string, codeDir: string): CodeState {
  const pkg = JSON.parse(
    readFileSync(path.join(packageDir, 'package.json'), 'utf8'),
  ) as { version?: unknown }
  let newest = 0
  for (const entry of readdirSync(codeDir, {
    withFileTypes: true,
    recursive: true,
  })) {
    if (!entry.isFile() || entry.name.includes('.test.')) continue
    const { mtimeMs } = statSync(path.join(entry.parentPath, entry.name))
    newest = Math.max(newest, mtimeMs)
  }
  return { version: String(pkg.version), newest }
}

/**
 * A check that gives a warning when loupe's code on disk changed after the
 * server started. Node loads the code once, so each call still runs the code
 * of the start: from the source, after a pull or an edit; from npm, after an
 * update. It reads the disk at most once in `LOOK_EVERY_MS`, and a read that
 * fails gives no warning.
 */
export function watchCode(
  read: () => CodeState,
  now: () => number = Date.now,
): () => string | undefined {
  const start = read()
  let looked = now()
  let warning: string | undefined
  return () => {
    if (warning || now() - looked < LOOK_EVERY_MS) return warning
    looked = now()
    let current: CodeState
    try {
      current = read()
    } catch {
      return undefined
    }
    const advice =
      'Reconnect the MCP server to run the new code. The CLI runs it now.'
    if (current.version !== start.version) {
      warning = `This loupe MCP server started with ${start.version}, and loupe on disk is now ${current.version}: each call still runs ${start.version}. ${advice}`
    } else if (current.newest > start.newest) {
      warning = `loupe's code on disk changed after this MCP server started, and each call still runs the code of its start. ${advice}`
    }
    return warning
  }
}
