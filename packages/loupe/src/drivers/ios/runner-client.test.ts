import { createServer, type Server, type Socket } from 'node:net'
import { afterEach, describe, expect, it } from 'vitest'
import { boundClient, connectRunner } from './runner-client'

type Reply = (request: Record<string, unknown>, socket: Socket) => void

const servers: Server[] = []
const sockets: Socket[] = []
afterEach(() => {
  for (const socket of sockets.splice(0)) socket.destroy()
  for (const server of servers.splice(0)) server.close()
})

/** A runner that answers each line with `reply`, on a free port. */
function fakeRunner(reply: Reply): Promise<number> {
  return new Promise((resolve) => {
    const server = createServer((socket) => {
      sockets.push(socket)
      let buffer = ''
      socket.on('data', (chunk) => {
        buffer += chunk.toString()
        for (let end; (end = buffer.indexOf('\n')) >= 0;) {
          reply(JSON.parse(buffer.slice(0, end)), socket)
          buffer = buffer.slice(end + 1)
        }
      })
    })
    servers.push(server)
    server.listen(0, '127.0.0.1', () => {
      const address = server.address()
      resolve(typeof address === 'object' && address ? address.port : 0)
    })
  })
}

const send = (socket: Socket, answer: unknown): void => {
  socket.write(`${JSON.stringify(answer)}\n`)
}

async function connected(reply: Reply) {
  const client = await connectRunner(await fakeRunner(reply))
  if (!client) throw new Error('No connection to the fake runner.')
  return client
}

describe('connectRunner', () => {
  it('gives undefined when nothing listens on the port', async () => {
    const port = await fakeRunner(() => undefined)
    servers.splice(0)[0]?.close()

    expect(await connectRunner(port)).toBeUndefined()
  })

  it('sends one JSON line with an id, and gives the answer of that id', async () => {
    const seen: unknown[] = []
    const client = await connected((request, socket) => {
      seen.push(request)
      send(socket, { id: request.id, ok: true, ms: 3, orientation: 'portrait' })
    })

    expect(await client.request({ cmd: 'orientation' })).toEqual({
      id: 1,
      ok: true,
      ms: 3,
      orientation: 'portrait',
    })
    expect(await client.request({ cmd: 'tap', x: 10, y: 20 })).toMatchObject({
      id: 2,
    })
    expect(seen).toEqual([
      { cmd: 'orientation', id: 1 },
      { cmd: 'tap', x: 10, y: 20, id: 2 },
    ])
  })

  it('puts the token into each request', async () => {
    const seen: unknown[] = []
    const port = await fakeRunner((request, socket) => {
      seen.push(request)
      send(socket, { id: request.id, ok: true })
    })
    const client = await connectRunner(port, { token: 'secret' })

    await client?.request({ cmd: 'ping' })
    expect(seen).toEqual([{ cmd: 'ping', id: 1, token: 'secret' }])
  })

  it('takes an answer that comes in two parts', async () => {
    const client = await connected((request, socket) => {
      const line = `${JSON.stringify({ id: request.id, ok: true, png: 'x'.repeat(100) })}\n`
      socket.write(line.slice(0, 40))
      setTimeout(() => socket.write(line.slice(40)), 10)
    })

    expect(await client.request({ cmd: 'screenshot' })).toMatchObject({
      png: 'x'.repeat(100),
    })
  })

  it('fails with tool_failed and the reason of the runner', async () => {
    const client = await connected((request, socket) => {
      send(socket, {
        id: request.id,
        ok: false,
        error: 'No element matches identifier == "save".',
        issues: ['No element matches identifier == "save".'],
      })
    })

    await expect(
      client.request({ cmd: 'tap', identifier: 'save' }),
    ).rejects.toMatchObject({
      code: 'tool_failed',
      message:
        'The iOS runner couldn\'t do "tap": No element matches identifier == "save".',
    })
  })

  it('fails with not_idle when an element went away during the read', async () => {
    // M3.12: Expo Go while it started.
    const client = await connected((request, socket) => {
      send(socket, {
        id: request.id,
        ok: false,
        error:
          'Error Domain=com.apple.dt.xctest.automation-support.error Code=8 "Error getting element frame kAXErrorInvalidUIElement"',
      })
    })

    await expect(
      client.request({ cmd: 'tree', app: 'host.exp.Exponent' }),
    ).rejects.toMatchObject({
      code: 'not_idle',
      message:
        'The screen changed while the iOS runner did "tree": an element went away. Try again when the screen keeps still.',
    })
  })

  it('fails with not_idle when the app stays busy through the read', async () => {
    // M3.12: Expo Go while it loaded an app, on a busy Mac.
    const client = await connected((request, socket) => {
      send(socket, {
        id: request.id,
        ok: false,
        error:
          'Error Domain=com.apple.dt.xctest.automation-support.error Code=7 "XCTPerformOnMainRunLoop work timed out after 60.0s"',
      })
    })

    await expect(
      client.request({ cmd: 'tree', app: 'host.exp.Exponent' }),
    ).rejects.toMatchObject({
      code: 'not_idle',
      message:
        'The app was too busy for the iOS runner to do "tree" in 60 s. Try again when the screen keeps still.',
    })
  })

  it('fails with not_idle when the simulator gives no screenshot in time', async () => {
    // M3.12: the Intel Mac at a load average of 100 to 300.
    const client = await connected((request, socket) => {
      send(socket, {
        id: request.id,
        ok: false,
        error:
          'Failed to get screenshot: Timed out while requesting screenshot.',
      })
    })

    await expect(client.request({ cmd: 'screenshot' })).rejects.toMatchObject({
      code: 'not_idle',
      message:
        'The simulator gave the iOS runner no screenshot in time, because the Mac is busy. Try again when the Mac is less busy.',
    })
  })

  it('fails with a transient not_idle when the app gives no tree in time', async () => {
    // Right after a stop for a reload, on a busy Mac.
    const client = await connected((request, socket) => {
      send(socket, {
        id: request.id,
        ok: false,
        error:
          'Timed out snapshotting Unknown process name, app is either unresponsive or taking too long to snapshot',
      })
    })

    await expect(
      client.request({ cmd: 'tree', app: 'host.exp.Exponent' }),
    ).rejects.toMatchObject({ code: 'not_idle', transient: true })
  })

  it('fails with app_not_in_front, marked as stopped, when the app ends during the read', async () => {
    // Expo Go crashed after a link.
    const client = await connected((request, socket) => {
      send(socket, {
        id: request.id,
        ok: false,
        error:
          'Failed to get matching snapshot: Lost connection to the application (pid 41823)',
      })
    })

    await expect(
      client.request({ cmd: 'display', app: 'host.exp.Exponent' }),
    ).rejects.toMatchObject({
      code: 'app_not_in_front',
      stopped: true,
      message:
        'XCUITest lost its connection to the app while the iOS runner did "display": the app stopped. It can have crashed: open it again, and read the simulator\'s log for the cause.',
    })
  })

  it('fails with timeout, and a late answer is not the next answer', async () => {
    const client = await connected((request, socket) => {
      if (request.cmd === 'tree') {
        setTimeout(() => send(socket, { id: request.id, ok: true }), 80)
      }
    })

    await expect(
      client.request({ cmd: 'tree' }, { timeout: 20 }),
    ).rejects.toMatchObject({
      code: 'timeout',
      message: 'The iOS runner gave no answer to "tree" in 20 ms.',
    })
    await expect(client.request({ cmd: 'ping' })).rejects.toMatchObject({
      code: 'tool_failed',
    })
  })

  it('leaves out an answer with another id', async () => {
    const client = await connected((request, socket) => {
      send(socket, { id: 99, ok: true, stale: true })
      send(socket, { id: request.id, ok: true })
    })

    expect(await client.request({ cmd: 'ping' })).toEqual({ id: 1, ok: true })
  })

  it('fails when the runner closes the connection or gives no JSON', async () => {
    const closing = await connected((_request, socket) => socket.destroy())
    await expect(closing.request({ cmd: 'home' })).rejects.toMatchObject({
      code: 'tool_failed',
      message:
        'The iOS runner stopped while it did "home". The next call starts it again. A touch or a key of this call can have run or not: read the screen before you go on.',
    })

    const broken = await connected((_request, socket) =>
      socket.write('not JSON\n'),
    )
    await expect(broken.request({ cmd: 'home' })).rejects.toMatchObject({
      code: 'tool_failed',
      message: "The iOS runner gave an answer that isn't JSON.",
    })
  })

  it('takes one request at a time', async () => {
    const client = await connected(() => undefined)
    const first = client.request({ cmd: 'tree' }, { timeout: 30 })

    expect(() => client.request({ cmd: 'ping' })).toThrow(
      expect.objectContaining({ code: 'internal' }),
    )
    await expect(first).rejects.toMatchObject({ code: 'timeout' })
  })
})

const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

describe('boundClient', () => {
  it('gives the answer of a request that comes in time', async () => {
    const client = boundClient(
      await connected((request, socket) =>
        send(socket, { id: request.id, ok: true, ms: 1 }),
      ),
      { deadline: Date.now() + 5000, limit: 5000 },
    )

    await expect(client.request({ cmd: 'ping' })).resolves.toMatchObject({
      ok: true,
    })
    client.close()
  })

  it('ends a request at the deadline of the call, with timeout', async () => {
    const client = boundClient(await connected(() => undefined), {
      deadline: Date.now() + 100,
      limit: 120_000,
    })
    const started = Date.now()

    await expect(client.request({ cmd: 'tree' })).rejects.toMatchObject({
      code: 'timeout',
      message:
        'The timeout of this call (120 s) ran out while the iOS runner did "tree". The request can have run or not: read the screen before you go on.',
    })
    expect(Date.now() - started).toBeLessThan(2000)
  })

  it('sends nothing after the deadline', async () => {
    const seen: unknown[] = []
    const client = boundClient(
      await connected((request) => {
        seen.push(request)
      }),
      { deadline: Date.now() - 1, limit: 5000 },
    )

    await expect(client.request({ cmd: 'screenshot' })).rejects.toMatchObject({
      code: 'timeout',
      message:
        'The timeout of this call (5 s) ran out before loupe asked the iOS runner for "screenshot".',
    })
    await pause(50)
    expect(seen).toEqual([])
    client.close()
  })

  it("keeps the request's own limit when the deadline is later", async () => {
    const client = boundClient(await connected(() => undefined), {
      deadline: Date.now() + 60_000,
      limit: 60_000,
    })

    await expect(
      client.request({ cmd: 'tree' }, { timeout: 50 }),
    ).rejects.toMatchObject({
      code: 'timeout',
      message: 'The iOS runner gave no answer to "tree" in 50 ms.',
    })
  })

  it('stops a request that runs when the call is cancelled', async () => {
    const controller = new AbortController()
    const client = boundClient(await connected(() => undefined), {
      signal: controller.signal,
    })
    setTimeout(() => controller.abort(), 50)
    const started = Date.now()

    await expect(client.request({ cmd: 'tap' })).rejects.toMatchObject({
      code: 'cancelled',
      message:
        'The call was cancelled while the iOS runner did "tap", so loupe stopped. The request can have run or not: read the screen before you go on.',
    })
    expect(Date.now() - started).toBeLessThan(2000)
  })

  it('sends nothing after a cancel', async () => {
    const seen: unknown[] = []
    const controller = new AbortController()
    controller.abort()
    const client = boundClient(
      await connected((request) => {
        seen.push(request)
      }),
      { signal: controller.signal },
    )

    await expect(client.request({ cmd: 'tap' })).rejects.toMatchObject({
      code: 'cancelled',
    })
    await pause(50)
    expect(seen).toEqual([])
    client.close()
  })
})
