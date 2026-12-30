import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { fakeContext } from '../testing/fake-exec'
import { stateFolder } from './state-folder'

const folderOf = (
  env: Record<string, string>,
  hostPlatform: NodeJS.Platform,
): string =>
  stateFolder(fakeContext(() => undefined, env, hostPlatform).context)

describe('stateFolder', () => {
  it("is the user's cache folder on macOS", () => {
    expect(folderOf({ HOME: '/Users/me' }, 'darwin')).toBe(
      path.join('/Users/me', 'Library', 'Caches', 'loupe'),
    )
  })

  it('is the XDG cache folder on Linux, or .cache in the home folder', () => {
    expect(folderOf({ HOME: '/home/me' }, 'linux')).toBe(
      path.join('/home/me', '.cache', 'loupe'),
    )
    expect(
      folderOf({ HOME: '/home/me', XDG_CACHE_HOME: '/var/cache/me' }, 'linux'),
    ).toBe(path.join('/var/cache/me', 'loupe'))
  })

  it('is the local app data folder on Windows', () => {
    expect(folderOf({ HOME: '/me', LOCALAPPDATA: '/me/Local' }, 'win32')).toBe(
      path.join('/me/Local', 'loupe'),
    )
    expect(folderOf({ HOME: '/me' }, 'win32')).toBe(
      path.join('/me', 'AppData', 'Local', 'loupe'),
    )
  })

  it('is LOUPE_STATE_DIR on each system when it is set', () => {
    for (const system of ['darwin', 'linux', 'win32'] as const) {
      expect(
        folderOf({ HOME: '/me', LOUPE_STATE_DIR: '/tmp/state' }, system),
      ).toBe('/tmp/state')
    }
  })
})
