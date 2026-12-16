import { describe, expect, it } from 'vitest'
import { LoupeError } from '../../core/errors'
import { byCommand, fakeContext } from '../../testing/fake-exec'
import { recorded, recordedText } from '../../testing/fixtures'
import { selectAndroidDevice } from './devices'
import { forceStopExpoGo, showInExpoGo } from './expo'

const ADB = 'adb -s emulator-5554'
const DISPLAYS = 'api-36/sheets/alert/back/before.dumpsys-window-displays.txt'
const EXPERIENCE =
  'host.exp.exponent/host.exp.exponent.experience.ExperienceActivity'
const LAUNCHER =
  'com.google.android.apps.nexuslauncher/com.google.android.apps.nexuslauncher.NexusLauncherActivity'

describe('showInExpoGo', () => {
  it('opens the link again while the launcher stays in front', async () => {
    const launcher = {
      stdout: recordedText(DISPLAYS).replace(EXPERIENCE, LAUNCHER),
    }
    const table = byCommand({
      'adb devices -l': recorded('api-36/host/adb-devices-l.txt'),
      [`${ADB} shell getprop`]: recorded('api-36/device/getprop.txt'),
      [`${ADB} shell dumpsys window displays`]: [
        launcher,
        launcher,
        recorded(DISPLAYS),
      ],
      [`${ADB} exec-out uiautomator dump /dev/tty`]: recorded(
        'api-36/expo/open/shown.ui-tty.txt',
      ),
    })
    const { context, calls } = fakeContext((call) =>
      call.args.includes('am')
        ? recorded('api-36/extra/am-start-https.txt')
        : table(call),
    )
    const target = await selectAndroidDevice(context)

    const shown = await showInExpoGo(target, {
      link: 'exp://127.0.0.1:8081/--/appstate',
      route: '/appstate',
      timeout: 10_000,
      openAgain: 0,
    })

    expect(shown).toMatchObject({
      opens: 3,
      reopens: [
        expect.stringContaining('NexusLauncherActivity in front'),
        expect.stringContaining('NexusLauncherActivity in front'),
      ],
      closed: [],
    })
    expect(shown.probe?.route).toBe('/appstate')
    expect(calls.filter((call) => call.args.includes('am'))).toHaveLength(3)
  })

  it('waits for the probe when the app had one before the stop', async () => {
    // A splash screen of the app, with content and no probe yet.
    const splash = {
      stdout: recordedText('api-36/expo/open/shown.ui-tty.txt').replace(
        "content-desc='loupe:",
        "content-desc='splash:",
      ),
    }
    const dump = `${ADB} exec-out uiautomator dump /dev/tty`
    const table = byCommand({
      'adb devices -l': recorded('api-36/host/adb-devices-l.txt'),
      [`${ADB} shell getprop`]: recorded('api-36/device/getprop.txt'),
      [`${ADB} shell dumpsys window displays`]: recorded(DISPLAYS),
      [dump]: [splash, splash, recorded('api-36/expo/open/shown.ui-tty.txt')],
    })
    const { context, calls } = fakeContext((call) =>
      call.args.includes('am')
        ? recorded('api-36/extra/am-start-https.txt')
        : table(call),
    )
    const target = await selectAndroidDevice(context)

    const shown = await showInExpoGo(target, {
      link: 'exp://127.0.0.1:8081/--/appstate',
      route: '/appstate',
      timeout: 10_000,
      probe: true,
    })

    expect(shown.probe?.route).toBe('/appstate')
    // No still wait on the splash screen: it isn't the app.
    expect(
      calls.filter((call) => call.args.includes('screencap')),
    ).toHaveLength(0)
    expect(
      calls.filter((call) => call.args.join(' ').endsWith('dump /dev/tty')),
    ).toHaveLength(3)
  })
})

describe('showInExpoGo while the app loads', () => {
  // Expo Go's white screen while a cold load of the app's JavaScript runs:
  // no progress bar, no text, no label, no touch. Written by hand in the
  // form of the recorded dumps; the device check kept only a screenshot
  // of it.
  const blank = {
    stdout:
      `<?xml version='1.0' encoding='UTF-8' standalone='yes' ?><hierarchy rotation="0">` +
      `<node index="0" text="" resource-id="" class="android.widget.FrameLayout" package="host.exp.exponent" content-desc="" checkable="false" checked="false" clickable="false" enabled="true" focusable="false" focused="false" scrollable="false" long-clickable="false" password="false" selected="false" bounds="[0,0][1080,2400]" drawing-order="0" hint="" />` +
      `</hierarchy>UI hierchary dumped to: /dev/tty`,
  }
  const shown = recorded('api-36/expo/open/shown.ui-tty.txt')

  function emulator(dumps: unknown[]) {
    const table = byCommand({
      'adb devices -l': recorded('api-36/host/adb-devices-l.txt'),
      [`${ADB} shell getprop`]: recorded('api-36/device/getprop.txt'),
      [`${ADB} shell dumpsys window displays`]: recorded(DISPLAYS),
      [`${ADB} exec-out uiautomator dump /dev/tty`]: dumps as never,
    })
    const { context, calls } = fakeContext((call) =>
      call.args.includes('am')
        ? recorded('api-36/extra/am-start-https.txt')
        : table(call),
    )
    const opens = () => calls.filter((call) => call.args.includes('am'))
    return { target: () => selectAndroidDevice(context), opens }
  }

  it('waits through the blank screen with no new open, when the app had a probe', async () => {
    const { target, opens } = emulator([blank, blank, blank, shown])

    const result = await showInExpoGo(await target(), {
      link: 'exp://127.0.0.1:8081/--/appstate',
      route: '/appstate',
      timeout: 10_000,
      openAgain: 0,
      probe: true,
    })

    expect(result).toMatchObject({ opens: 1, reopens: [] })
    expect(result.probe?.route).toBe('/appstate')
    expect(opens()).toHaveLength(1)
  })

  it('says that the app can still be loading when the time runs out', async () => {
    const { target, opens } = emulator([blank])

    await expect(
      showInExpoGo(await target(), {
        link: 'exp://127.0.0.1:8081/--/appstate',
        route: '/appstate',
        timeout: 1200,
        openAgain: 0,
        probe: true,
      }),
    ).rejects.toMatchObject({
      code: 'timeout',
      message:
        "Expo Go didn't show the app in 1 s after loupe opened exp://127.0.0.1:8081/--/appstate (once). The last read: a screen with no text, label or touch yet. The app can still be loading its JavaScript: on a slow machine, a cold load can take minutes. Give a longer timeout.",
    })
    expect(opens()).toHaveLength(1)
  })

  it('still opens again for a screen of the app with no probe', async () => {
    // A screen with content and no probe, where the app had one: an error
    // screen, for example, which a new open can clear.
    const noProbe = {
      stdout: String(shown.stdout).replace(
        "content-desc='loupe:",
        "content-desc='splash:",
      ),
    }
    const { target } = emulator([noProbe, shown])

    const result = await showInExpoGo(await target(), {
      link: 'exp://127.0.0.1:8081/--/appstate',
      route: '/appstate',
      timeout: 10_000,
      openAgain: 0,
      probe: true,
    })

    expect(result).toMatchObject({
      opens: 2,
      reopens: ['the app with no probe yet'],
    })
  })
})

describe('showInExpoGo on a busy emulator', () => {
  it('goes on past one adb call over its limit, and past a tree that uiautomator fails to give', async () => {
    const displays = `${ADB} shell dumpsys window displays`
    const dump = `${ADB} exec-out uiautomator dump /dev/tty`
    const table = byCommand({
      'adb devices -l': recorded('api-36/host/adb-devices-l.txt'),
      [`${ADB} shell getprop`]: recorded('api-36/device/getprop.txt'),
      [displays]: recorded(DISPLAYS),
      [dump]: [
        {
          stdout: 'ERROR: null root node returned by UiTestAutomationBridge.\n',
        },
        recorded('api-36/expo/open/shown.ui-tty.txt'),
      ],
    })
    let slowOnce = true
    const { context } = fakeContext((call) => {
      if (call.args.includes('am')) {
        return recorded('api-36/extra/am-start-https.txt')
      }
      if (slowOnce && call.args.join(' ').endsWith('window displays')) {
        slowOnce = false
        throw new LoupeError(
          'timeout',
          "adb didn't finish in 30 s, so loupe stopped it.",
          { transient: true },
        )
      }
      return table(call)
    })
    const target = await selectAndroidDevice(context)

    const shown = await showInExpoGo(target, {
      link: 'exp://127.0.0.1:8081/--/appstate',
      route: '/appstate',
      timeout: 10_000,
    })

    expect(shown.probe?.route).toBe('/appstate')
    expect(shown.opens).toBe(1)
  })
})

describe('showInExpoGo, an app with no probe whose screen moves', () => {
  /** The app with no probe on an emulator; each screenshot differs. */
  function movingEmulator() {
    const noProbe = {
      stdout: recordedText('api-36/expo/open/shown.ui-tty.txt').replace(
        "content-desc='loupe:",
        "content-desc='app:",
      ),
    }
    // An animation: each screenshot differs from the one before.
    const frames = [
      recorded('api-36/check/ltr/rotation-0/centred-defect.png'),
      recorded('api-36/check/ltr/rotation-0/centred-fixed.png'),
    ]
    let frame = 0
    const table = byCommand({
      'adb devices -l': recorded('api-36/host/adb-devices-l.txt'),
      [`${ADB} shell getprop`]: recorded('api-36/device/getprop.txt'),
      [`${ADB} shell dumpsys window displays`]: recorded(DISPLAYS),
      [`${ADB} exec-out uiautomator dump /dev/tty`]: noProbe,
    })
    const { context, calls } = fakeContext((call) => {
      if (call.args.includes('am')) {
        return recorded('api-36/extra/am-start-https.txt')
      }
      if (call.args.includes('screencap')) return frames[frame++ % 2]
      return table(call)
    })
    const opens = () => calls.filter((call) => call.args.includes('am')).length
    return { context, opens }
  }

  it('waits for still in windows, opens the link again, and gives not_idle at the limit', async () => {
    const { context, opens } = movingEmulator()
    const target = await selectAndroidDevice(context)

    await expect(
      showInExpoGo(target, {
        link: 'exp://127.0.0.1:8081/--/appstate',
        route: '/appstate',
        timeout: 4000,
        openAgain: 0,
        stillWindow: 300,
      }),
    ).rejects.toMatchObject({
      code: 'not_idle',
      message: expect.stringContaining(
        "and the app has no probe, so loupe can't tell that the app has shown",
      ),
    })
    // With one wait for the whole limit, loupe opened the link once.
    expect(opens()).toBeGreaterThan(1)
  }, 30_000)

  it('takes the app after one pass when the link is to the root', async () => {
    // The home screen of a new Expo app animates a glow for 4 minutes, and
    // each open of the root link only showed it again.
    const { context, opens } = movingEmulator()
    const target = await selectAndroidDevice(context)

    const shown = await showInExpoGo(target, {
      link: 'exp://127.0.0.1:8081',
      timeout: 4000,
      openAgain: 0,
      stillWindow: 300,
    })

    expect(shown).toMatchObject({ opens: 1, reopens: [], closed: [] })
    expect(shown.probe).toBeUndefined()
    expect(opens()).toBe(1)
  }, 30_000)
})

describe('showInExpoGo, an app on another route', () => {
  const SHOWN = 'api-36/expo/open/shown.ui-tty.txt'
  const onTypography = {
    stdout: recordedText(SHOWN).replace(
      '"route":"/appstate"',
      '"route":"/typography"',
    ),
  }

  function emulator(dumps: ReturnType<typeof recorded>[]) {
    const table = byCommand({
      'adb devices -l': recorded('api-36/host/adb-devices-l.txt'),
      [`${ADB} shell getprop`]: recorded('api-36/device/getprop.txt'),
      [`${ADB} shell dumpsys window displays`]: recorded(DISPLAYS),
      [`${ADB} exec-out uiautomator dump /dev/tty`]: dumps,
      [`${ADB} shell pidof host.exp.exponent`]: { code: 1 },
    })
    return fakeContext((call) =>
      call.args.includes('start')
        ? recorded('api-36/extra/am-start-https.txt')
        : call.args.includes('force-stop')
          ? {}
          : table(call),
    )
  }
  const of = (calls: { args: string[] }[], word: string) =>
    calls.filter((call) => call.args.includes(word)).length

  it('stops Expo Go when the link keeps the app on another route, then opens it again', async () => {
    const { context, calls } = emulator([
      onTypography,
      onTypography,
      onTypography,
      recorded(SHOWN),
    ])
    const target = await selectAndroidDevice(context)

    const shown = await showInExpoGo(target, {
      link: 'exp://127.0.0.1:8081/--/appstate',
      route: '/appstate',
      timeout: 10_000,
      openAgain: 0,
    })

    expect(shown).toMatchObject({ restartedFrom: '/typography', opens: 4 })
    expect(shown.probe?.route).toBe('/appstate')
    expect(of(calls, 'force-stop')).toBe(1)
    expect(of(calls, 'start')).toBe(4)
  })

  it('names expo-reload in the timeout when the app keeps another route', async () => {
    const { context } = emulator([onTypography])
    const target = await selectAndroidDevice(context)

    await expect(
      showInExpoGo(target, {
        link: 'exp://127.0.0.1:8081/--/appstate',
        route: '/appstate',
        timeout: 600,
      }),
    ).rejects.toMatchObject({
      code: 'timeout',
      message: expect.stringContaining(
        "The last read: the app on /typography. A link doesn't always move an app that is open on another route: run loupe expo-reload --route /appstate",
      ),
    })
  })
})

describe('forceStopExpoGo', () => {
  /** An emulator whose `pidof` gives these runs in order. */
  async function emulatorWith(pidof: { stdout?: string; code?: number }[]) {
    const { context, calls } = fakeContext(
      byCommand({
        'adb devices -l': recorded('api-36/host/adb-devices-l.txt'),
        [`${ADB} shell getprop`]: recorded('api-36/device/getprop.txt'),
        [`${ADB} shell am force-stop host.exp.exponent`]: {},
        [`${ADB} shell pidof host.exp.exponent`]: pidof,
      }),
    )
    return { target: await selectAndroidDevice(context), calls }
  }
  const pidofCalls = (calls: { args: string[] }[]) =>
    calls.filter((call) => call.args.includes('pidof'))

  it('waits until pidof finds no process of Expo Go', async () => {
    const { target, calls } = await emulatorWith([
      { stdout: '4321\n' },
      { stdout: '4321\n' },
      { code: 1 },
    ])

    await forceStopExpoGo(target)

    expect(pidofCalls(calls)).toHaveLength(3)
  })

  it('goes on after the limit when the process stays', async () => {
    const { target, calls } = await emulatorWith([{ stdout: '4321\n' }])

    await forceStopExpoGo(target, 300)

    expect(pidofCalls(calls).length).toBeGreaterThanOrEqual(2)
  })
})
