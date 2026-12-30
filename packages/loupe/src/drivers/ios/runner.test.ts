import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs'
import { createServer, type Server, type Socket } from 'node:net'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterAll, afterEach, describe, expect, it, vi } from 'vitest'
import { type ProgressUpdate } from '../../core/context'
import { type DetachedOptions, type SpawnDetached } from '../../core/exec'
import {
  type FakeHandler,
  fakeContext,
  missingTool,
} from '../../testing/fake-exec'
import { version } from '../../version'
import { type IosTarget } from '../select'
import { LoupeError } from '../../core/errors'
import {
  ensureRunner,
  runnerState,
  IDLE_SECONDS,
  stopRunner,
  waitLeft,
  withRunner,
} from './runner'

const TARGET: IosTarget = {
  udid: 'AAAAAAAA-0000-4000-8000-000000000001',
  name: 'iPhone 16 Pro',
  os: 'iOS 18.6',
}
const FAST = { startTimeout: 2000, poll: 20 }

const temp = mkdtempSync(path.join(tmpdir(), 'loupe-runner-'))
afterAll(() => rmSync(temp, { recursive: true, force: true }))

/** A package folder with a runner in it. */
const root = path.join(temp, 'package')
const xctestrun = path.join(root, 'dist', 'ios-runner', 'LoupeRunner.xctestrun')
mkdirSync(path.dirname(xctestrun), { recursive: true })
writeFileSync(xctestrun, '')

const servers: Server[] = []
const sockets: Socket[] = []
afterEach(() => {
  for (const socket of sockets.splice(0)) socket.destroy()
  for (const server of servers.splice(0)) server.close()
})

interface Started {
  args: string[]
  options: DetachedOptions
  requests: Record<string, unknown>[]
  killed: boolean
  /** The next requests that get no answer, as from a runner on a busy Mac. */
  unanswered: number
}

/**
 * xcodebuild as the tests see it: `behave` says what the started tool does.
 * `runner` listens on the port of its environment, as the real runner
 * does, and takes only requests with its token.
 */
function fakeXcodebuild(
  how:
    | 'runner'
    | 'exits'
    | 'exits-once'
    | 'silent'
    | 'silent-once'
    | 'missing' = 'runner',
  listenAfter = 60,
  beforeListen?: () => void,
) {
  const starts: Started[] = []
  const spawnDetached: SpawnDetached = async (file, args, options) => {
    if (how === 'missing') throw missingTool(file)
    // `exits-once`: the first start ends at once, as after a runner that
    // stopped in a long session; the next one runs. `silent-once`: the
    // first start never answers; the next one runs.
    const behave =
      how === 'exits-once'
        ? starts.length === 0
          ? 'exits'
          : 'runner'
        : how === 'silent-once'
          ? starts.length === 0
            ? 'silent'
            : 'runner'
          : how
    const started: Started = {
      args: [file, ...args],
      options,
      requests: [],
      killed: false,
      unanswered: 0,
    }
    starts.push(started)
    if (behave === 'runner') {
      const token = options.env.TEST_RUNNER_LOUPE_TOKEN
      const server = createServer((socket) => {
        sockets.push(socket)
        let buffer = ''
        socket.on('data', (chunk) => {
          buffer += chunk.toString()
          for (let end; (end = buffer.indexOf('\n')) >= 0;) {
            const request = JSON.parse(buffer.slice(0, end))
            buffer = buffer.slice(end + 1)
            started.requests.push(request)
            if (started.unanswered > 0) {
              started.unanswered -= 1
              continue
            }
            const ok = request.token === token
            socket.write(`${JSON.stringify({ id: request.id, ok })}\n`)
            if (ok && request.cmd === 'quit') server.close()
          }
        })
      })
      servers.push(server)
      // The real runner listens a while after xcodebuild starts.
      setTimeout(() => {
        beforeListen?.()
        server.listen(Number(options.env.TEST_RUNNER_LOUPE_PORT), '127.0.0.1')
      }, listenAfter)
    }
    return {
      pid: 4000 + starts.length,
      exitCode: () => (behave === 'exits' ? 65 : undefined),
      kill: () => {
        started.killed = true
      },
    }
  }
  return { starts, spawnDetached }
}

let folders = 0
function setup(
  behave?: Parameters<typeof fakeXcodebuild>[0],
  handler: FakeHandler = () => undefined,
  listenAfter?: number,
  beforeListen?: () => void,
) {
  const state = path.join(temp, `state-${++folders}`)
  const xcodebuild = fakeXcodebuild(behave, listenAfter, beforeListen)
  const { context, calls } = fakeContext(
    handler,
    { LOUPE_STATE_DIR: state },
    'darwin',
    xcodebuild.spawnDetached,
  )
  const recordFile = path.join(state, `runner-${TARGET.udid}.json`)
  const logFile = path.join(state, `runner-${TARGET.udid}.log`)
  return { ...xcodebuild, context, calls, state, recordFile, logFile }
}

/** `ps -p <pid> -o args=` of the runner's xcodebuild, as macOS gives it. */
function psOf(state: string) {
  return {
    stdout: `/Applications/Xcode.app/Contents/Developer/usr/bin/xcodebuild test-without-building -xctestrun ${xctestrun} -destination id=${TARGET.udid} -derivedDataPath ${path.join(state, `derived-${TARGET.udid}`)}\n`,
  }
}

const PINGS = { ping: 50, slowPing: 300 }

describe('ensureRunner', () => {
  it('starts the runner of the package, waits for it, and keeps a record', async () => {
    const { context, starts, state, recordFile } = setup()
    const client = await ensureRunner(context, TARGET, { ...FAST, root })

    expect(starts).toHaveLength(1)
    expect(starts[0]?.args).toEqual([
      'xcodebuild',
      'test-without-building',
      '-xctestrun',
      xctestrun,
      '-destination',
      `id=${TARGET.udid}`,
      '-derivedDataPath',
      path.join(state, `derived-${TARGET.udid}`),
    ])
    const { env, logFile } = starts[0]?.options ?? { env: {}, logFile: '' }
    expect(logFile).toBe(path.join(state, `runner-${TARGET.udid}.log`))
    expect(env.TEST_RUNNER_LOUPE_IDLE_SECONDS).toBe(String(IDLE_SECONDS))
    expect(env.TEST_RUNNER_LOUPE_TOKEN).toMatch(/^[0-9a-f]{32}$/)

    expect(JSON.parse(readFileSync(recordFile, 'utf8'))).toEqual({
      udid: TARGET.udid,
      port: Number(env.TEST_RUNNER_LOUPE_PORT),
      token: env.TEST_RUNNER_LOUPE_TOKEN,
      pid: 4001,
      version,
    })
    if (process.platform !== 'win32') {
      expect(statSync(recordFile).mode & 0o077).toBe(0)
    }

    await client.request({ cmd: 'orientation' })
    expect(starts[0]?.requests.at(-1)).toMatchObject({
      cmd: 'orientation',
      token: env.TEST_RUNNER_LOUPE_TOKEN,
    })
    client.close()
  })

  it('sends a progress note while the runner starts, with a value under 1, and its time at the end', async () => {
    const { context } = setup()
    const notes: ProgressUpdate[] = []
    const started: number[] = []
    const client = await ensureRunner(
      {
        ...context,
        progress: (note) => notes.push(note),
        runnerStarted: (ms) => started.push(ms),
      },
      TARGET,
      { ...FAST, noteEvery: 10, root },
    )
    client.close()

    expect(notes.length).toBeGreaterThan(1)
    for (const { progress, total } of notes) {
      expect(progress).toBeGreaterThan(0)
      expect(progress).toBeLessThan(1)
      expect(total).toBeUndefined()
    }
    for (const { message } of notes.slice(0, -1)) {
      expect(message).toMatch(
        /^The iOS runner starts on iPhone 16 Pro: \d+ s so far\. The first start can take minutes/,
      )
    }
    expect(notes.at(-1)?.message).toMatch(
      /^The iOS runner started on iPhone 16 Pro in \d+ s\. The next calls use the same runner\.$/,
    )
    expect(started).toHaveLength(1)
    expect(started[0]).toBeGreaterThanOrEqual(0)
  })

  it('names a busy computer in a progress note when the runner starts', async () => {
    const { context } = setup()
    const notes: ProgressUpdate[] = []

    ;(
      await ensureRunner(
        {
          ...context,
          progress: (note) => notes.push(note),
          hostLoad: () => ({ average: 40, cpus: 8 }),
        },
        TARGET,
        { ...FAST, root },
      )
    ).close()

    expect(notes[0]?.message).toBe(
      'The load average of this computer is 40, with 8 CPUs. A busy computer makes the devices, the iOS runner and Metro slow. So the start of the iOS runner on iPhone 16 Pro can take minutes.',
    )
    expect(notes[0]?.progress).toBeGreaterThan(0)
    expect(notes[0]?.progress).toBeLessThan(1)
  })

  it('starts no runner from old code, and says to reconnect', async () => {
    const { context, starts } = setup()
    const changed =
      "loupe's code on disk changed after this MCP server started. Reconnect the MCP server to run the new code."

    await expect(
      ensureRunner({ ...context, codeChanged: () => changed }, TARGET, {
        ...FAST,
        root,
      }),
    ).rejects.toMatchObject({
      code: 'tool_failed',
      message: `loupe didn't start its iOS runner on iPhone 16 Pro: a runner that old code starts can wait minutes and fail. ${changed}`,
    })
    expect(starts).toEqual([])
  })

  it('uses a runner that runs, also from old code', async () => {
    const { context, starts } = setup()
    ;(await ensureRunner(context, TARGET, { ...FAST, root })).close()

    const client = await ensureRunner(
      { ...context, codeChanged: () => 'The code changed.' },
      TARGET,
      { ...FAST, root },
    )
    client.close()

    expect(starts).toHaveLength(1)
  })

  it.each([
    ['the runner of another loupe version', 'runner', { version: '99.0.0' }, 0],
    [
      'a start of another loupe version',
      'silent',
      { version: '99.0.0', startedAt: Date.now() },
      0,
    ],
    ["a runner that doesn't answer a ping", 'runner', {}, Infinity],
    [
      'a start that is older than the start limit',
      'silent',
      { startedAt: 1 },
      0,
    ],
  ] as const)(
    'leaves %s alone from old code, and says to reconnect',
    async (_, how, change, unanswered) => {
      let state = ''
      const { context, calls, starts, recordFile, ...rest } = setup(
        how,
        (call) => (call.file === 'ps' ? psOf(state) : {}),
      )
      state = rest.state
      await ensureRunner(context, TARGET, {
        ...FAST,
        root,
        ...(how === 'silent' ? { deadline: Date.now() } : {}),
      }).then(
        (client) => client.close(),
        () => {},
      )
      const record = JSON.parse(readFileSync(recordFile, 'utf8'))
      const changed = JSON.stringify({ ...record, ...change })
      writeFileSync(recordFile, changed)
      starts[0]!.unanswered = unanswered

      await expect(
        ensureRunner(
          { ...context, codeChanged: () => 'Reconnect the MCP server.' },
          TARGET,
          { ...FAST, ...PINGS, root },
        ),
      ).rejects.toMatchObject({
        code: 'tool_failed',
        message: expect.stringMatching(/Reconnect the MCP server\.$/),
      })

      expect(starts).toHaveLength(1)
      expect(starts[0]?.killed).toBe(false)
      expect(starts[0]?.requests).not.toContainEqual(
        expect.objectContaining({ cmd: 'quit' }),
      )
      expect(calls.filter(({ file }) => file === 'kill')).toEqual([])
      expect(readFileSync(recordFile, 'utf8')).toBe(changed)
    },
  )

  it('connects to the runner of the record, and starts no second one', async () => {
    const { context, starts } = setup()
    ;(await ensureRunner(context, TARGET, { ...FAST, root })).close()
    const started: number[] = []
    const again = await ensureRunner(
      { ...context, runnerStarted: (ms) => started.push(ms) },
      TARGET,
      { ...FAST, root },
    )

    expect(starts).toHaveLength(1)
    expect(started).toEqual([])
    await expect(again.request({ cmd: 'home' })).resolves.toMatchObject({
      ok: true,
    })
    again.close()
  })

  it('starts a new runner when the one of the record is gone', async () => {
    const { context, starts } = setup()
    ;(await ensureRunner(context, TARGET, { ...FAST, root })).close()
    for (const socket of sockets.splice(0)) socket.destroy()
    await new Promise((resolve) => servers.splice(0)[0]?.close(resolve))

    ;(await ensureRunner(context, TARGET, { ...FAST, root })).close()
    expect(starts).toHaveLength(2)
    expect(starts[1]?.options.env.TEST_RUNNER_LOUPE_TOKEN).not.toBe(
      starts[0]?.options.env.TEST_RUNNER_LOUPE_TOKEN,
    )
  })

  it('stops the runner of another loupe version, and starts its own', async () => {
    const { context, starts, recordFile } = setup()
    ;(await ensureRunner(context, TARGET, { ...FAST, root })).close()
    const record = JSON.parse(readFileSync(recordFile, 'utf8'))
    writeFileSync(
      recordFile,
      JSON.stringify({ ...record, version: '0.0.0-old' }),
    )

    ;(await ensureRunner(context, TARGET, { ...FAST, root })).close()
    expect(starts).toHaveLength(2)
    expect(starts[0]?.requests.at(-1)).toMatchObject({ cmd: 'quit' })
    expect(JSON.parse(readFileSync(recordFile, 'utf8')).version).toBe(version)
  })

  it('pings a slow runner once more with a longer limit, and starts no second one', async () => {
    const { context, starts } = setup()
    ;(await ensureRunner(context, TARGET, { ...FAST, root })).close()
    starts[0]!.unanswered = 1

    const again = await ensureRunner(context, TARGET, {
      ...FAST,
      ...PINGS,
      root,
    })
    again.close()

    expect(starts).toHaveLength(1)
    expect(
      starts[0]?.requests.filter((request) => request.cmd === 'ping').length,
    ).toBe(3)
  })

  it("stops the xcodebuild of a runner that doesn't answer, says why, and keeps its log", async () => {
    let state = ''
    const { context, calls, starts, logFile, ...rest } = setup(
      'runner',
      (call) =>
        call.file === 'ps'
          ? psOf(state)
          : call.file === 'kill'
            ? {}
            : undefined,
    )
    state = rest.state
    ;(await ensureRunner(context, TARGET, { ...FAST, root })).close()
    writeFileSync(logFile, 'the first run\n')
    starts[0]!.unanswered = Infinity
    const notes: ProgressUpdate[] = []

    ;(
      await ensureRunner(
        { ...context, progress: (note) => notes.push(note) },
        TARGET,
        { ...FAST, ...PINGS, root },
      )
    ).close()

    expect(starts).toHaveLength(2)
    expect(calls.map(({ file, args }) => [file, ...args])).toEqual([
      ['ps', '-p', '4001', '-o', 'args='],
      ['kill', '4001'],
    ])
    expect(notes[0]?.message).toBe(
      "loupe starts a new iOS runner on iPhone 16 Pro: the old one didn't answer a ping in 0.35 s.",
    )
    expect(
      readFileSync(path.join(state, `runner-${TARGET.udid}.1.log`), 'utf8'),
    ).toBe('the first run\n')
  })

  it("doesn't stop a process that isn't the runner's xcodebuild", async () => {
    const { context, calls, starts } = setup('runner', (call) =>
      call.file === 'ps'
        ? {
            stdout:
              '/Applications/Xcode.app/Contents/Developer/usr/bin/xcodebuild build -scheme App\n',
          }
        : undefined,
    )
    ;(await ensureRunner(context, TARGET, { ...FAST, root })).close()
    starts[0]!.unanswered = Infinity

    ;(await ensureRunner(context, TARGET, { ...FAST, ...PINGS, root })).close()

    expect(starts).toHaveLength(2)
    expect(calls.map(({ file }) => file)).toEqual(['ps'])
  })

  it('fails with the log when xcodebuild ends before the runner answers', async () => {
    const { context, state } = setup('exits')

    await expect(
      ensureRunner(context, TARGET, { ...FAST, root }),
    ).rejects.toMatchObject({
      code: 'tool_failed',
      message: `xcodebuild ended with 65 before the iOS runner answered on iPhone 16 Pro. Its log is ${path.join(state, `runner-${TARGET.udid}.log`)}. loupe started it two times; the log of the first start is ${path.join(state, `runner-${TARGET.udid}.1.log`)}.`,
    })
  })

  it('starts the runner once more when xcodebuild ends at once the first time', async () => {
    const { context, starts, recordFile } = setup('exits-once')

    const client = await ensureRunner(context, TARGET, { ...FAST, root })
    client.close()

    expect(starts).toHaveLength(2)
    expect(existsSync(recordFile)).toBe(true)
  })

  it('stops xcodebuild and gives timeout when the runner never answers', async () => {
    const { context, starts, recordFile } = setup('silent')

    await expect(
      ensureRunner(context, TARGET, { startTimeout: 1000, poll: 20, root }),
    ).rejects.toMatchObject({
      code: 'timeout',
      message: expect.stringMatching(
        /^The iOS runner didn't answer on iPhone 16 Pro in 1 s, so loupe stopped it\. Its log is /,
      ),
    })
    expect(starts[0]?.killed).toBe(true)
    expect(() => readFileSync(recordFile)).toThrow()
  })

  it('stops xcodebuild when the caller cancels the call', async () => {
    const { context, starts, recordFile } = setup('silent')
    const controller = new AbortController()
    setTimeout(() => controller.abort(), 80)

    await expect(
      ensureRunner({ ...context, signal: controller.signal }, TARGET, {
        ...FAST,
        root,
      }),
    ).rejects.toMatchObject({ code: 'cancelled' })
    expect(starts[0]?.killed).toBe(true)
    expect(existsSync(recordFile)).toBe(false)
  })

  it("gives timeout at the call's deadline, and lets the start go on with its record", async () => {
    const { context, starts, recordFile } = setup('silent')
    const before = Date.now()

    await expect(
      ensureRunner(context, TARGET, {
        ...FAST,
        root,
        deadline: Date.now() + 100,
      }),
    ).rejects.toMatchObject({
      code: 'timeout',
      message: expect.stringMatching(
        /^The iOS runner still starts on iPhone 16 Pro: \d+ s so far, and the timeout of this call ran out\. The start goes on: call again, and loupe waits for the same runner\. A first start can take minutes on a busy Mac\. Its log is /,
      ),
    })
    expect(starts).toHaveLength(1)
    expect(starts[0]?.killed).toBe(false)
    const record = JSON.parse(readFileSync(recordFile, 'utf8'))
    expect(record).toMatchObject({ pid: 4001, version })
    expect(record.startedAt).toBeGreaterThanOrEqual(before)
  })

  it('waits for the start of an earlier call, and starts no second one', async () => {
    let state = ''
    const { context, calls, starts, recordFile, ...rest } = setup(
      'runner',
      (call) => (call.file === 'ps' ? psOf(state) : undefined),
      400,
    )
    state = rest.state
    await expect(
      ensureRunner(context, TARGET, { ...FAST, root, deadline: Date.now() }),
    ).rejects.toMatchObject({ code: 'timeout' })
    const notes: ProgressUpdate[] = []
    const started: number[] = []

    const client = await ensureRunner(
      {
        ...context,
        progress: (note) => notes.push(note),
        runnerStarted: (ms) => started.push(ms),
      },
      TARGET,
      { ...FAST, root },
    )
    client.close()

    expect(starts).toHaveLength(1)
    expect(starts[0]?.killed).toBe(false)
    expect(calls.map(({ file, args }) => [file, ...args])).toEqual([
      ['ps', '-p', '4001', '-o', 'args='],
    ])
    expect(notes[0]?.message).toMatch(
      /^The iOS runner that an earlier call started still starts on iPhone 16 Pro: \d+ s so far\. loupe waits for it\.$/,
    )
    expect(started).toHaveLength(1)
    expect(Object.keys(JSON.parse(readFileSync(recordFile, 'utf8')))).toEqual([
      'udid',
      'port',
      'token',
      'pid',
      'version',
    ])
  })

  it('connects to the runner of an earlier start that answers now', async () => {
    const { context, calls, starts, recordFile } = setup('runner')
    await expect(
      ensureRunner(context, TARGET, { ...FAST, root, deadline: Date.now() }),
    ).rejects.toMatchObject({ code: 'timeout' })
    await new Promise((resolve) => setTimeout(resolve, 150))
    const started: number[] = []

    const client = await ensureRunner(
      { ...context, runnerStarted: (ms) => started.push(ms) },
      TARGET,
      { ...FAST, root },
    )
    client.close()

    expect(starts).toHaveLength(1)
    expect(calls).toEqual([])
    expect(started).toEqual([])
    expect(JSON.parse(readFileSync(recordFile, 'utf8')).startedAt).toBe(
      undefined,
    )
  })

  it("starts a new runner when the earlier start's xcodebuild ended", async () => {
    const { context, starts } = setup('silent-once', (call) =>
      call.file === 'ps' ? { code: 1 } : undefined,
    )
    await expect(
      ensureRunner(context, TARGET, { ...FAST, root, deadline: Date.now() }),
    ).rejects.toMatchObject({ code: 'timeout' })
    const notes: ProgressUpdate[] = []

    ;(
      await ensureRunner(
        { ...context, progress: (note) => notes.push(note) },
        TARGET,
        { ...FAST, root },
      )
    ).close()

    expect(starts).toHaveLength(2)
    expect(notes[0]?.message).toBe(
      'loupe starts a new iOS runner on iPhone 16 Pro: the start before ended before the runner answered.',
    )
  })

  it('starts a new runner when the earlier start ends while this call waits', async () => {
    let state = ''
    let reads = 0
    const { context, starts, ...rest } = setup('silent-once', (call) =>
      call.file === 'ps'
        ? ++reads === 1
          ? psOf(state)
          : { code: 1 }
        : undefined,
    )
    state = rest.state
    await expect(
      ensureRunner(context, TARGET, { ...FAST, root, deadline: Date.now() }),
    ).rejects.toMatchObject({ code: 'timeout' })
    const notes: ProgressUpdate[] = []

    ;(
      await ensureRunner(
        { ...context, progress: (note) => notes.push(note) },
        TARGET,
        { ...FAST, root, processCheck: 20 },
      )
    ).close()

    expect(starts).toHaveLength(2)
    expect(starts[0]?.killed).toBe(false)
    expect(notes.map(({ message }) => message?.split(':')[0])).toContain(
      'loupe starts a new iOS runner on iPhone 16 Pro',
    )
  })

  it('stops an earlier start that is older than the start limit, and starts a new one', async () => {
    let state = ''
    const { context, calls, starts, recordFile, ...rest } = setup(
      'silent-once',
      (call) =>
        call.file === 'ps'
          ? psOf(state)
          : call.file === 'kill'
            ? {}
            : undefined,
    )
    state = rest.state
    await expect(
      ensureRunner(context, TARGET, { ...FAST, root, deadline: Date.now() }),
    ).rejects.toMatchObject({ code: 'timeout' })
    const record = JSON.parse(readFileSync(recordFile, 'utf8'))
    writeFileSync(
      recordFile,
      JSON.stringify({ ...record, startedAt: Date.now() - 5000 }),
    )
    const notes: ProgressUpdate[] = []

    ;(
      await ensureRunner(
        { ...context, progress: (note) => notes.push(note) },
        TARGET,
        { ...FAST, root },
      )
    ).close()

    expect(starts).toHaveLength(2)
    expect(calls.map(({ file, args }) => [file, ...args])).toContainEqual([
      'kill',
      '4001',
    ])
    expect(notes[0]?.message).toBe(
      "loupe starts a new iOS runner on iPhone 16 Pro: the start before didn't answer in 2 s.",
    )
  })

  it('says to install Xcode when there is no xcodebuild', async () => {
    const { context } = setup('missing')

    await expect(
      ensureRunner(context, TARGET, { ...FAST, root }),
    ).rejects.toMatchObject({
      code: 'tool_missing',
      message: "loupe can't find xcodebuild. Install Xcode, then try again.",
    })
  })

  it('fails with tool_missing, and starts nothing, in a copy with no runner', async () => {
    const { context, starts } = setup()

    await expect(
      ensureRunner(context, TARGET, { ...FAST, root: path.join(temp, 'none') }),
    ).rejects.toMatchObject({ code: 'tool_missing' })
    expect(starts).toEqual([])
  })
})

describe('withRunner', () => {
  it('names another loupe on the simulator, and the log, when the runner stops during a request', async () => {
    // Another loupe install that starts its runner on the same simulator
    // stops this runner's app: no answer, then the connection closes.
    const { context, starts, logFile } = setup()
    const result = withRunner(
      context,
      TARGET,
      async (client) => {
        const started = starts[0]
        if (started) started.unanswered = 1
        const pending = client.request({ cmd: 'tree' })
        setTimeout(() => {
          for (const socket of sockets.splice(0)) socket.destroy()
        }, 50)
        return pending
      },
      { ...FAST, root },
    )

    await expect(result).rejects.toMatchObject({
      code: 'tool_failed',
      message: expect.stringContaining(
        'The iOS runner stopped while it did "tree". The next call starts it again.',
      ),
    })
    await expect(result).rejects.toMatchObject({
      message: expect.stringContaining(
        `Another loupe that starts its runner on iPhone 16 Pro stops this one: another install, or the same one with another LOUPE_STATE_DIR. Run one loupe for each simulator at a time. The runner's log is ${logFile}.`,
      ),
    })
  })

  it('gives use the time of a new start, and 0 when the runner ran already', async () => {
    const { context } = setup()
    const use = async (_client: unknown, startMs: number) => startMs

    expect(
      await withRunner(context, TARGET, use, { ...FAST, root }),
    ).toBeGreaterThan(0)
    expect(await withRunner(context, TARGET, use, { ...FAST, root })).toBe(0)
  })

  it('takes limit as the deadline of a new start', async () => {
    const { context, starts } = setup('silent')

    await expect(
      withRunner(context, TARGET, async () => 'shown', {
        ...FAST,
        root,
        limit: 50,
      }),
    ).rejects.toMatchObject({
      code: 'timeout',
      message: expect.stringMatching(/^The iOS runner still starts on /),
    })
    expect(starts[0]?.killed).toBe(false)
  })

  it('names the runner start in a timeout of a wait that the start made short', async () => {
    // The clock moves only when the runner listens, so the start takes
    // 900 ms of the 1400 ms limit also on a slow machine.
    vi.useFakeTimers({ toFake: ['Date'] })
    try {
      const { context } = setup(
        'runner',
        () => undefined,
        undefined,
        () => vi.setSystemTime(Date.now() + 900),
      )

      await expect(
        withRunner(
          context,
          TARGET,
          async () => {
            throw new LoupeError('timeout', "The app didn't show.")
          },
          { ...FAST, root, limit: 1400 },
        ),
      ).rejects.toMatchObject({
        code: 'timeout',
        message:
          "The app didn't show. The iOS runner start took 1 s of the 1 s timeout of this call. The runner runs now, so the next call has the whole timeout.",
      })
    } finally {
      vi.useRealTimers()
    }
  })

  it('ends a request of use at the limit of the call', async () => {
    const { context, starts } = setup()

    await expect(
      withRunner(
        context,
        TARGET,
        async (client) => {
          starts[0]!.unanswered = Infinity
          return client.request({ cmd: 'tree' })
        },
        { ...FAST, root, limit: 1200 },
      ),
    ).rejects.toMatchObject({
      code: 'timeout',
      message: expect.stringMatching(
        /^The timeout of this call \(1 s\) ran out while the iOS runner did "tree"\./,
      ),
    })
  })

  it('gives use one more look after a start that took most of the limit', async () => {
    const { context } = setup('runner', () => undefined, 500)

    await expect(
      withRunner(
        context,
        TARGET,
        async (client) => {
          await new Promise((resolve) => setTimeout(resolve, 700))
          return client.request({ cmd: 'home' })
        },
        { ...FAST, root, limit: 1000 },
      ),
    ).resolves.toMatchObject({ ok: true })
  })

  it('lets use reach the runner after a cancel, to put the device back', async () => {
    const { context } = setup()
    ;(await ensureRunner(context, TARGET, { ...FAST, root })).close()
    const controller = new AbortController()
    controller.abort()

    await expect(
      withRunner(
        { ...context, signal: controller.signal },
        TARGET,
        (client) => client.request({ cmd: 'orientation' }),
        { ...FAST, root, limit: 5000 },
      ),
    ).resolves.toMatchObject({ ok: true })
  })

  it('gives any other error as it is', async () => {
    const { context } = setup()
    const busy = new LoupeError('not_idle', 'The screen moves.')

    await expect(
      withRunner(
        context,
        TARGET,
        async () => {
          throw busy
        },
        { ...FAST, root },
      ),
    ).rejects.toBe(busy)
  })
})

describe('waitLeft', () => {
  it('takes the start off the timeout, and leaves at least one more look', () => {
    expect(waitLeft(120_000, 0)).toBe(120_000)
    expect(waitLeft(120_000, 30_000)).toBe(90_000)
    expect(waitLeft(120_000, 119_900)).toBe(1000)
    expect(waitLeft(120_000, 200_000)).toBe(1000)
  })
})

describe('runnerState', () => {
  it('follows a runner from none, over starting, to ready, and back to none', async () => {
    let state = ''
    const { context, ...rest } = setup('silent', (call) =>
      call.file === 'ps' ? psOf(state) : call.file === 'kill' ? {} : undefined,
    )
    state = rest.state
    expect(await runnerState(context, TARGET.udid)).toBe('none')

    await expect(
      ensureRunner(context, TARGET, { ...FAST, root, deadline: Date.now() }),
    ).rejects.toMatchObject({ code: 'timeout' })
    expect(await runnerState(context, TARGET.udid)).toBe('starting')

    await stopRunner(context, TARGET)
    expect(await runnerState(context, TARGET.udid)).toBe('none')
  })

  it('says ready for a runner that takes a connection', async () => {
    const { context } = setup()
    ;(await ensureRunner(context, TARGET, { ...FAST, root })).close()

    expect(await runnerState(context, TARGET.udid)).toBe('ready')
  })
})

describe('stopRunner', () => {
  it('tells the runner to quit, and removes the record', async () => {
    const { context, starts, recordFile } = setup()
    ;(await ensureRunner(context, TARGET, { ...FAST, root })).close()

    expect(await stopRunner(context, TARGET)).toBe(true)
    expect(starts[0]?.requests.at(-1)).toMatchObject({ cmd: 'quit' })
    expect(() => readFileSync(recordFile)).toThrow()
    expect(await stopRunner(context, TARGET)).toBe(false)
  })

  it('stops an xcodebuild that stays after the runner quits', async () => {
    let state = ''
    const { context, calls, ...rest } = setup(undefined, (call) =>
      call.file === 'ps' ? psOf(state) : call.file === 'kill' ? {} : undefined,
    )
    state = rest.state
    ;(await ensureRunner(context, TARGET, { ...FAST, root })).close()

    expect(await stopRunner(context, TARGET, { wait: 30, poll: 5 })).toBe(true)
    expect(calls.map(({ file }) => file)).toContain('kill')
  })

  it('stops no process when xcodebuild ended by itself', async () => {
    const { context, calls } = setup(undefined, (call) =>
      call.file === 'ps' ? { code: 1 } : undefined,
    )
    ;(await ensureRunner(context, TARGET, { ...FAST, root })).close()

    expect(await stopRunner(context, TARGET, { wait: 30, poll: 5 })).toBe(true)
    expect(calls.map(({ file }) => file)).not.toContain('kill')
  })

  it('stops the xcodebuild of a start that still runs, and removes the record', async () => {
    let state = ''
    const { context, calls, recordFile, ...rest } = setup('silent', (call) =>
      call.file === 'ps' ? psOf(state) : call.file === 'kill' ? {} : undefined,
    )
    state = rest.state
    await expect(
      ensureRunner(context, TARGET, { ...FAST, root, deadline: Date.now() }),
    ).rejects.toMatchObject({ code: 'timeout' })

    expect(await stopRunner(context, TARGET)).toBe(true)
    expect(calls.map(({ file, args }) => [file, ...args])).toContainEqual([
      'kill',
      '4001',
    ])
    expect(existsSync(recordFile)).toBe(false)
  })
})
