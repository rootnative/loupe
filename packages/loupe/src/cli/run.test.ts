import { describe, expect, it } from 'vitest'
import { z } from 'zod'
import pkg from '../../package.json'
import { createRegistry, defineCommand } from '../core/command'
import { throwIfCancelled } from '../core/errors'
import { fakeContext, missingTool } from '../testing/fake-exec'
import { EXIT_CANCELLED, EXIT_FAILED, EXIT_OK, EXIT_USAGE, run } from './run'

function capture(isTTY = false) {
  const out: string[] = []
  const err: string[] = []
  return {
    out,
    err,
    io: {
      out: (text: string) => out.push(text),
      err: (text: string) => err.push(text),
      isTTY,
    },
  }
}

const move = defineCommand({
  name: 'move',
  summary: 'Moves a thing',
  input: z.object({ to: z.string(), steps: z.number().default(1) }),
  output: z.object({ text: z.string() }),
  positionals: ['to'],
  run: ({ to, steps }) => {
    if (to === 'nowhere') throw new Error('No such place.')
    return { text: `${to} in ${steps}` }
  },
  format: (data) => `Moved: ${data.text}`,
})

const raw = defineCommand({
  name: 'raw',
  summary: 'Has no text format',
  input: z.object({}),
  output: z.object({ value: z.number() }),
  run: () => ({ value: 7 }),
})

const registry = createRegistry([move, raw])

describe('run, without a command', () => {
  it.each(['--version', '-v'])('prints the version for %s', async (flag) => {
    const { io, out, err } = capture()

    expect(await run([flag], io)).toBe(EXIT_OK)
    expect(out).toEqual([pkg.version])
    expect(err).toEqual([])
  })

  it.each([[[]], [['--help']], [['-h']]])(
    'lists the commands for %j',
    async (argv) => {
      const { io, out } = capture()

      expect(await run(argv, io, registry)).toBe(EXIT_OK)
      expect(out.join('\n')).toContain('Usage: loupe <command>')
      expect(out.join('\n')).toMatch(/move\s+Moves a thing/)
    },
  )
})

describe('run, JSON output', () => {
  it('prints the result as JSON when the output is not a terminal', async () => {
    const { io, out } = capture(false)

    expect(await run(['move', 'home', '--steps', '3'], io, registry)).toBe(
      EXIT_OK,
    )
    expect(out.map((line) => JSON.parse(line))).toEqual([
      { ok: true, command: 'move', data: { text: 'home in 3' } },
    ])
  })

  it('prints JSON in a terminal with --json, before or after the command', async () => {
    for (const argv of [
      ['--json', 'move', 'home'],
      ['move', 'home', '--json'],
    ]) {
      const { io, out } = capture(true)

      expect(await run(argv, io, registry)).toBe(EXIT_OK)
      expect(JSON.parse(out[0] ?? '')).toMatchObject({ ok: true })
    }
  })

  it('prints a failure as JSON on stdout, with exit code 1', async () => {
    const { io, out, err } = capture()

    expect(await run(['move', 'nowhere'], io, registry)).toBe(EXIT_FAILED)
    expect(JSON.parse(out[0] ?? '')).toEqual({
      ok: false,
      command: 'move',
      error: { code: 'internal', message: 'No such place.' },
    })
    expect(err).toEqual([])
  })

  it('runs the command with the context, and exits with 1 for a missing tool', async () => {
    const callTool = defineCommand({
      name: 'call-tool',
      summary: 'Calls a tool',
      input: z.object({}),
      output: z.object({}),
      run: async (_input, { exec }) => {
        await exec('tool', [])
        return {}
      },
    })
    const { context, calls } = fakeContext(({ file }) => {
      throw missingTool(file)
    })
    const { io, out } = capture()

    expect(
      await run(['call-tool'], io, createRegistry([callTool]), context),
    ).toBe(EXIT_FAILED)
    expect(JSON.parse(out[0] ?? '')).toEqual({
      ok: false,
      command: 'call-tool',
      error: { code: 'tool_missing', message: 'loupe can\'t find "tool".' },
    })
    expect(calls).toHaveLength(1)
  })

  it.each([
    ['a command that does not exist', ['fly'], 'unknown_command'],
    ['a flag that does not exist', ['move', 'home', '--fast'], 'invalid_input'],
    ['a missing required field', ['move'], 'invalid_input'],
    ['a wrong type', ['move', 'home', '--steps', 'two'], 'invalid_input'],
    ['one argument too many', ['move', 'home', 'again'], 'invalid_input'],
  ])('exits with 2 for %s', async (_case, argv, code) => {
    const { io, out } = capture()

    expect(await run(argv, io, registry)).toBe(EXIT_USAGE)
    expect(JSON.parse(out[0] ?? '')).toMatchObject({
      ok: false,
      error: { code },
    })
  })
})

describe('run, text output', () => {
  it('prints the text format in a terminal', async () => {
    const { io, out } = capture(true)

    expect(await run(['move', '--to', 'home'], io, registry)).toBe(EXIT_OK)
    expect(out).toEqual(['Moved: home in 1'])
  })

  it('prints text through a pipe with --no-json', async () => {
    const { io, out } = capture(false)

    expect(await run(['move', 'home', '--no-json'], io, registry)).toBe(EXIT_OK)
    expect(out).toEqual(['Moved: home in 1'])
  })

  it('prints the data when the command has no text format', async () => {
    const { io, out } = capture(true)

    expect(await run(['raw'], io, registry)).toBe(EXIT_OK)
    expect(JSON.parse(out.join('\n'))).toEqual({ value: 7 })
  })

  it('says when the iOS runner started first, in text and in JSON', async () => {
    const starting = defineCommand({
      ...move,
      name: 'starting',
      run: (input, context) => {
        context.runnerStarted?.(262_400)
        return { text: `${input.to} in ${input.steps}` }
      },
    })
    const startingRegistry = createRegistry([starting])

    const text = capture(true)
    expect(await run(['starting', 'home'], text.io, startingRegistry)).toBe(
      EXIT_OK,
    )
    expect(text.out).toEqual([
      'Moved: home in 1',
      'The iOS runner started first, in 262 s. The times above leave that out.',
    ])

    const json = capture(false)
    expect(await run(['starting', 'home'], json.io, startingRegistry)).toBe(
      EXIT_OK,
    )
    expect(JSON.parse(json.out.join(''))).toMatchObject({
      data: { text: 'home in 1', runnerStartMs: 262_400 },
    })
  })

  it('prints a failure on stderr', async () => {
    const { io, out, err } = capture(true)

    expect(await run(['move', 'nowhere'], io, registry)).toBe(EXIT_FAILED)
    expect(out).toEqual([])
    expect(err).toEqual(['loupe move: No such place.'])
  })

  it('points to the help after a usage error', async () => {
    const { io, err } = capture(true)

    expect(await run(['fly'], io, registry)).toBe(EXIT_USAGE)
    expect(err[0]).toBe('loupe fly: "fly" is not a command.')
    expect(err[1]).toContain('loupe --help')
  })

  it('prints the help of one command', async () => {
    const { io, out } = capture(true)

    expect(await run(['move', '--help'], io, registry)).toBe(EXIT_OK)
    expect(out.join('\n')).toContain('Usage: loupe move <to> [options]')
    expect(out.join('\n')).toMatch(/--steps <number>\s+\(default: 1\)/)
  })
})

describe('run, Ctrl-C', () => {
  it('lets the command stop, and exits with 130', async () => {
    let interrupt = () => {}
    let listening = true
    const halt = defineCommand({
      name: 'halt',
      summary: 'Stops at a Ctrl-C',
      input: z.object({}),
      output: z.object({}),
      run: (_input, { signal }) => {
        interrupt()
        throwIfCancelled(signal)
        return {}
      },
    })
    const { io, out, err } = capture()
    const onInterrupt = (listener: () => void) => {
      interrupt = listener
      return () => {
        listening = false
      }
    }

    expect(
      await run(['halt'], { ...io, onInterrupt }, createRegistry([halt])),
    ).toBe(EXIT_CANCELLED)
    expect(JSON.parse(out[0] ?? '')).toMatchObject({
      ok: false,
      error: { code: 'cancelled' },
    })
    expect(err).toEqual([
      'loupe halt: stopping at the next safe point. Press Ctrl-C again to quit now.',
    ])
    expect(listening).toBe(false)
  })
})

describe('run, progress', () => {
  const steps = defineCommand({
    name: 'steps',
    summary: 'Sends its progress',
    input: z.object({}),
    output: z.object({ done: z.boolean() }),
    run: (_input, { progress }) => {
      progress?.({ progress: 0.25, message: 'The iOS runner starts' })
      progress?.({ progress: 1, total: 2, message: 'portrait, link 1 of 2' })
      progress?.({ progress: 2 })
      return { done: true }
    },
  })
  const stepsRegistry = createRegistry([steps])
  // A note with a message and no total gives the message alone.
  const LINES = [
    'loupe steps: The iOS runner starts',
    'loupe steps: 1/2 portrait, link 1 of 2',
    'loupe steps: 2',
  ]

  it('prints each update to stderr in a terminal', async () => {
    const { io, err } = capture(true)

    expect(await run(['steps'], io, stepsRegistry)).toBe(EXIT_OK)
    expect(err).toEqual(LINES)
  })

  it('prints none with JSON, so stderr stays empty', async () => {
    const { io, out, err } = capture(false)

    expect(await run(['steps'], io, stepsRegistry)).toBe(EXIT_OK)
    expect(err).toEqual([])
    expect(JSON.parse(out[0] ?? '')).toMatchObject({ ok: true })
  })

  it('prints them with JSON and --progress, before or after the command', async () => {
    for (const args of [
      ['steps', '--progress'],
      ['--progress', 'steps'],
    ]) {
      const { io, out, err } = capture(false)

      expect(await run(args, io, stepsRegistry)).toBe(EXIT_OK)
      expect(err).toEqual(LINES)
      expect(JSON.parse(out[0] ?? '')).toMatchObject({
        ok: true,
        data: { done: true },
      })
    }
  })
})

describe('run, mcp', () => {
  it('names mcp in the help', async () => {
    const { io, out } = capture(true)

    expect(await run(['--help'], io, registry)).toBe(EXIT_OK)
    expect(out.join('\n')).toContain('loupe mcp')
  })

  it.each(['--help', '-h'])('prints the help of mcp for %s', async (flag) => {
    const { io, out } = capture(true)

    expect(await run(['mcp', flag], io, registry)).toBe(EXIT_OK)
    expect(out.join('\n')).toContain('Usage: loupe mcp')
  })

  it('exits with 2 for an argument that mcp does not take', async () => {
    const { io, out, err } = capture(true)

    expect(await run(['mcp', '--port', '3000'], io, registry)).toBe(EXIT_USAGE)
    expect(out).toEqual([])
    expect(err).toEqual([
      'loupe mcp: "--port" is not an option of mcp.',
      'Run "loupe mcp --help" for its use.',
    ])
  })
})

describe('run, the built-in commands', () => {
  it('runs version', async () => {
    const { io, out } = capture()

    expect(await run(['version'], io)).toBe(EXIT_OK)
    expect(JSON.parse(out[0] ?? '')).toEqual({
      ok: true,
      command: 'version',
      data: {
        loupe: pkg.version,
        node: process.version,
        platform: process.platform,
        arch: process.arch,
      },
    })
  })
})
