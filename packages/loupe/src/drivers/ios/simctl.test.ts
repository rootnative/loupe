import { describe, expect, it } from 'vitest'
import { LoupeError } from '../../core/errors'
import { fakeContext } from '../../testing/fake-exec'
import { createSimctl } from './simctl'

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
