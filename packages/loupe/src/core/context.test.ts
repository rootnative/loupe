import { describe, expect, it } from 'vitest'
import { busyNote, type CommandContext, localFetch } from './context'

describe('localFetch', () => {
  it.each([
    'https://example.com/',
    'http://192.168.1.5:8081/status',
    'https://abc-anonymous-8081.exp.direct/index.bundle',
  ])('refuses %s: loupe calls only this machine', async (url) => {
    await expect(localFetch(url)).rejects.toMatchObject({
      code: 'internal',
      message: expect.stringContaining(new URL(url).host),
    })
  })
})

describe('busyNote', () => {
  const withLoad = (average: number, cpus: number) =>
    ({ hostLoad: () => ({ average, cpus }) }) as unknown as CommandContext

  it('names a computer with a load average of 2 or more for each CPU', () => {
    expect(busyNote(withLoad(16, 8))).toBe(
      'The load average of this computer is 16, with 8 CPUs. A busy computer makes the devices, the iOS runner and Metro slow.',
    )
  })

  it('names no calm computer, and none with no load', () => {
    expect(busyNote(withLoad(15.9, 8))).toBeUndefined()
    expect(busyNote(withLoad(0, 0))).toBeUndefined()
    expect(busyNote({} as CommandContext)).toBeUndefined()
  })
})
