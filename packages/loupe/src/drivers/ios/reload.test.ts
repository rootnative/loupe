import { describe, expect, it } from 'vitest'
import { LoupeError } from '../../core/errors'
import { encodePng } from '../../core/png'
import {
  type FakeCall,
  type FakeRun,
  fakeContext,
} from '../../testing/fake-exec'
import { recordedIosText } from '../../testing/fixtures'
import { type IosTarget } from '../select'
import { reloadIos } from './reload'
import { type RunnerClient, type RunnerRequest } from './runner-client'

const TARGET: IosTarget = {
  udid: 'AAAAAAAA-0000-4000-8000-000000000001',
  name: 'iPhone 16 Pro',
  os: 'iOS 18.6',
}
const APP = 'com.probeappcli'
const SPRINGBOARD = 'com.apple.springboard'
const BUNDLE = '/Sims/data/Containers/Bundle/Application/ABC/ProbeAppCli.app'
const FRAME = { x: 0, y: 0, width: 402, height: 874 }
const NO_ALERT = { type: 'application', frame: FRAME, children: [] }
const TIMEOUT = 2000

/** The probe app on /centred/defect, as round 11 recorded it (job `intel`). */
const APP_TREE = () =>
  (
    JSON.parse(
      recordedIosText('intel/b/screens/centred-defect/portrait.tree.json'),
    ) as { tree: unknown }
  ).tree

const shot = () => ({
  png: encodePng({
    width: 2,
    height: 2,
    data: new Uint8Array(16).fill(255),
  }).toString('base64'),
})

/**
 * A simulator with the app: in front at the start when `running`, gone
 * after `simctl terminate`, and in front again after `simctl openurl` or
 * `simctl launch`. `exec` answers the other tools; `plutil` gives the
 * app's URL types.
 */
function simulator({
  running = true,
  urlTypes = '[{"CFBundleURLSchemes":["loupeprobe"]}]' as string | null,
  installed = true,
} = {}) {
  let inFront = running
  const requests: RunnerRequest[] = []
  const runner: RunnerClient = {
    request: async (message) => {
      requests.push(message)
      switch (message.cmd) {
        case 'display':
          if (message.app === SPRINGBOARD) {
            return { ok: true, home: false, orientation: 'portrait', scale: 3 }
          }
          return inFront
            ? {
                ok: true,
                orientation: 'portrait',
                state: 'runningForeground',
                frame: FRAME,
                scale: 3,
              }
            : {
                ok: true,
                orientation: 'portrait',
                state: 'notRunning',
                scale: 3,
              }
        case 'state':
          return {
            ok: true,
            state: inFront ? 'runningForeground' : 'notRunning',
          }
        case 'tree':
          return {
            ok: true,
            tree: message.app === SPRINGBOARD ? NO_ALERT : APP_TREE(),
          }
        case 'screenshot':
          return { ok: true, ...shot() }
        default:
          return { ok: true }
      }
    },
    close: () => undefined,
  }
  const { context, calls } = fakeContext((call: FakeCall): FakeRun => {
    const line = [call.file, ...call.args].join(' ')
    if (line.includes('get_app_container')) {
      return installed
        ? { stdout: `${BUNDLE}\n` }
        : { code: 2, stderr: 'No such app.' }
    }
    if (call.file === 'plutil') {
      return urlTypes === null
        ? { code: 1, stderr: 'No value at that key path.' }
        : { stdout: urlTypes }
    }
    if (line.includes('simctl terminate')) {
      const ran = inFront
      inFront = false
      return ran ? {} : { code: 3, stderr: 'found nothing to terminate' }
    }
    if (line.includes('simctl openurl') || line.includes('simctl launch')) {
      inFront = true
      return {}
    }
    return {}
  })
  return { context, calls, requests, runner }
}

const lineOf = (call: FakeCall) => [call.file, ...call.args].join(' ')

describe('reloadIos', () => {
  it("terminates the app and opens the probe's route with the scheme of its Info.plist", async () => {
    const { context, calls, runner } = simulator()

    const reloaded = await reloadIos(context, runner, TARGET, {
      app: APP,
      timeout: TIMEOUT,
    })

    expect(reloaded).toMatchObject({
      app: APP,
      link: 'loupeprobe://centred/defect',
      route: '/centred/defect',
      probe: true,
      warnings: [],
    })
    expect(calls.map(lineOf)).toEqual([
      `xcrun simctl get_app_container ${TARGET.udid} ${APP}`,
      `plutil -extract CFBundleURLTypes json -o - ${BUNDLE}/Info.plist`,
      `xcrun simctl terminate ${TARGET.udid} ${APP}`,
      `xcrun simctl openurl ${TARGET.udid} loupeprobe://centred/defect`,
    ])
  })

  it('launches the app from its icon when it was not running', async () => {
    const { context, calls, runner } = simulator({ running: false })

    const reloaded = await reloadIos(context, runner, TARGET, {
      app: APP,
      timeout: TIMEOUT,
    })

    expect(reloaded.link).toBeUndefined()
    expect(reloaded.route).toBe('/centred/defect')
    expect(calls.map(lineOf)).toContain(
      `xcrun simctl launch ${TARGET.udid} ${APP}`,
    )
    expect(calls.some((call) => call.file === 'plutil')).toBe(false)
  })

  it("gives simctl launch the reload's timeout, not the default of a tool", async () => {
    const { context, calls, runner } = simulator({ running: false })

    await reloadIos(context, runner, TARGET, { app: APP, timeout: TIMEOUT })

    const launch = calls.find((call) => lineOf(call).includes('simctl launch'))
    expect(launch?.options).toEqual({ timeout: TIMEOUT })
  })

  it('names the app when simctl launch runs out of time', async () => {
    const { context, runner } = simulator({ running: false })
    const exec = context.exec
    context.exec = async (file, args, options) => {
      if (args.includes('launch')) {
        throw new LoupeError(
          'timeout',
          "xcrun didn't finish in 2 s, so loupe stopped it.",
        )
      }
      return exec(file, args, options)
    }

    await expect(
      reloadIos(context, runner, TARGET, { app: APP, timeout: TIMEOUT }),
    ).rejects.toMatchObject({
      code: 'timeout',
      message: `simctl didn't start ${APP} on ${TARGET.name} in 2 s. The Mac can be busy: try again, or give a longer timeout.`,
    })
  })

  it('launches the app with a warning when it has no URL types', async () => {
    const { context, calls, runner } = simulator({ urlTypes: null })

    const reloaded = await reloadIos(context, runner, TARGET, {
      app: APP,
      timeout: TIMEOUT,
    })

    expect(reloaded.link).toBeUndefined()
    expect(reloaded.warnings).toEqual([
      expect.stringContaining('has no link scheme'),
    ])
    expect(calls.map(lineOf)).toContain(
      `xcrun simctl launch ${TARGET.udid} ${APP}`,
    )
  })

  it('gives no_handler for an app that is not installed', async () => {
    const { context, runner } = simulator({ installed: false })

    await expect(
      reloadIos(context, runner, TARGET, { app: APP, timeout: TIMEOUT }),
    ).rejects.toMatchObject({ code: 'no_handler' })
  })
})
