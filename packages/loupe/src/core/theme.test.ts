import { describe, expect, it } from 'vitest'
import { LoupeError } from './errors'
import { themeReadOf } from './theme'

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
    const read = await themeReadOf('light', async () => {
      throw new LoupeError('not_idle', 'The screen moves.')
    })

    expect(read).toEqual({
      theme: 'light',
      source: 'setting',
      warnings: ["loupe can't read the app's probe now: The screen moves."],
    })
  })

  it('gives the other errors', async () => {
    await expect(
      themeReadOf('light', async () => {
        throw new LoupeError('tool_failed', 'adb failed.')
      }),
    ).rejects.toMatchObject({ code: 'tool_failed' })
  })
})
