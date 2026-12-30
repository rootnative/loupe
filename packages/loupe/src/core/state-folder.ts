import { homedir } from 'node:os'
import path from 'node:path'
import { type CommandContext } from './context'

/**
 * Where loupe keeps what must stay between two calls: the record and the
 * log of each iOS runner, and the device uses of each MCP server. The
 * record of a runner has its token, so only the user can read the folder
 * and the file.
 */
export function stateFolder({
  env,
  hostPlatform,
}: Pick<CommandContext, 'env' | 'hostPlatform'>): string {
  if (env.LOUPE_STATE_DIR !== undefined) return env.LOUPE_STATE_DIR
  const home = env.HOME ?? homedir()
  if (hostPlatform === 'darwin') {
    return path.join(home, 'Library', 'Caches', 'loupe')
  }
  if (hostPlatform === 'win32') {
    return path.join(
      env.LOCALAPPDATA ?? path.join(home, 'AppData', 'Local'),
      'loupe',
    )
  }
  return path.join(env.XDG_CACHE_HOME ?? path.join(home, '.cache'), 'loupe')
}
