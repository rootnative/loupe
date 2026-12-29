import { describe, expect, it, onTestFinished, vi } from 'vitest'
import { LoupeError } from './errors'
import { type Image } from './png'
import {
  describeWaited,
  type ElementResult,
  noElement,
  notStill,
  sameRegion,
  screenStillFor,
  settleScreen,
  takeScreenBefore,
  untilElapsed,
  waitAfter,
  waitForChange,
  waitForElement,
  waitForStill,
  withWaited,
} from './wait'

/** A gray image, 4 × 4 px, with one changed pixel when `at` is given. */
function gray(at?: [number, number]): Image {
  const data = new Uint8Array(4 * 4 * 4).fill(100)
  if (at) data[(at[1] * 4 + at[0]) * 4] = 200
  return { width: 4, height: 4, data }
}

const INNER = { x: 1, y: 1, width: 2, height: 2 }
const NOW = { timeout: 10_000, interval: 0 }

/** PNGs by name; `decode` looks each one up and counts the decodes. */
function source(names: string[], images: Record<string, Image>) {
  const queue = [...names]
  let decodes = 0
  return {
    decodes: () => decodes,
    take: async () => Buffer.from(queue.shift() ?? names.at(-1) ?? ''),
    decode: (png: Buffer) => {
      decodes += 1
      return images[png.toString()] ?? gray()
    },
    regionOf: async () => INNER,
  }
}

describe('sameRegion', () => {
  it.each([
    ['the same image', gray(), true],
    ['a change outside the region', gray([0, 0]), true],
    ['a change inside the region', gray([2, 2]), false],
  ])('gives %s: %s', (_name, other, same) => {
    expect(sameRegion(gray(), other, INNER)).toBe(same)
  })

  it('gives false for another size', () => {
    expect(
      sameRegion(gray(), { width: 2, height: 8, data: gray().data }, INNER),
    ).toBe(false)
  })
})

describe('waitForStill', () => {
  it('stops at the first two equal PNGs, with no decode for them', async () => {
    const frames = source(['a', 'b', 'b'], { a: gray([1, 1]), b: gray() })

    expect(await waitForStill(frames, NOW)).toMatchObject({
      still: true,
      frames: 3,
    })
    expect(frames.decodes()).toBe(2)
  })

  it('compares the pixels inside the region only', async () => {
    // The clock in the status bar changes; the rest keeps still.
    const frames = source(['a', 'b'], { a: gray(), b: gray([0, 0]) })

    expect(await waitForStill(frames, NOW)).toMatchObject({
      still: true,
      frames: 2,
    })
  })

  it('with stillFor, goes on past a pause between the steps of an animation', async () => {
    // Two equal screenshots, then a step of the animation, then still.
    const names = ['a', 'a', 'b', 'b', 'b', 'b', 'b', 'b', 'b', 'b']
    const images = { a: gray([1, 1]), b: gray([2, 2]) }
    // Each screenshot takes 10 ms on a fake clock. On the real clock, a busy
    // machine can stretch the pause past 25 ms, and the wait stops in it.
    let now = 0
    const clock = vi.spyOn(Date, 'now').mockImplementation(() => now)
    onTestFinished(() => clock.mockRestore())
    const timed = () => {
      const frames = source(names, images)
      return {
        ...frames,
        take: () => {
          now += 10
          return frames.take()
        },
      }
    }

    expect(await waitForStill(timed(), NOW)).toMatchObject({
      still: true,
      frames: 2,
    })

    // Past the pause (2 screenshots) and the change (the 3rd), then 3 more:
    // 30 ms of still.
    expect(await waitForStill(timed(), { ...NOW, stillFor: 25 })).toEqual({
      still: true,
      frames: 6,
      ms: 60,
    })
  })

  it('takes two screenshots at least, and stops at the timeout', async () => {
    const frames = source(['a', 'b', 'c'], {
      a: gray([1, 1]),
      b: gray([2, 2]),
      c: gray([1, 2]),
    })

    expect(
      await waitForStill(frames, { timeout: 0, interval: 0 }),
    ).toMatchObject({ still: false, frames: 2 })
  })

  it('stops with cancelled before the next screenshot', async () => {
    const controller = new AbortController()
    const frames = source(['a', 'b', 'c'], {
      a: gray([1, 1]),
      b: gray([2, 2]),
      c: gray([1, 2]),
    })
    const take = frames.take
    let taken = 0
    frames.take = async () => {
      taken += 1
      if (taken === 2) controller.abort()
      return take()
    }

    await expect(
      waitForStill(frames, { ...NOW, signal: controller.signal }),
    ).rejects.toMatchObject({ code: 'cancelled' })
    expect(taken).toBe(2)
  })
})

describe('screenStillFor', () => {
  it('gives 1 s, or half of a shorter timeout', () => {
    expect(screenStillFor(10_000)).toBe(1000)
    expect(screenStillFor(500)).toBe(250)
  })
})

describe('settleScreen', () => {
  it('asks for 1 s of still, and gives no warning when the screen keeps still', async () => {
    const asked: unknown[] = []

    expect(
      await settleScreen(async (options) => {
        asked.push(options)
        return { still: true, frames: 5, ms: 1000 }
      }),
    ).toEqual([])
    expect(asked).toEqual([
      expect.objectContaining({ timeout: 10_000, stillFor: 1000 }),
    ])
  })

  it('gives a warning, not an error, when the screen moves or loupe cannot see it', async () => {
    expect(
      await settleScreen(async () => ({
        still: false,
        frames: 40,
        ms: 10_000,
      })),
    ).toEqual([
      expect.stringMatching(
        /^The app showed the screen, but it didn't stay the same for 1 s in 10 s/,
      ),
    ])
    expect(
      await settleScreen(async () => {
        throw new LoupeError('tool_failed', 'screencap exited with code 1.')
      }),
    ).toEqual([
      "The app showed the screen, but loupe couldn't see whether it keeps still: screencap exited with code 1.",
    ])
  })

  it('stops on a cancel', async () => {
    await expect(
      settleScreen(async () => {
        throw new LoupeError('cancelled', 'The call was cancelled.')
      }),
    ).rejects.toMatchObject({ code: 'cancelled' })
  })
})

describe('waitForElement', () => {
  it('reads past a transient error, and keeps the last one for the message', async () => {
    let reads = 0
    const slow = new LoupeError(
      'timeout',
      "adb didn't finish in 30 s, so loupe stopped it.",
      { transient: true },
    )
    const found = await waitForElement(async () => {
      reads += 1
      if (reads === 1) throw slow
      return reads === 3 ? { type: 'button', frame: INNER } : undefined
    }, NOW)

    expect(found).toMatchObject({ reads: 3, element: { type: 'button' } })

    const never = await waitForElement(
      async () => {
        throw slow
      },
      { timeout: 0, interval: 0 },
    )
    expect(never.lastError).toBe(slow)
  })

  it('stops at an error that is not transient', async () => {
    await expect(
      waitForElement(async () => {
        throw new LoupeError('tool_failed', 'adb exited with code 1.')
      }, NOW),
    ).rejects.toMatchObject({ code: 'tool_failed' })
  })

  describe('an app that stops', () => {
    const stopped = new LoupeError(
      'app_not_in_front',
      "host.exp.Exponent isn't in front of iPhone 16 Pro: its state is notRunning. Open it, then try again.",
      { stopped: true },
    )

    it('ends the wait at once when the app stops after a read of its screen', async () => {
      let reads = 0
      await expect(
        waitForElement(
          async () => {
            reads += 1
            if (reads === 1) return undefined
            throw stopped
          },
          { timeout: 60_000, interval: 0 },
        ),
      ).rejects.toMatchObject({
        code: 'app_not_in_front',
        message: `The app stopped during the wait, after loupe read its screen, so the wait ends: the app can have crashed. ${stopped.message}`,
      })
      expect(reads).toBe(2)
    })

    it('goes on past a stopped app before any read: a link can still start it', async () => {
      let reads = 0
      const found = await waitForElement(async () => {
        reads += 1
        if (reads === 1) throw stopped
        return { type: 'button', frame: INNER }
      }, NOW)

      expect(found).toMatchObject({ reads: 2, element: { type: 'button' } })
    })
  })
})

describe('waitForChange', () => {
  it('stops at the first screenshot that differs inside the region', async () => {
    const frames = source(['a', 'a', 'b'], { a: gray(), b: gray([1, 1]) })

    expect(await waitForChange(frames, Buffer.from('a'), NOW)).toMatchObject({
      changed: true,
      frames: 3,
    })
    // Equal PNG bytes need no decode.
    expect(frames.decodes()).toBe(2)
  })

  it('takes a change outside the region as no change, and stops at the timeout', async () => {
    // Only the clock in the status bar changes.
    const frames = source(['b'], { a: gray(), b: gray([0, 0]) })

    expect(
      await waitForChange(frames, Buffer.from('a'), {
        timeout: 0,
        interval: 0,
      }),
    ).toMatchObject({ changed: false, frames: 1 })
  })
})

describe('takeScreenBefore', () => {
  it('waits for a change from the screen that it took', async () => {
    const frames = source(['a', 'a', 'b'], { a: gray(), b: gray([1, 1]) })

    const before = await takeScreenBefore(frames, NOW)

    expect(await before?.changed()).toMatchObject({
      changed: true,
      frames: 2,
    })
  })

  it('gives none while another app is in front', async () => {
    const frames = source([], {})
    frames.take = async () => {
      throw new LoupeError('app_not_in_front', 'Another app is in front.')
    }

    expect(await takeScreenBefore(frames, NOW)).toBeUndefined()
  })

  it('gives the other errors', async () => {
    const frames = source([], {})
    frames.take = async () => {
      throw new LoupeError('tool_failed', 'screencap failed.')
    }

    await expect(takeScreenBefore(frames, NOW)).rejects.toMatchObject({
      code: 'tool_failed',
    })
  })
})

describe('waitForElement', () => {
  const element = {
    type: 'android.widget.TextView',
    text: 'Title',
    frame: { x: 0, y: 0, width: 10, height: 10 },
  }

  it('reads past "not yet" errors until the element comes', async () => {
    const reads = [
      () => {
        throw new LoupeError('not_idle', 'Still moving.')
      },
      () => {
        throw new LoupeError('app_not_in_front', 'Not in front yet.')
      },
      () => undefined,
      () => element,
    ]
    let read = 0

    expect(
      await waitForElement(async () => reads[read++]!(), NOW),
    ).toMatchObject({ element, reads: 4 })
  })

  it('stops at another error', async () => {
    await expect(
      waitForElement(async () => {
        throw new LoupeError('tool_failed', 'adb is gone.')
      }, NOW),
    ).rejects.toMatchObject({ code: 'tool_failed' })
  })

  it('stops with cancelled before the next read', async () => {
    const controller = new AbortController()
    let reads = 0

    await expect(
      waitForElement(
        async () => {
          reads += 1
          controller.abort()
          return undefined
        },
        { ...NOW, signal: controller.signal },
      ),
    ).rejects.toMatchObject({ code: 'cancelled' })
    expect(reads).toBe(1)
  })

  it('gives no element at the timeout, with the last error it went past', async () => {
    const result = await waitForElement(
      async () => {
        throw new LoupeError('not_idle', 'Still moving.')
      },
      { timeout: 0, interval: 0 },
    )

    expect(result).toMatchObject({ reads: 1 })
    expect(result.element).toBeUndefined()
    expect(noElement('text "Title"', result)).toMatch(
      /^no element with the text "Title" came on the screen in \d+ ms \(1 reads\)\. The last read said: Still moving\.$/,
    )
  })

  it('drops an error that a later read passed, so the message quotes no older read', async () => {
    let reads = 0
    const result = await waitForElement(
      async () => {
        reads += 1
        if (reads === 1) {
          throw new LoupeError(
            'app_not_in_front',
            'Safari runs in front of iPhone 16 Pro, but has no window after 5 s.',
          )
        }
        return undefined
      },
      { timeout: 20, interval: 1 },
    )

    expect(result.reads).toBeGreaterThan(1)
    expect(result.lastError).toBeUndefined()
    expect(noElement('text "Title"', result)).toMatch(
      /^no element with the text "Title" came on the screen in \d+ ms \(\d+ reads\)\.$/,
    )
  })
})

describe('waitAfter with the tree from before the touch', () => {
  const tree = [
    {
      type: 'cell',
      label: 'notes.txt',
      frame: { x: 0, y: 0, width: 100, height: 200 },
    },
  ]
  const failWith = (last: Partial<ElementResult>) =>
    waitAfter(
      {
        element: async () => ({ reads: 2, ms: 500, ...last }),
        still: async () => ({ still: true, frames: 2, ms: 0 }),
        treeBefore: tree,
      },
      { waitText: 'Picked' },
      'tap',
    )

  it('says what to do when the last read gave the same tree', async () => {
    await expect(failWith({ tree: structuredClone(tree) })).rejects.toThrow(
      'The tap ran, but no element with the text "Picked" came on the screen in 500 ms (2 reads). The tree is the same as before the tap, so the tap may have done nothing. Take a screenshot: when the element has more than one part, such as an icon and a name, touch another part by its point.',
    )
  })

  it('says nothing about the tree when the last read failed', async () => {
    await expect(
      failWith({
        tree: structuredClone(tree),
        lastError: new LoupeError('not_idle', 'The screen moves.'),
      }),
    ).rejects.toThrow(/\(2 reads\)\. The last read said: The screen moves\.$/)
  })
})

describe('the words', () => {
  it('says why the screen is not still', () => {
    expect(notStill({ still: false, frames: 7, ms: 10_012 })).toBe(
      "the screen didn't keep still in 10012 ms (7 screenshots). An animation that never stops can cause this; take a screenshot instead.",
    )
  })

  it('describes the wait after an action', () => {
    const element = {
      type: 'android.widget.TextView',
      text: 'Title',
      frame: { x: 0, y: 0, width: 10, height: 10 },
    }

    expect(describeWaited({ ms: 1234, frames: 3 })).toBe(
      'waited 1.23 s until still (3 screenshots)',
    )
    expect(describeWaited({ ms: 3300, reads: 2, element, frames: 2 })).toBe(
      'waited 3.3 s for "Title" (2 reads), then until still (2 screenshots)',
    )
    expect(withWaited('Tapped', { ms: 500, frames: 2 })).toBe(
      'Tapped\nThen waited 0.5 s until still (2 screenshots).',
    )
    expect(withWaited('Tapped', undefined)).toBe('Tapped')
  })
})

describe('untilElapsed', () => {
  it('returns only once the time has passed on the clock of Date.now', async () => {
    for (const ms of [1, 5, 20]) {
      const start = Date.now()
      await untilElapsed(start, ms)
      expect(Date.now() - start).toBeGreaterThanOrEqual(ms)
    }
  })

  it('returns at once when the time has already passed', async () => {
    // Not a time limit: a busy machine can stall a test past any limit. A
    // return with no sleep comes before the next callback of setImmediate.
    const returned = untilElapsed(Date.now() - 1000, 500).then(() => 'returned')
    const next = new Promise<string>((resolve) =>
      setImmediate(() => resolve('setImmediate')),
    )

    expect(await Promise.race([returned, next])).toBe('returned')
  })
})
