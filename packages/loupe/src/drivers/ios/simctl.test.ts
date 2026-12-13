import { setTimeout as sleep } from 'node:timers/promises'
import { describe, expect, it } from 'vitest'
import { type ProgressUpdate } from '../../core/context'
import { LoupeError } from '../../core/errors'
import { fakeContext } from '../../testing/fake-exec'
import { type IosTarget } from '../select'
import {
  APP_CONTAINER_TIMEOUT_MS,
  createSimctl,
  readAppContainer,
} from './simctl'

const TARGET: IosTarget = {
  udid: 'AAAAAAAA-0000-4000-8000-000000000001',
  name: 'iPhone 16 Pro',
  os: 'iOS 18.6',
}

describe('createSimctl', () => {
  it('names the subcommand when xcrun passes its limit, and not the other arguments', async () => {
    const { context } = fakeContext(
      () => {
        throw new LoupeError(
          'timeout',
          "xcrun didn't finish in 30 s, so loupe stopped it.",
          { transient: true },
        )
      },
      {},
      'darwin',
    )
    const udid = 'AAAAAAAA-0000-4000-8000-000000000001'

    const error = await createSimctl(context)
      .text(['get_app_container', udid, 'host.exp.Exponent'])
      .then(
        () => {
          throw new Error('simctl gave an answer')
        },
        (failure: unknown) => failure as LoupeError,
      )

    expect(error).toMatchObject({
      code: 'timeout',
      transient: true,
      message:
        "xcrun simctl get_app_container didn't finish in 30 s, so loupe stopped it. A simulator that just booted, or a busy Mac, can be this slow: a second try often works.",
    })
    expect(error.message).not.toContain(udid)
  })

  it('says to install Xcode when there is no xcrun', async () => {
    const { context } = fakeContext(
      () => {
        throw new LoupeError('tool_missing', 'loupe can\'t find "xcrun".')
      },
      {},
      'darwin',
    )

    await expect(createSimctl(context).text(['list'])).rejects.toMatchObject({
      code: 'tool_missing',
      message: "loupe can't find xcrun. Install Xcode, then try again.",
    })
  })
})

describe('readAppContainer', () => {
  it('gives simctl more than the 30 s of a tool call', async () => {
    const { context, calls } = fakeContext(
      () => ({ stdout: '/path/Data/Application/1234\n' }),
      {},
      'darwin',
    )

    expect(
      await readAppContainer(context, TARGET, 'host.exp.Exponent', {
        data: true,
      }),
    ).toBe('/path/Data/Application/1234')
    expect(calls).toEqual([
      {
        file: 'xcrun',
        args: [
          'simctl',
          'get_app_container',
          TARGET.udid,
          'host.exp.Exponent',
          'data',
        ],
        options: { timeout: APP_CONTAINER_TIMEOUT_MS },
      },
    ])
    expect(APP_CONTAINER_TIMEOUT_MS).toBeGreaterThan(30_000)
  })

  it('sends progress notes under 1 while simctl runs, and none after', async () => {
    const notes: ProgressUpdate[] = []
    const { context } = fakeContext(() => ({}), {}, 'darwin')
    const slow = {
      ...context,
      exec: async () => {
        await sleep(80)
        return {
          code: 0,
          stdout: Buffer.from('/path/Exponent.app\n'),
          stderr: Buffer.from(''),
        }
      },
      progress: (update: ProgressUpdate) => notes.push(update),
    }

    await readAppContainer(slow, TARGET, 'host.exp.Exponent', {
      noteEvery: 20,
    })
    const count = notes.length
    await sleep(60)

    expect(count).toBeGreaterThan(0)
    expect(notes).toHaveLength(count)
    for (const note of notes) {
      expect(note.progress).toBeGreaterThan(0)
      expect(note.progress).toBeLessThan(1)
      expect(note.message).toMatch(
        /^simctl looks for the folder of host\.exp\.Exponent on iPhone 16 Pro: \d+ s so far\./,
      )
    }
  })
})
