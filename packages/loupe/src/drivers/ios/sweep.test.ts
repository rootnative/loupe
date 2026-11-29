import { describe, expect, it } from 'vitest'
import { byCommand, fakeContext } from '../../testing/fake-exec'
import { fakeRunner } from '../../testing/ios-runner'
import { type IosTarget } from '../select'
import { iosSweepDriver } from './sweep'

const TARGET: IosTarget = {
  udid: 'AAAAAAAA-0000-4000-8000-000000000001',
  name: 'iPhone 16 Pro',
  os: 'iOS 18.6',
}
const SAFARI = 'com.apple.mobilesafari'
const APPEARANCE = `xcrun simctl ui ${TARGET.udid} appearance`
const TIMING = { waitTimeout: 1000 }

const display = (orientation: string, width: number, height: number) => ({
  orientation,
  state: 'runningForeground',
  frame: { x: 0, y: 0, width, height },
  scale: 3,
})

describe('iosSweepDriver', () => {
  it('reads the look: the device orientation and the appearance', async () => {
    const { context } = fakeContext(
      byCommand({ [APPEARANCE]: { stdout: 'dark\n' } }),
    )
    const { runner } = fakeRunner({ orientation: { orientation: 'unknown' } })
    const driver = iosSweepDriver(context, runner, TARGET, SAFARI, [], TIMING)

    expect(await driver.look()).toEqual({
      orientation: 'portrait',
      theme: 'dark',
    })
  })

  it('turns the screen only when it differs', async () => {
    const { context } = fakeContext(byCommand({}))
    const { runner, requests } = fakeRunner({
      // The check of each rotate, then rotateIos's own read before and
      // after its turn.
      display: [
        display('landscapeLeft', 874, 402),
        display('landscapeLeft', 874, 402),
        display('landscapeLeft', 874, 402),
        display('portrait', 402, 874),
      ],
    })
    const driver = iosSweepDriver(context, runner, TARGET, SAFARI, [], TIMING)

    await driver.rotate('landscape-left')
    expect(requests.filter(({ cmd }) => cmd === 'orientation')).toEqual([])

    await driver.rotate('portrait')
    expect(requests.filter(({ cmd }) => cmd === 'orientation')).toEqual([
      { cmd: 'orientation', set: 'portrait' },
    ])
  })

  it('stops the app for a reload, so the next link starts it', async () => {
    const { context, calls } = fakeContext(
      byCommand({ [`xcrun simctl terminate ${TARGET.udid} ${SAFARI}`]: {} }),
    )
    const { runner } = fakeRunner({})
    const driver = iosSweepDriver(context, runner, TARGET, SAFARI, [], TIMING)

    await driver.reload()
    expect(calls.map(({ args }) => args.join(' '))).toEqual([
      `simctl terminate ${TARGET.udid} ${SAFARI}`,
    ])
  })

  it('puts the device orientation and the appearance back', async () => {
    const { context, calls } = fakeContext(
      byCommand({
        [APPEARANCE]: [{ stdout: 'dark\n' }, { stdout: 'light\n' }],
        [`${APPEARANCE} light`]: {},
      }),
    )
    const { runner, requests } = fakeRunner({
      orientation: { orientation: 'landscapeLeft' },
    })
    const driver = iosSweepDriver(context, runner, TARGET, SAFARI, [], TIMING)

    expect(
      await driver.restore(
        { orientation: 'portrait', theme: 'light' },
        { orientation: true, theme: true, direction: false },
      ),
    ).toEqual([])
    expect(requests).toContainEqual({ cmd: 'orientation', set: 'portrait' })
    expect(calls.map(({ args }) => args.slice(3).join(' '))).toContain(
      'appearance light',
    )
  })

  it('gives unsupported for a direction, which comes with the Expo helpers', async () => {
    const { context } = fakeContext(byCommand({}))
    const { runner } = fakeRunner({})
    const driver = iosSweepDriver(context, runner, TARGET, SAFARI, [], TIMING)

    await expect(driver.setDirection('rtl')).rejects.toMatchObject({
      code: 'unsupported',
    })
  })
})
