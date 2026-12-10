import { describe, expect, it } from 'vitest'
import { LoupeError } from './errors'
import { type Theme, themeReadOf, waitForProbeScheme } from './theme'

describe('themeReadOf', () => {
  it('gives the setting alone with no way to read the screen', async () => {
    expect(await themeReadOf('dark')).toEqual({
      theme: 'dark',
      source: 'setting',
      warnings: [],
    })
  })

  it("gives the app's theme from its probe", async () => {
    expect(await themeReadOf('dark', async () => 'dark')).toEqual({
      theme: 'dark',
      appTheme: 'dark',
      source: 'probe',
      warnings: [],
    })
  })

  it('warns when the app shows another theme than the setting', async () => {
    expect(await themeReadOf('light', async () => 'dark')).toEqual({
      theme: 'light',
      appTheme: 'dark',
      source: 'probe',
      warnings: [
        "The setting is light, but the app's probe shows dark: the app keeps one theme, or its own theme state.",
      ],
    })
  })

  it('takes a setting that picks the theme as no other theme', async () => {
    expect((await themeReadOf('auto', async () => 'dark')).warnings).toEqual([])
  })

  it('gives the setting with no probe on the screen', async () => {
    expect(await themeReadOf('light', async () => undefined)).toEqual({
      theme: 'light',
      source: 'setting',
      warnings: [],
    })
  })

  it("gives the setting, with a warning, when loupe can't read the screen now", async () => {
    for (const error of [
      new LoupeError('not_idle', 'The screen moves.'),
      // A busy emulator: "null root node" from uiautomator.
      new LoupeError('tool_failed', 'The screen moves.', { transient: true }),
    ]) {
      const read = await themeReadOf('light', async () => {
        throw error
      })

      expect(read).toEqual({
        theme: 'light',
        source: 'setting',
        warnings: ["loupe can't read the app's probe now: The screen moves."],
      })
    }
  })

  it('gives the other errors', async () => {
    await expect(
      themeReadOf('light', async () => {
        throw new LoupeError('tool_failed', 'adb failed.')
      }),
    ).rejects.toMatchObject({ code: 'tool_failed' })
  })
})

describe('waitForProbeScheme', () => {
  const FAST = { timeout: 50, interval: 1 }
  const nullRoot = () =>
    new LoupeError('tool_failed', 'uiautomator gave no tree.', {
      transient: true,
    })

  it('reads past a read that a busy device fails', async () => {
    const reads: (Theme | LoupeError)[] = [nullRoot(), nullRoot(), 'dark']
    const scheme = await waitForProbeScheme(
      async () => {
        const next = reads.shift()
        if (next instanceof LoupeError) throw next
        return next
      },
      'dark',
      FAST,
    )

    expect(scheme).toBe('dark')
    expect(reads).toEqual([])
  })

  it('says that the theme changed when no read passes in time', async () => {
    await expect(
      waitForProbeScheme(
        async () => {
          throw nullRoot()
        },
        'dark',
        FAST,
      ),
    ).rejects.toMatchObject({
      code: 'tool_failed',
      message:
        "The theme is dark now, but loupe can't see the app show it. uiautomator gave no tree.",
    })
  })

  it('gives the other errors at once', async () => {
    let reads = 0
    await expect(
      waitForProbeScheme(
        async () => {
          reads += 1
          throw new LoupeError('tool_failed', 'adb failed.')
        },
        'dark',
        FAST,
      ),
    ).rejects.toMatchObject({ message: 'adb failed.' })
    expect(reads).toBe(1)
  })
})
