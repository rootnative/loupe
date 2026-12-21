import { describe, expect, it } from 'vitest'
import { byCommand, type FakeRun, fakeContext } from '../../testing/fake-exec'
import { recorded } from '../../testing/fixtures'
import { selectAndroidDevice } from './devices'
import { localPortOf, openUrlAndroid } from './open-url'

const ADB = 'adb -s emulator-5554'
const VIEW = `${ADB} shell am start -W -a android.intent.action.VIEW -d`
const SENDER = '--es com.android.browser.application_id loupe'
const CHROME = `${ADB} shell dumpsys package com.android.chrome`

/**
 * The version line of `dumpsys package` for the Chrome of each image, as
 * recorder round 13 read it. No round kept the whole dump.
 */
function chromeVersion(level: number): FakeRun {
  const version = level === 30 ? '83.0.4103.106' : '133.0.6943.137'
  return {
    stdout: `Packages:\n  Package [com.android.chrome]\n    versionName=${version}\n`,
  }
}

function emulator(level: number, runs: Readonly<Record<string, FakeRun>>) {
  const api = `api-${level}`
  const { context, calls } = fakeContext(
    byCommand({
      'adb devices -l': recorded(`${api}/host/adb-devices-l.txt`),
      [`${ADB} shell getprop`]: recorded(`${api}/device/getprop.txt`),
      ...runs,
    }),
  )
  return { calls, target: () => selectAndroidDevice(context) }
}

describe('openUrlAndroid', () => {
  it.each([30, 36])(
    'opens a web page and gives the activity, on API %i',
    async (level) => {
      const { target } = emulator(level, {
        [`${VIEW} 'https://example.com' ${SENDER}`]: recorded(
          `api-${level}/extra/am-start-https.txt`,
        ),
        [CHROME]: chromeVersion(level),
      })

      expect(
        await openUrlAndroid(await target(), 'https://example.com'),
      ).toEqual({
        url: 'https://example.com',
        activity:
          'com.android.chrome/org.chromium.chrome.browser.firstrun.FirstRunActivity',
        launchState: level === 30 ? 'cold' : 'warm',
        totalTime: level === 30 ? 669 : 740,
        warnings: [
          ...(level === 30
            ? [expect.stringContaining('needs Chrome 85 or later')]
            : []),
          expect.stringContaining('Chrome shows its first-run screens'),
        ],
      })
    },
  )

  // API 30 exits with 0 here and API 36 with 1: only the text tells.
  it.each([30, 36])(
    'gives no_handler when no app opens the link, on API %i',
    async (level) => {
      const { target } = emulator(level, {
        [`${VIEW} 'loupe-fixture://nothing'`]: recorded(
          `api-${level}/extra/am-start-no-handler.txt`,
        ),
      })

      await expect(
        openUrlAndroid(await target(), 'loupe-fixture://nothing'),
      ).rejects.toMatchObject({
        code: 'no_handler',
        message: 'No app on emulator-5554 opens loupe-fixture://nothing.',
      })
    },
  )

  it('gives device_unavailable, not no_handler, while the user still starts', async () => {
    const { target } = emulator(36, {
      [`${VIEW} 'exp://127.0.0.1:8081' -p host.exp.exponent`]: recorded(
        'api-36/extra/am-start-no-handler.txt',
      ),
      [`${ADB} shell am get-started-user-state 0`]: { stdout: 'BOOTING\n' },
    })

    await expect(
      openUrlAndroid(
        await target(),
        'exp://127.0.0.1:8081',
        'host.exp.exponent',
      ),
    ).rejects.toMatchObject({
      code: 'device_unavailable',
      message:
        'emulator-5554 has booted, but its user is BOOTING, not RUNNING_UNLOCKED. Until then, Android opens only a few system apps. Wait until the start ends, or unlock the device once, then try again.',
    })
  })

  it('gives no_handler when the user runs', async () => {
    const { target } = emulator(36, {
      [`${VIEW} 'loupe-fixture://nothing'`]: recorded(
        'api-36/extra/am-start-no-handler.txt',
      ),
      [`${ADB} shell am get-started-user-state 0`]: {
        stdout: 'RUNNING_UNLOCKED\n',
      },
    })

    await expect(
      openUrlAndroid(await target(), 'loupe-fixture://nothing'),
    ).rejects.toMatchObject({ code: 'no_handler' })
  })

  it('opens the link only in the app, and quotes the link', async () => {
    const url = 'exp://192.168.1.5:8081/--/settings?tab=a&b=1'
    const { calls, target } = emulator(36, {
      [`${VIEW} '${url}' -p host.exp.exponent`]: recorded(
        'api-36/extra/am-start-https.txt',
      ),
    })

    await openUrlAndroid(await target(), url, 'host.exp.exponent')

    expect(calls.at(-1)?.args.slice(-3)).toEqual([
      `'${url}'`,
      '-p',
      'host.exp.exponent',
    ])
  })

  it('names the app when it does not open the link', async () => {
    const { target } = emulator(36, {
      [`${VIEW} 'https://example.com' ${SENDER} -p com.example.app`]: recorded(
        'api-36/extra/am-start-no-handler.txt',
      ),
    })

    await expect(
      openUrlAndroid(await target(), 'https://example.com', 'com.example.app'),
    ).rejects.toMatchObject({
      code: 'no_handler',
      message:
        "com.example.app doesn't open https://example.com on emulator-5554.",
    })
  })

  it('gives the error line of another failure', async () => {
    const { target } = emulator(36, {
      [`${VIEW} 'https://example.com' ${SENDER}`]: {
        code: 1,
        stdout: 'Starting: Intent { }\nError: Activity class does not exist.\n',
      },
    })

    await expect(
      openUrlAndroid(await target(), 'https://example.com'),
    ).rejects.toMatchObject({
      code: 'tool_failed',
      message:
        'am start failed on emulator-5554: Activity class does not exist.',
    })
  })

  it('gives the status and the output when am start gives no "Status: ok"', async () => {
    // A busy API 34 emulator, 2026-12-06: am start printed this line
    // and no status, and loupe said only "with exit code 0".
    const { target } = emulator(36, {
      [`${VIEW} 'https://example.com' ${SENDER}`]: {
        stdout:
          'Starting: Intent { act=android.intent.action.VIEW dat=https://example.com/... }\nWarning: Activity not started, intent has been delivered to currently running top-most instance.\n',
      },
    })

    await expect(
      openUrlAndroid(await target(), 'https://example.com'),
    ).rejects.toMatchObject({
      code: 'tool_failed',
      message:
        'am start failed on emulator-5554: it gave no status with exit code 0, and printed "Warning: Activity not started, intent has been delivered to currently running top-most instance.".',
    })
  })

  it('says that am start printed nothing', async () => {
    const { target } = emulator(36, {
      [`${VIEW} 'https://example.com' ${SENDER}`]: { code: 255 },
    })

    await expect(
      openUrlAndroid(await target(), 'https://example.com'),
    ).rejects.toMatchObject({
      message:
        'am start failed on emulator-5554: it gave no status with exit code 255, and printed nothing.',
    })
  })

  it('takes "Status: timeout" as a late start, with a warning', async () => {
    // Modelled on what am start prints after Android's wait ran out; no
    // device recorded it.
    const { target } = emulator(36, {
      [`${VIEW} 'myapp://home' -p com.example.app`]: {
        stdout: [
          'Starting: Intent { act=android.intent.action.VIEW dat=myapp://home/... pkg=com.example.app }',
          'Status: timeout',
          'LaunchState: UNKNOWN (0)',
          'Activity: com.example.app/.MainActivity',
          'WaitTime: 10013',
          'Complete',
          '',
        ].join('\n'),
      },
    })

    expect(
      await openUrlAndroid(await target(), 'myapp://home', 'com.example.app'),
    ).toEqual({
      url: 'myapp://home',
      activity: 'com.example.app/.MainActivity',
      launchState: undefined,
      totalTime: undefined,
      reversed: undefined,
      warnings: [
        `Android's wait for com.example.app/.MainActivity ran out before its start ended (am start gave "Status: timeout"), so a busy device can show it later. Wait for an element of it before a check.`,
      ],
    })
  })

  it('needs the app on a real device', async () => {
    const { context, calls } = fakeContext(
      byCommand({
        'adb devices -l': {
          stdout:
            'List of devices attached\nPHONE123               device product:phone model:Phone_Model device:phone transport_id:4\n\n',
        },
        'adb -s PHONE123 shell getprop': {
          stdout: '[ro.build.version.sdk]: [35]\n[sys.boot_completed]: [1]\n',
        },
      }),
    )

    await expect(
      openUrlAndroid(await selectAndroidDevice(context), 'https://example.com'),
    ).rejects.toMatchObject({ code: 'invalid_input' })
    expect(calls.some((call) => call.args.includes('am'))).toBe(false)
  })
})

describe('openUrlAndroid of a web page on the computer', () => {
  it('gives the port to the device first, then opens the link', async () => {
    const url = 'http://localhost:8081/inset/defect'
    const { target, calls } = emulator(36, {
      [`${ADB} reverse tcp:8081 tcp:8081`]: {},
      [`${VIEW} '${url}' ${SENDER}`]: recorded(
        'api-36/extra/am-start-https.txt',
      ),
      [CHROME]: chromeVersion(36),
    })

    const opened = await openUrlAndroid(await target(), url)

    expect(opened.reversed).toBe(8081)
    const order = calls
      .map((call) => call.args.join(' '))
      .filter((args) => args.includes('reverse') || args.includes('am start'))
    expect(order).toEqual([
      expect.stringContaining('reverse tcp:8081'),
      expect.stringContaining('am start'),
    ])
  })
})

describe('localPortOf', () => {
  it.each([
    ['http://localhost:8081/inset/defect', 8081],
    ['https://127.0.0.1:19000', 19000],
    ['http://[::1]:8081/', 8081],
    ['http://localhost/', undefined],
    ['https://example.com:8081/', undefined],
    ['exp://127.0.0.1:8081', undefined],
    ['loupeprobe://inset/defect', undefined],
  ])('gives %j: %j', (url, port) => {
    expect(localPortOf(url)).toBe(port)
  })
})
