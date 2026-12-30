import { existsSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { LoupeError } from './errors'

const HERE = path.dirname(fileURLToPath(import.meta.url))

/** What to do when loupe's own files aren't there. */
export const OWN_FILES_ADVICE =
  "The folder moved, a clean-up removed it (npx keeps loupe in npm's cache), or its disk didn't answer. Try once more. When it fails again, reconnect the MCP server, or run the CLI again."

/** The nearest folder from `from` up that holds a `package.json`. */
function search(
  from: string,
  exists: (file: string) => boolean,
): string | undefined {
  for (let dir = from; ; dir = path.dirname(dir)) {
    if (exists(path.join(dir, 'package.json'))) return dir
    if (path.dirname(dir) === dir) return undefined
  }
}

// Node has just read this file, so the folder is there now. A server runs
// for hours, and later its disk can fail to answer for a moment.
const own = search(HERE, existsSync)

/**
 * The folder of the loupe package: the nearest one above `from` with a
 * `package.json`. The code runs from `src` in tests and from `dist` in the
 * package, so a file of the package is found from here, not by a fixed
 * number of steps up. The folder of the code that runs is known from the
 * start.
 */
export function packageFolder(from = HERE, exists = existsSync): string {
  const dir = (from === HERE ? own : undefined) ?? search(from, exists)
  if (dir !== undefined) return dir
  throw new LoupeError(
    'tool_missing',
    `loupe can't find its package folder: no package.json is in ${from} or in a folder above it. ${OWN_FILES_ADVICE}`,
  )
}
