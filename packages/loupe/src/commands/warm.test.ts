import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { type CommandContext } from '../core/context'
import { runCommand } from '../core/run-command'
import { byCommand, fakeContext } from '../testing/fake-exec'
import { type FakeRoute, fakeFetch, refused } from '../testing/fake-fetch'
import { recorded } from '../testing/fixtures'
import { BUNDLE, BUNDLE_PATH, metroRoutes } from '../testing/metro'
import { registry } from './index'

const cli = (file: string): string =>
  readFileSync(
    new URL(`../../fixtures/cli/metro/${file}`, import.meta.url),
    'utf8',
  )

/**
 * Round 12's Metro of the React Native CLI fixture: its status, and its
 * answer to Expo Go's manifest request, a page (the recorder kept the
 * status line, the headers, a blank line, then the body).
 */
function cliMetro(bundles: Record<string, FakeRoute> = {}) {
  const answer = cli('manifest-request.txt')
  const body = answer.slice(answer.indexOf('\n\n') + 2)
  return {
    '/status': { body: cli('status.txt') },
    '/': { body, headers: { 'content-type': 'text/html' } },
    '/index.bundle': { body: BUNDLE },
    ...bundles,
  }
}

function contextWith(
  routes: Record<string, FakeRoute>,
  devices: Record<string, ReturnType<typeof recorded>> = {},
): {
  context: CommandContext
  requests: ReturnType<typeof fakeFetch>['requests']
} {
  const { fetch, requests } = fakeFetch(routes)
  const { context } = fakeContext(byCommand(devices))
  return { context: { ...context, fetch }, requests }
}

const SHA = createHash('sha256').update(BUNDLE).digest('hex')

describe('warm', () => {
  it.each(['android', 'ios'] as const)(
    'warms the launch bundle of an Expo manifest for %s',
    async (platform) => {
      const { context, requests } = contextWith(metroRoutes())

      const result = await runCommand(registry, 'warm', { platform }, context)

      expect(result).toMatchObject({
        ok: true,
        data: {
          platform,
          expo: true,
          app: { name: 'Probe app', sdkVersion: '58.0.0' },
          bundle: { bytes: BUNDLE.length, sha256: SHA },
        },
      })
      expect(
        requests.find((request) => new URL(request.url).pathname === '/')
          ?.headers['expo-platform'],
      ).toBe(platform)
      expect(
        requests.some((request) => request.url.includes(BUNDLE_PATH)),
      ).toBe(true)
    },
  )

  it('warms index.bundle of the platform when Metro gives no Expo manifest', async () => {
    const { context } = contextWith(cliMetro())

    const result = await runCommand(
      registry,
      'warm',
      { platform: 'ios' },
      context,
    )

    expect(result).toMatchObject({
      ok: true,
      data: {
        server: 'http://127.0.0.1:8081',
        platform: 'ios',
        expo: false,
        bundle: {
          path: '/index.bundle?platform=ios&dev=true&minify=false',
          bytes: BUNDLE.length,
          sha256: SHA,
        },
      },
    })
    expect(result).not.toHaveProperty('data.app')
  })

  it('warms the entry that the input gives', async () => {
    const { context } = contextWith(
      cliMetro({ '/src/main.bundle': { body: 'main' } }),
    )

    const result = await runCommand(
      registry,
      'warm',
      { platform: 'android', entry: 'src/main' },
      context,
    )

    expect(result).toMatchObject({
      ok: true,
      data: {
        bundle: {
          path: '/src/main.bundle?platform=android&dev=true&minify=false',
          bytes: 4,
        },
      },
    })
  })

  it('takes the platform of the only device', async () => {
    const { context } = contextWith(cliMetro(), {
      'adb devices -l': recorded('api-36/host/adb-devices-l.txt'),
      'adb -s emulator-5554 shell getprop': recorded(
        'api-36/device/getprop.txt',
      ),
    })

    const used: string[] = []

    const result = await runCommand(
      registry,
      'warm',
      {},
      { ...context, deviceUsed: ({ id }) => used.push(id) },
    )

    expect(result).toMatchObject({
      ok: true,
      data: {
        platform: 'android',
        bundle: { path: expect.stringContaining('platform=android') },
      },
    })
    // It reads the platform of the device and asks Metro: no use of the device.
    expect(used).toEqual([])
  })

  it('names both start commands when nothing answers', async () => {
    const { context } = contextWith({ '/status': refused() })

    const result = await runCommand(
      registry,
      'warm',
      { platform: 'android', timeout: 1000 },
      context,
    )

    expect(result).toMatchObject({
      ok: false,
      error: {
        code: 'no_server',
        message: expect.stringContaining('npx react-native start'),
      },
    })
  })
})
