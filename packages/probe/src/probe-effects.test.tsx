// @vitest-environment happy-dom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { LoupeProbe } from './probe'

// react-dom/server runs no effects, so these tests render on a DOM, with
// the same stand-in for React Native as `probe.test.tsx`.
const state = vi.hoisted(() => ({
  reads: 0,
  os: 'ios',
  options: undefined as unknown,
}))

vi.mock('react-native', () => ({
  View: () => null,
  StyleSheet: { create: <T,>(styles: T): T => styles },
  I18nManager: { isRTL: false },
  Platform: {
    get OS() {
      return state.os
    },
  },
  useWindowDimensions: () => ({ width: 402, height: 874, scale: 3 }),
  useColorScheme: () => 'light',
}))

vi.mock('react-native-safe-area-context', async () => {
  const { createContext } = await import('react')
  return { SafeAreaInsetsContext: createContext(null) }
})

// The first 20 reads each give another frame, as during a scroll. Then the
// frame keeps still, so a probe that reads again after each of its own
// updates fails the count, and doesn't hang the test.
const MOVING_READS = 20

vi.mock('./hit-slop', () => ({
  readHitSlops: (_hook: unknown, options: unknown) => {
    state.reads += 1
    state.options = options
    return {
      hitSlops: [
        {
          label: 'Close',
          slop: { top: 8, right: 8, bottom: 8, left: 8 },
          frame: {
            x: 24,
            y: 600 - Math.min(state.reads, MOVING_READS),
            width: 24,
            height: 24,
          },
        },
      ],
      cut: false,
    }
  },
}))

vi.mock('./links', () => ({ readLinks: () => undefined }))

let root: Root | undefined

beforeEach(() => {
  vi.stubGlobal('__DEV__', true)
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  state.reads = 0
  state.os = 'ios'
})

afterEach(() => {
  act(() => root?.unmount())
  root = undefined
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

type Container = Parameters<typeof createRoot>[0]

/** A DOM element of happy-dom: the probe's types have no DOM, on purpose. */
function container(): Container {
  const { document } = globalThis as unknown as {
    document: { createElement(tag: string): Container }
  }
  return document.createElement('div')
}

function show(route: string) {
  act(() => {
    root ??= createRoot(container())
    root.render(<LoupeProbe route={route} />)
  })
}

describe('LoupeProbe on a screen whose views move', () => {
  it('reads the views once after a render, not again after its own update', () => {
    const errors = vi.spyOn(console, 'error').mockImplementation(() => {})

    show('/appbar')

    expect(state.reads).toBe(1)
    expect(errors).not.toHaveBeenCalled()
  })

  it('reads the views again at once when the route changes', () => {
    show('/appbar')
    show('/settings')

    expect(state.reads).toBe(2)
  })
})

describe('LoupeProbe and what the tree of a platform does not show', () => {
  it.each([
    ['ios', { pressables: true, scrolls: false }],
    ['android', { pressables: false, scrolls: true }],
    ['web', { pressables: false, scrolls: false }],
  ])('on %s, asks for %j', (os, options) => {
    state.os = os
    show('/appbar')

    expect(state.options).toMatchObject(options)
  })
})
