import { describe, expect, it } from 'vitest'
import { run } from '../cli/run'
import { decodePng, encodePng } from '../core/png'
import { runCommand } from '../core/run-command'
import {
  FULL_SCREEN_KEYBOARD_WARNING,
  TOOLBAR_ONLY_WARNING,
} from '../drivers/android/keyboard'
import { TRANSIENT_RETRIES } from '../drivers/android/ui'
import { chromeDisplays, pageServiceRuns } from '../testing/chrome'
import { byCommand, type FakeRun, fakeContext } from '../testing/fake-exec'
import { recorded, recordedText } from '../testing/fixtures'
import { registry } from './index'

const ADB = 'adb -s emulator-5554'
const SETTINGS = recorded('api-36/none/rotation-1/settings.png')
const TREE = recorded('api-36/none/rotation-1/settings.ui-tty.txt')
const NOT_IDLE = { stdout: 'ERROR: could not get idle state.\n' }
/** The Settings tree, where the row "Network & internet" also has a label. */
const LABELLED = {
  stdout: String(TREE.stdout).replace(
    /(text="Network &amp; internet"[^>]*?)content-desc=""/,
    '$1content-desc="Network settings"',
  ),
}

/** The Settings screen with one pixel changed, at x, y in px. */
function changed(x: number, y: number): FakeRun {
  const image = decodePng(Buffer.from(SETTINGS.stdout ?? ''))
  const at = (y * image.width + x) * 4
  image.data[at] = (image.data[at] ?? 0) ^ 0xff
  return { stdout: encodePng(image) }
}

/**
 * Settings on API 36, in landscape-left. The status bar is the top 63 px,
 * and the gesture bar the bottom 63 px.
 */
function emulator36(
  screens: readonly FakeRun[] = [SETTINGS],
  trees: readonly FakeRun[] = [TREE],
  runs: Readonly<Record<string, FakeRun>> = {},
) {
  return fakeContext(
    byCommand({
      'adb devices -l': recorded('api-36/host/adb-devices-l.txt'),
      [`${ADB} shell getprop`]: recorded('api-36/device/getprop.txt'),
      [`${ADB} shell dumpsys window displays`]: recorded(
        'api-36/none/rotation-1/settings/dumpsys-window-displays.txt',
      ),
      [`${ADB} exec-out screencap -p`]: screens,
      [`${ADB} exec-out uiautomator dump /dev/tty`]: trees,
      // A tap with a wait reads the soft keyboard: none here.
      [`${ADB} shell dumpsys input_method`]: { stdout: '' },
      ...runs,
    }),
  )
}

async function runCli(args: string[], context = emulator36().context) {
  const out: string[] = []
  const errors: string[] = []
  const io = {
    out: (text: string) => out.push(text),
    err: (text: string) => errors.push(text),
    isTTY: true,
  }
  const code = await run(args, io, registry, context)
  return { code, out: out.join('\n'), errors: errors.join('\n') }
}

const FAST = { interval: 0 }

describe('wait --still', () => {
  it('stops at two equal screenshots', async () => {
    const { context } = emulator36()

    expect(
      await runCommand(registry, 'wait', { still: true, ...FAST }, context),
    ).toMatchObject({ ok: true, data: { frames: 2 } })
  })

  it('leaves out the system bars: a change in the status bar is still', async () => {
    const { context } = emulator36([SETTINGS, changed(1200, 10)])

    expect(
      await runCommand(registry, 'wait', { still: true, ...FAST }, context),
    ).toMatchObject({ ok: true, data: { frames: 2 } })
  })

  it('gives timeout when the screen moves', async () => {
    const { context } = emulator36([SETTINGS, changed(1200, 540)])

    expect(
      await runCommand(
        registry,
        'wait',
        { still: true, timeout: 0, ...FAST },
        context,
      ),
    ).toMatchObject({
      ok: false,
      error: {
        code: 'timeout',
        message: expect.stringMatching(
          /^The screen didn't keep still in \d+ ms \(2 screenshots\)\./,
        ),
      },
    })
  })

  it('prints a summary', async () => {
    const { out } = await runCli(['wait', '--still', '--interval', '0'])

    expect(out).toMatch(
      /^The screen keeps still, after [\d.]+ s \(2 screenshots\)\.$/,
    )
  })
})

describe('wait --text', () => {
  it('reads past a tree that a busy emulator fails to give', async () => {
    // uiautomator gives this while a window changes. The first read tries
    // again itself, and fails each time.
    const noRoot = {
      stdout: 'ERROR: null root node returned by UiTestAutomationBridge.\n',
    }
    const failedRead = Array.from(
      { length: 1 + TRANSIENT_RETRIES },
      () => noRoot,
    )
    const { context } = emulator36(undefined, [...failedRead, TREE])

    expect(
      await runCommand(
        registry,
        'wait',
        { text: 'Network & internet', ...FAST },
        context,
      ),
    ).toMatchObject({ ok: true, data: { reads: 2 } })
  })

  it('reads until the element is on the screen', async () => {
    const { context } = emulator36(undefined, [NOT_IDLE, TREE])

    expect(
      await runCommand(
        registry,
        'wait',
        { text: 'Network & internet', ...FAST },
        context,
      ),
    ).toMatchObject({
      ok: true,
      data: {
        reads: 2,
        element: {
          type: 'android.widget.TextView',
          text: 'Network & internet',
        },
      },
    })
  })

  it('gives timeout with the last error it went past', async () => {
    const { context } = emulator36(undefined, [NOT_IDLE])

    expect(
      await runCommand(
        registry,
        'wait',
        { label: 'Nothing', timeout: 0, ...FAST },
        context,
      ),
    ).toMatchObject({
      ok: false,
      error: {
        code: 'timeout',
        message: expect.stringMatching(
          /^No element with the label "Nothing" came on the screen in \d+ ms \(1 reads\)\. The last read said: The screen of emulator-5554 didn't keep still/,
        ),
      },
    })
  })

  it('prints a summary', async () => {
    const { out } = await runCli([
      'wait',
      '--text',
      'Network & internet',
      '--interval',
      '0',
    ])

    expect(out).toMatch(
      /^"Network & internet" is on the screen, after [\d.]+ s \(1 reads\)\.$/,
    )
  })

  it.each([
    ['nothing to wait for', {}],
    ['two things', { still: true, text: 'Title' }],
    ['a timeout past 10 minutes', { still: true, timeout: 600_001 }],
  ])('refuses %s', async (_name, input) => {
    const { context, calls } = emulator36()

    expect(await runCommand(registry, 'wait', input, context)).toMatchObject({
      ok: false,
      error: { code: 'invalid_input' },
    })
    expect(calls.some((call) => call.args.includes('screencap'))).toBe(false)
  })
})

// The probe app's web build in Chrome on API 36 (recorder round 13): the
// page, and Chrome's own address bar above it.
describe('wait on a web page', () => {
  const CHROME = 'com.android.chrome'
  const page = () =>
    fakeContext(
      byCommand({
        'adb devices -l': recorded('api-36/host/adb-devices-l.txt'),
        [`${ADB} shell getprop`]: recorded('api-36/device/getprop.txt'),
        [`${ADB} shell dumpsys window displays`]: chromeDisplays(),
        [`${ADB} exec-out uiautomator dump /dev/tty`]: recorded(
          'api-36/web/rnw/second/centred-defect.ui.xml',
        ),
        ...pageServiceRuns(),
      }),
    ).context

  it('finds an element of the page with no warning', async () => {
    const result = await runCommand(
      registry,
      'wait',
      { text: 'Centred title', app: CHROME, ...FAST },
      page(),
    )

    expect(result).toMatchObject({
      ok: true,
      data: { element: { text: 'Centred title' } },
    })
    expect(result).not.toHaveProperty('data.warnings')
  })

  it("warns when the element is the browser's own", async () => {
    expect(
      await runCommand(
        registry,
        'wait',
        { id: 'com.android.chrome:id/url_bar', app: CHROME, ...FAST },
        page(),
      ),
    ).toMatchObject({
      ok: true,
      data: {
        element: { id: 'com.android.chrome:id/url_bar' },
        warnings: [
          expect.stringMatching(
            /^"localhost:8081\/centred\/defect" is Chrome's own, outside the page: the page can still be loading/,
          ),
        ],
      },
    })
  })
})

describe('the wait options of the actions', () => {
  const TAP = { [`${ADB} shell input tap 263 525`]: {} }

  it('tap --wait-still waits after the tap', async () => {
    // The screen before the tap, then the screen that the tap shows.
    const { context } = emulator36(
      [SETTINGS, changed(1200, 540)],
      undefined,
      TAP,
    )

    const { code, out } = await runCli(
      ['tap', '100', '200', '--wait-still'],
      context,
    )

    expect(code).toBe(0)
    expect(out).toMatch(
      /^Tapped \(100, 200\) dp, \(263, 525\) px in landscape-left\nThen waited [\d.]+ s until still \(2 screenshots\)\.$/,
    )
  })

  it('tap --wait-still warns when the screen did not change after the tap', async () => {
    const { context } = emulator36([SETTINGS], undefined, TAP)

    const { code, out } = await runCli(
      ['tap', '100', '200', '--wait-still', '--wait-timeout', '500'],
      context,
    )

    expect(code).toBe(0)
    expect(out).toMatch(
      /\nWarning: The screen didn't change in \d+ ms after the tap\. A busy app can act on it later/,
    )
  })

  it('gives timeout, and says that the tap ran, when the screen keeps moving', async () => {
    const { context } = emulator36(
      [SETTINGS, changed(1200, 540), SETTINGS, changed(1200, 540)],
      undefined,
      TAP,
    )

    const { code, errors } = await runCli(
      ['tap', '100', '200', '--wait-still', '--wait-timeout', '0'],
      context,
    )

    expect(code).toBe(1)
    expect(errors).toContain("The tap ran, but the screen didn't keep still in")
  })

  it.each([
    ['the tree stays the same', [TREE, TREE], true],
    ['the tap changed the tree', [TREE, LABELLED], false],
  ])(
    'tap --text with --wait-text that runs out: %s',
    async (_, trees, isSame) => {
      const { context } = emulator36(undefined, trees, {
        [`${ADB} shell input tap 556 641`]: {},
      })

      const { code, errors } = await runCli(
        [
          'tap',
          '--text',
          'Network & internet',
          '--wait-text',
          'Nothing',
          '--wait-timeout',
          '0',
        ],
        context,
      )

      expect(code).toBe(1)
      expect(errors).toContain('The tap ran, but no element with the text')
      expect(errors.includes('The tree is the same as before the tap')).toBe(
        isSame,
      )
    },
  )

  it('open-url --wait-text waits for the text, then --wait-still', async () => {
    const { context } = emulator36(undefined, [NOT_IDLE, TREE], {
      [`${ADB} shell am start -W -a android.intent.action.VIEW -d 'https://example.com' --es com.android.browser.application_id loupe`]:
        recorded('api-36/extra/am-start-https.txt'),
      [`${ADB} shell dumpsys package com.android.chrome`]: {
        stdout: '    versionName=133.0.6943.137\n',
      },
    })

    const result = await runCommand(
      registry,
      'open-url',
      {
        url: 'https://example.com',
        waitText: 'Network & internet',
        waitStill: true,
      },
      context,
    )

    expect(result).toMatchObject({
      ok: true,
      data: {
        url: 'https://example.com',
        waited: {
          reads: 2,
          frames: 2,
          element: { text: 'Network & internet' },
        },
      },
    })
  })

  it('key gives timeout, and says that the key ran, when the text never comes', async () => {
    const { context } = emulator36(undefined, undefined, {
      [`${ADB} shell input keyevent KEYCODE_BACK`]: {},
    })

    expect(
      await runCommand(
        registry,
        'key',
        { key: 'back', waitText: 'Nothing', waitTimeout: 0 },
        context,
      ),
    ).toMatchObject({
      ok: false,
      error: {
        code: 'timeout',
        message: expect.stringMatching(
          /^The key ran, but no element with the text "Nothing" came on the screen/,
        ),
      },
    })
  })

  it('tap --wait-label waits for the element with the label', async () => {
    const { context } = emulator36(undefined, [NOT_IDLE, LABELLED], TAP)

    const result = await runCommand(
      registry,
      'tap',
      { x: 100, y: 200, waitLabel: 'Network settings' },
      context,
    )

    expect(result).toMatchObject({
      ok: true,
      data: {
        waited: { reads: 2, element: { label: 'Network settings' } },
      },
    })
  })

  it('names the id in the timeout of --wait-id', async () => {
    const { context } = emulator36(undefined, undefined, {
      [`${ADB} shell input keyevent KEYCODE_BACK`]: {},
    })

    expect(
      await runCommand(
        registry,
        'key',
        { key: 'back', waitId: 'nothing', waitTimeout: 0 },
        context,
      ),
    ).toMatchObject({
      ok: false,
      error: {
        code: 'timeout',
        message: expect.stringMatching(
          /^The key ran, but no element with the id "nothing" came on the screen/,
        ),
      },
    })
  })

  it.each([
    ['tap', { x: 100, y: 200 }],
    ['key', { key: 'back' }],
    ['pinch', { x: 100, y: 200 }],
    ['background', { for: 1500 }],
  ])(
    '%s refuses two elements to wait for, before the action',
    async (command, input) => {
      const { context, calls } = emulator36()

      expect(
        await runCommand(
          registry,
          command,
          { ...input, waitText: 'Title', waitLabel: 'Title' },
          context,
        ),
      ).toMatchObject({
        ok: false,
        error: {
          code: 'invalid_input',
          message:
            'Name one element to wait for: one of waitText, waitLabel and waitId.',
        },
      })
      expect(calls).toEqual([])
    },
  )

  it('gives no waited field with no wait option, and reads no keyboard', async () => {
    const { context, calls } = emulator36(undefined, undefined, TAP)

    const result = await runCommand(
      registry,
      'tap',
      { x: 100, y: 200 },
      context,
    )

    expect(result.ok && JSON.stringify(result.data)).not.toContain('waited')
    expect(calls.some((call) => call.args.includes('input_method'))).toBe(false)
  })

  describe('the soft keyboard after tap --wait-still', () => {
    // The smoke run's keyboard on API 36 (CI 47553623379), and the same
    // dump with the keys hidden, as an emulator with a hardware keyboard
    // gave it.
    const shown = String(
      recorded('api-36/smoke/keyboard-open.dumpsys-input-method.txt').stdout,
    )
    const hidden = shown.replace(
      'mIsInputViewShown=true',
      'mIsInputViewShown=false',
    )
    /** The display dump with the keyboard's source `height` px high. */
    const keyboardOf = (height: number) => {
      const displays = recordedText(
        'api-36/none/rotation-1/settings/dumpsys-window-displays.txt',
      )
      const frame = `[0,${1080 - height}][2400,1080]`
      const stdout = displays.replaceAll(
        'type=ime frame=[0,0][0,0] visible=false',
        `type=ime frame=${frame} visibleFrame=${frame} visible=true`,
      )
      expect(stdout).not.toBe(displays)
      return { [`${ADB} shell dumpsys window displays`]: { stdout } }
    }
    const tapWith = async (
      dump: string,
      displays: Readonly<Record<string, FakeRun>> = {},
    ) => {
      const { context } = emulator36(
        [SETTINGS, changed(1200, 540)],
        undefined,
        {
          ...TAP,
          [`${ADB} shell dumpsys input_method`]: { stdout: dump },
          ...displays,
        },
      )
      return runCommand(
        registry,
        'tap',
        { x: 100, y: 200, waitStill: true },
        context,
      )
    }

    it('warns when Android asked the keyboard to show and it shows no keys', async () => {
      expect(await tapWith(hidden)).toMatchObject({
        ok: true,
        data: {
          waited: {
            warnings: [
              expect.stringMatching(
                /^Android asked the soft keyboard to show, but the keyboard shows no keys, .* "adb shell settings put secure show_ime_with_hard_keyboard 1"/,
              ),
            ],
          },
        },
      })
    })

    it('gives no warning when the keys show', async () => {
      const result = await tapWith(shown)

      expect(result.ok).toBe(true)
      expect(JSON.stringify(result)).not.toContain('soft keyboard')
      expect(JSON.stringify(result)).not.toContain('fills the screen')
    })

    // Android says "shown" and "with keys" for Gboard's toolbar too: only
    // the height differs, 0 px on API 36 and 63 px on API 35.
    it.each([0, 63])(
      "warns when only Gboard's toolbar shows, with %i px",
      async (height) => {
        expect(await tapWith(shown, keyboardOf(height))).toMatchObject({
          ok: true,
          data: { waited: { warnings: [TOOLBAR_ONLY_WARNING] } },
        })
      },
    )

    it('gives no warning for a docked keyboard', async () => {
      const result = await tapWith(shown, keyboardOf(500))

      expect(result.ok).toBe(true)
      expect(JSON.stringify(result)).not.toContain('only a toolbar')
    })

    it('warns when the keyboard fills the screen in its full-screen mode', async () => {
      const fullscreen = shown.replace(
        'mIsFullscreen=false',
        'mIsFullscreen=true',
      )
      expect(fullscreen).not.toBe(shown)

      expect(await tapWith(fullscreen)).toMatchObject({
        ok: true,
        data: { waited: { warnings: [FULL_SCREEN_KEYBOARD_WARNING] } },
      })
    })
  })
})
