import { afterEach, describe, expect, it, vi } from 'vitest'
import { z } from 'zod'
import { fakeContext } from '../testing/fake-exec'
import { createRegistry, defineCommand, outputJsonSchema } from './command'
import { LoupeError } from './errors'
import { runCommand } from './run-command'

const double = defineCommand({
  name: 'double',
  summary: 'Doubles a number',
  input: z.object({ value: z.number() }),
  output: z.object({ result: z.number() }),
  run: ({ value }) => ({ result: value * 2 }),
})

const greet = defineCommand({
  name: 'greet-user',
  summary: 'Says hello',
  input: z.object({ name: z.string().default('you') }),
  output: z.object({ text: z.string() }),
  run: async ({ name }) => ({ text: `Hello, ${name}` }),
})

describe('createRegistry', () => {
  it('lists the commands and finds one by name', () => {
    const registry = createRegistry([double, greet])

    expect(registry.list().map((command) => command.name)).toEqual([
      'double',
      'greet-user',
    ])
    expect(registry.get('double')).toBe(double)
    expect(registry.get('missing')).toBeUndefined()
  })

  it('refuses two commands with the same name', () => {
    expect(() => createRegistry([double, double])).toThrow(
      'Two commands have the name "double".',
    )
  })

  it.each(['OpenUrl', 'open_url', '-open', 'open-', '1tap', ''])(
    'refuses the name "%s"',
    (name) => {
      expect(() => createRegistry([{ ...double, name }])).toThrow(
        'must be kebab case',
      )
    },
  )
})

describe('runCommand', () => {
  const registry = createRegistry([double, greet])

  it('returns the data of a command that passes', async () => {
    expect(await runCommand(registry, 'double', { value: 21 })).toEqual({
      ok: true,
      command: 'double',
      data: { result: 42 },
    })
  })

  it('applies the defaults of the input schema', async () => {
    expect(await runCommand(registry, 'greet-user', {})).toEqual({
      ok: true,
      command: 'greet-user',
      data: { text: 'Hello, you' },
    })
  })

  it('passes the context to the command', async () => {
    const readTool = defineCommand({
      name: 'read-tool',
      summary: 'Reads a tool and a variable',
      input: z.object({}),
      output: z.object({ out: z.string(), home: z.string().optional() }),
      run: async (_input, { exec, env }) => ({
        out: (await exec('tool', ['--print'])).stdout.toString(),
        home: env.TOOL_HOME,
      }),
    })
    const { context, calls } = fakeContext(() => ({ stdout: 'printed' }), {
      TOOL_HOME: '/opt/tool',
    })

    expect(
      await runCommand(createRegistry([readTool]), 'read-tool', {}, context),
    ).toEqual({
      ok: true,
      command: 'read-tool',
      data: { out: 'printed', home: '/opt/tool' },
    })
    expect(calls).toEqual([{ file: 'tool', args: ['--print'] }])
  })

  it('fails for a command that does not exist', async () => {
    expect(await runCommand(registry, 'fly', {})).toEqual({
      ok: false,
      command: 'fly',
      error: { code: 'unknown_command', message: '"fly" is not a command.' },
    })
  })

  it('names the field of an invalid input', async () => {
    const result = await runCommand(registry, 'double', { value: 'two' })

    expect(result).toMatchObject({
      ok: false,
      command: 'double',
      error: { code: 'invalid_input' },
    })
    expect(result.ok === false && result.error.message).toMatch(/^value: /)
  })

  it('keeps the code of a LoupeError', async () => {
    const broken = defineCommand({
      ...double,
      name: 'broken',
      run: () => {
        throw new LoupeError('invalid_input', 'The value is too large.')
      },
    })

    expect(
      await runCommand(createRegistry([broken]), 'broken', { value: 1 }),
    ).toEqual({
      ok: false,
      command: 'broken',
      error: { code: 'invalid_input', message: 'The value is too large.' },
    })
  })

  it('reports any other error as internal', async () => {
    const broken = defineCommand({
      ...double,
      name: 'broken',
      run: async () => {
        throw new Error('boom')
      },
    })

    expect(
      await runCommand(createRegistry([broken]), 'broken', { value: 1 }),
    ).toEqual({
      ok: false,
      command: 'broken',
      error: { code: 'internal', message: 'boom' },
    })
  })

  it('refuses a result that the output schema does not accept', async () => {
    const broken = defineCommand({
      ...double,
      name: 'broken',
      run: () => ({ result: 'four' }) as unknown as { result: number },
    })

    expect(
      await runCommand(createRegistry([broken]), 'broken', { value: 1 }),
    ).toMatchObject({
      ok: false,
      command: 'broken',
      error: { code: 'invalid_output' },
    })
  })

  it('gives the start time of the iOS runner in the data, and tells the caller', async () => {
    const starting = defineCommand({
      ...double,
      name: 'starting',
      run: ({ value }, context) => {
        context.runnerStarted?.(1500)
        return { result: value * 2 }
      },
    })
    const registry = createRegistry([starting, double])
    const told: number[] = []
    const { context } = fakeContext(() => ({}))

    expect(
      await runCommand(
        registry,
        'starting',
        { value: 2 },
        {
          ...context,
          runnerStarted: (ms) => told.push(ms),
        },
      ),
    ).toEqual({
      ok: true,
      command: 'starting',
      data: { result: 4, runnerStartMs: 1500 },
    })
    expect(told).toEqual([1500])
    expect(await runCommand(registry, 'double', { value: 2 })).toEqual({
      ok: true,
      command: 'double',
      data: { result: 4 },
    })
  })

  it('puts the start time of the iOS runner in the output schema of each command', () => {
    expect(outputJsonSchema(double)).toMatchObject({
      properties: {
        result: { type: 'number' },
        runnerStartMs: { type: 'number' },
      },
      required: ['result'],
      additionalProperties: false,
    })
  })
})

describe('runCommand, a cancelled call', () => {
  it("doesn't start a command whose call was cancelled while it waited", async () => {
    let ran = false
    const watched = defineCommand({
      ...double,
      name: 'watched',
      run: ({ value }) => {
        ran = true
        return { result: value }
      },
    })
    const controller = new AbortController()
    controller.abort()
    const { context } = fakeContext(() => undefined)

    expect(
      await runCommand(
        createRegistry([watched]),
        'watched',
        { value: 1 },
        { ...context, signal: controller.signal },
      ),
    ).toMatchObject({ ok: false, error: { code: 'cancelled' } })
    expect(ran).toBe(false)
  })
})

describe('runCommand, a slow failure', () => {
  afterEach(() => {
    vi.useRealTimers()
  })

  const BUSY = { average: 38.4, cpus: 8 }
  const CALM = { average: 3, cpus: 8 }

  /** A command that fails with `code` after `ms` and a runner start. */
  function failing(code: 'timeout' | 'cancelled' | 'tool_failed', ms = 0) {
    return defineCommand({
      ...double,
      name: 'failing',
      run: (_input, context) => {
        if (ms > 0) {
          context.runnerStarted?.(245_000)
          vi.setSystemTime(Date.now() + ms)
        }
        throw new LoupeError(code, 'It failed.')
      },
    })
  }

  async function messageOf(
    command: ReturnType<typeof failing>,
    load: { average: number; cpus: number },
  ) {
    const { context } = fakeContext(() => undefined)
    const result = await runCommand(
      createRegistry([command]),
      'failing',
      { value: 1 },
      { ...context, hostLoad: () => load },
    )
    return result.ok ? undefined : result.error.message
  }

  it('gives the time of a long call, the runner start in it, and a busy computer', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })

    expect(await messageOf(failing('tool_failed', 312_000), BUSY)).toBe(
      'It failed. This call ran 312 s, 245 s of it to start the iOS runner. The load average of this computer is 38, with 8 CPUs. A busy computer makes the devices, the iOS runner and Metro slow.',
    )
  })

  it('names a busy computer in a quick timeout', async () => {
    expect(await messageOf(failing('timeout'), BUSY)).toBe(
      'It failed. The load average of this computer is 38, with 8 CPUs. A busy computer makes the devices, the iOS runner and Metro slow.',
    )
  })

  it('adds nothing to a quick failure on a calm computer', async () => {
    expect(await messageOf(failing('timeout'), CALM)).toBe('It failed.')
    expect(await messageOf(failing('tool_failed'), BUSY)).toBe('It failed.')
  })

  it('adds nothing to a cancel', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })

    expect(await messageOf(failing('cancelled', 312_000), BUSY)).toBe(
      'It failed.',
    )
  })
})
