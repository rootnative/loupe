import { describe, expect, it } from 'vitest'
import { recordedIos, recordedIosText } from '../../testing/fixtures'
import { locationAlert, passcodeSheet } from '../../testing/ios-cover'
import { fakeRunner } from '../../testing/ios-runner'
import { type IosTarget } from '../select'
import { checkIosUi } from './check'
import { iosTreeOf } from './ui'

const TARGET: IosTarget = {
  udid: 'AAAAAAAA-0000-4000-8000-000000000001',
  name: 'iPhone 16 Pro',
  os: 'iOS 18.6',
}
const EXPO_GO = 'host.exp.Exponent'
const SHOTS = 'intel/b/screens/centred-defect'

const LANDSCAPE = {
  orientation: 'landscape-left' as const,
  size: { width: 874, height: 402 },
  pixels: { width: 2622, height: 1206 },
  scale: 3,
}

/** The recorded `/centred/defect` screen of the probe app in landscape. */
function centredDefect() {
  const tree = (
    JSON.parse(recordedIosText(`${SHOTS}/landscapeLeft.tree.json`)) as {
      tree: unknown
    }
  ).tree
  return { display: LANDSCAPE, app: EXPO_GO, ...iosTreeOf(tree, TARGET) }
}

/** A runner that gives the recorded screenshot of the same screen. */
function shotRunner() {
  return fakeRunner({
    display: {
      orientation: 'landscapeLeft',
      state: 'runningForeground',
      frame: { x: 0, y: 0, width: 874, height: 402 },
      scale: 3,
    },
    screenshot: {
      png: recordedIos(`${SHOTS}/landscapeLeft.png`).toString('base64'),
    },
  })
}

describe('checkIosUi', () => {
  it('finds the centred defect of the recorded probe app screen', async () => {
    const { runner } = shotRunner()
    const { check } = await checkIosUi(
      runner,
      TARGET,
      EXPO_GO,
      centredDefect(),
      ['centred'],
    )

    expect(check.safeAreaSource).toBe('probe')
    expect(check.passed).toBe(false)
    const [centred] = check.results
    expect(centred?.findings[0]?.element.text).toBe('Centred title')
    expect(centred?.findings[0]?.message).toMatch(
      /pt (left|right) of the centre/,
    )
  }, 30_000)

  it("leaves Expo Go's gear and the scroll bars out of the rules", async () => {
    const { runner } = fakeRunner({})
    const { check } = await checkIosUi(
      runner,
      TARGET,
      EXPO_GO,
      centredDefect(),
      ['inset', 'overflow', 'touch-target'],
    )
    const named = check.results.flatMap((result) =>
      result.findings.map(({ element }) => element.id ?? element.label),
    )

    expect(named).not.toContain('gearshape.fill')
    expect(named.some((name) => name?.includes('scroll bar'))).toBe(false)
  })

  it('leaves the keys of the on-screen keyboard out of the rules', async () => {
    const tree = (
      JSON.parse(recordedIosText('intel/b/touch/keyboard.tree.json')) as {
        tree: unknown
      }
    ).tree
    const ui = {
      display: {
        orientation: 'portrait' as const,
        size: { width: 402, height: 874 },
        pixels: { width: 1206, height: 2622 },
        scale: 3,
      },
      app: EXPO_GO,
      ...iosTreeOf(tree, TARGET),
    }
    const { runner } = fakeRunner({})
    const { check } = await checkIosUi(runner, TARGET, EXPO_GO, ui, [
      'inset',
      'overflow',
      'touch-target',
    ])

    // The keys Emoji and Dictate reach into the bottom inset, beside the
    // node of the keyboard, not in it.
    expect(JSON.stringify(ui.nodes)).toContain('"label":"Emoji"')
    expect(check.results[0]).toMatchObject({ rule: 'inset', passed: true })
    expect(
      check.results.flatMap(({ findings }) =>
        findings.map(({ element }) => element.label),
      ),
    ).not.toContain('Emoji')
  })

  it("checks the size of a tab, which only the probe's report shows as a press", async () => {
    const tab = { x: 0, y: 300, width: 60, height: 32 }
    const report = {
      v: 1,
      insets: { top: 0, right: 0, bottom: 21, left: 62 },
      window: { width: 874, height: 402 },
      scale: 3,
      direction: 'ltr',
      hitSlops: [],
      origin: { x: 0, y: 0 },
      pressables: [{ id: 'tab-scan', text: 'Scan', frame: tab }],
    }
    const frame = { x: 0, y: 0, width: 874, height: 402 }
    const tree = {
      type: 'application',
      frame,
      children: [
        {
          type: 'window',
          frame,
          children: [
            {
              type: 'other',
              label: `loupe:${JSON.stringify(report)}`,
              frame: { x: 0, y: 0, width: 1, height: 1 },
            },
            {
              type: 'other',
              identifier: 'tab-scan',
              label: 'Scan',
              selected: true,
              frame: { ...tab, x: 200 },
            },
          ],
        },
      ],
    }
    const { runner } = fakeRunner({})
    const { check } = await checkIosUi(
      runner,
      TARGET,
      EXPO_GO,
      { display: LANDSCAPE, app: EXPO_GO, ...iosTreeOf(tree, TARGET) },
      ['touch-target'],
    )

    expect(check.results[0]).toMatchObject({ passed: false, checked: 1 })
    expect(check.results[0]?.findings[0]?.element.id).toBe('tab-scan')
  })

  it.each([
    ['an alert of iOS', locationAlert(), 'The alert of iOS "Allow “Safari”'],
    [
      'the passcode sheet of iOS',
      passcodeSheet(),
      'The passcode sheet of iOS covers host.exp.Exponent',
    ],
  ])('gives no verdict on a screen that %s covers', async (_, cover, start) => {
    const { runner, requests } = fakeRunner({
      'tree com.apple.springboard': { tree: cover },
    })
    const error: unknown = await checkIosUi(
      runner,
      TARGET,
      EXPO_GO,
      centredDefect(),
      ['overflow'],
    ).catch((caught: unknown) => caught)

    expect(error).toMatchObject({
      code: 'app_not_in_front',
      message: expect.stringMatching(
        /so the screen of the app can't be checked now\. .*loupe dismiss/,
      ),
    })
    expect((error as Error).message.startsWith(start)).toBe(true)
    expect(requests).toHaveLength(1)
  })

  it('finds an alert that came after the tree, during the screenshot', async () => {
    const { runner, requests } = shotRunner()
    await checkIosUi(runner, TARGET, EXPO_GO, centredDefect(), ['centred'])

    const order = requests.map(({ cmd }) => cmd)
    expect(order.indexOf('tree')).toBeGreaterThan(order.indexOf('screenshot'))
  }, 30_000)

  it("doesn't run the inset rule with no probe, fails it, and says why", async () => {
    const { runner } = fakeRunner({})
    const ui = { ...centredDefect(), probe: undefined }
    const { check } = await checkIosUi(runner, TARGET, EXPO_GO, ui, [
      'inset',
      'overflow',
    ])

    expect(check.safeAreaSource).toBe('none')
    expect(check.results[0]).toEqual({
      rule: 'inset',
      passed: false,
      ran: false,
      checked: 0,
      findings: [],
      warnings: [
        "The inset rule didn't run: the screen shows no probe, and on iPhone 16 Pro loupe takes the safe area only from the probe. Render <LoupeProbe /> of @rootnative/loupe-probe in the app, or leave inset out of rules. If the app renders one, this screen can be a native modal (modal, transparentModal or formSheet). A native modal hides the views under it from the tree, the probe too: render one more <LoupeProbe /> in the modal's screen.",
      ],
    })
    expect(check.results[1]?.rule).toBe('overflow')
    // A rule that didn't run is no pass.
    expect(check.passed).toBe(false)
  })
})
