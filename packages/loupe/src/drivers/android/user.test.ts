import { describe, expect, it } from 'vitest'
import { LoupeError } from '../../core/errors'
import { parseUserState, readUserState } from './user'

describe('parseUserState', () => {
  it('reads the state of the user', () => {
    expect(parseUserState('BOOTING\n')).toBe('BOOTING')
    expect(parseUserState('RUNNING_UNLOCKED\n')).toBe('RUNNING_UNLOCKED')
    expect(
      parseUserState(
        '[UserState: id=0, state=RUNNING_LOCKED, lastState=BOOTING]\n',
      ),
    ).toBe('RUNNING_LOCKED')
  })

  it('gives undefined for another answer', () => {
    expect(parseUserState('User is not started: 0\n')).toBeUndefined()
    expect(parseUserState('')).toBeUndefined()
  })
})

describe('readUserState', () => {
  it('asks am for the state of user 0', async () => {
    const asked: string[][] = []
    const state = await readUserState({
      text: async (args) => {
        asked.push([...args])
        return 'RUNNING_UNLOCKING\n'
      },
    })

    expect(state).toBe('RUNNING_UNLOCKING')
    expect(asked).toEqual([['shell', 'am', 'get-started-user-state', '0']])
  })

  it('gives undefined when adb fails', async () => {
    const state = await readUserState({
      text: async () => {
        throw new LoupeError('tool_failed', 'adb failed.')
      },
    })

    expect(state).toBeUndefined()
  })
})
