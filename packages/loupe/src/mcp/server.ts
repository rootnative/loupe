import path from 'node:path'
import { type Readable, type Writable } from 'node:stream'
import {
  McpServer,
  ProtocolError,
  ProtocolErrorCode,
} from '@modelcontextprotocol/server'
import { type SkillsExtension } from '@modelcontextprotocol/server/ext/skills'
import { loadSkills } from '@modelcontextprotocol/server/ext/skills/node'
import {
  serveStdio,
  StdioServerTransport,
} from '@modelcontextprotocol/server/stdio'
import { registry as defaultRegistry } from '../commands'
import { type Registry } from '../core/command'
import { packageFolder } from '../core/package-folder'
import {
  type CommandContext,
  createContext,
  type ProgressUpdate,
  type UsedDevice,
} from '../core/context'
import { runCommand } from '../core/run-command'
import { stateFolder } from '../core/state-folder'
import { version } from '../version'
import { type DeviceUses, trackDeviceUses } from './device-use'
import { codeFolder, readCodeState, watchCode } from './stale'
import { imageBlocks, toolResult, toolsOf } from './tools'

/** How far a note goes above the last one when its own value would go down. */
const PROGRESS_STEP = 0.001

/** The resource of the skill, as the skills extension serves it. */
export const SKILL_URI = 'skill://loupe/SKILL.md'

/** What each MCP client shows its agent about loupe. The skill has the rest. */
export const INSTRUCTIONS = [
  'loupe checks the layout of a mobile app on an Android emulator or device, or an iOS simulator. Its tools give numbers in dp (pt on iOS).',
  'Ask the user before you start an emulator, and before you open an app or a link on a device.',
  'On a real phone and on an iOS simulator, give `app` in each call.',
  'Put back what you change: the orientation, the theme, and RTL (`rtl off`, or `expo-rtl off` after `expo-rtl on`). A sweep puts back the orientation and the theme itself.',
  'Decide pass or fail with `check` or `sweep`, not from a screenshot alone.',
  `The loupe skill has the workflow, the rules, and what to do for each error code. When your client didn't load it as a skill, read the resource \`${SKILL_URI}\` of this server.`,
].join(' ')

/** Runs each task after the one before it ends. */
export type Serial = <T>(task: () => Promise<T>) => Promise<T>

export function serial(): Serial {
  let last: Promise<unknown> = Promise.resolve()
  return (task) => {
    const next = last.then(task)
    last = next.catch(() => undefined)
    return next
  }
}

/** The `skills` folder of the package. */
export function skillsFolder(): string {
  return path.join(packageFolder(), 'skills')
}

export interface McpServerOptions {
  /** One for each process: calls of all servers run one at a time. */
  oneAtATime?: Serial
  /** The skills that the server serves through the skills extension. */
  skills?: SkillsExtension
  /** A warning to add to each tool result, when loupe's code on disk changed. */
  stale?: () => string | undefined
  /**
   * The record of the devices that each server uses. A result gets a
   * warning when another server uses the device of the call.
   */
  uses?: DeviceUses
}

/**
 * An MCP server with each command of the registry as a tool. Calls run one
 * at a time: two touches at the same time on one device lose events.
 */
export function createMcpServer(
  registry: Registry,
  context: CommandContext,
  { oneAtATime = serial(), skills, stale, uses }: McpServerOptions = {},
): McpServer {
  const tools = toolsOf(registry)
  const byName = new Map(tools.map((tool) => [tool.name, tool]))
  // With no `tools` capability in its options, `McpServer` leaves the tool
  // methods to loupe: `runCommand` stays the one check of each call.
  const mcp = new McpServer(
    { name: 'loupe', version },
    { instructions: INSTRUCTIONS },
  )
  const { server } = mcp
  server.registerCapabilities({ tools: {} })

  server.setRequestHandler('tools/list', () => ({ tools }))
  server.setRequestHandler('tools/call', async (request, ctx) => {
    const { name, arguments: input = {} } = request.params
    const tool = byName.get(name)
    if (!tool) {
      throw new ProtocolError(
        ProtocolErrorCode.InvalidParams,
        `"${name}" is not a loupe tool.`,
      )
    }
    const token = ctx.mcpReq._meta?.progressToken
    let last = -Infinity
    const devices = new Map<string, UsedDevice>()
    let shared: string | undefined
    const call: CommandContext = {
      ...context,
      signal: ctx.mcpReq.signal,
      ...(stale && { codeChanged: stale }),
      ...(uses && {
        deviceUsed: (device: UsedDevice) => {
          devices.set(device.id, device)
          shared = uses.use(device, name) ?? shared
        },
      }),
      ...(token !== undefined && {
        progress: (update: ProgressUpdate) => {
          // Each note of a call must go up. The runner of an iOS simulator
          // can start after the first steps of a command, so a note that
          // would go down goes just above the last one.
          const progress =
            update.progress > last ? update.progress : last + PROGRESS_STEP
          last = progress
          ctx.mcpReq
            .notify({
              method: 'notifications/progress',
              params: { progressToken: token, ...update, progress },
            })
            // A lost progress note must not fail the call.
            .catch(() => undefined)
        },
      }),
    }
    // The images are read in the queue too: the next call can write a new
    // screenshot to the same file.
    const output = await oneAtATime(async () => {
      const result = await runCommand(registry, name, input, call)
      const shown = toolResult(result)
      const images =
        result.ok && registry.get(name)?.images?.(result.data, input)
      if (images) shown.content.push(...(await imageBlocks(images)))
      const warning = stale?.()
      // An error that already names the old code needs no second note.
      if (warning && (result.ok || !result.error.message.includes(warning))) {
        shown.content.push({ type: 'text', text: warning })
      }
      // A second record at the end: a long call, such as a sweep, must not
      // look old to the other server, and that one can start in the middle.
      for (const device of devices.values()) {
        shared = uses?.use(device, name) ?? shared
      }
      if (shared) shown.content.push({ type: 'text', text: shared })
      return shown
    })
    return server.projectCallToolResult(output, tool.outputSchema)
  })

  skills?.attach(mcp)
  return mcp
}

/** The check of loupe's code on disk; none when loupe can't read it. */
function startWatch(
  onerror: ((error: Error) => void) | undefined,
): (() => string | undefined) | undefined {
  try {
    const code = codeFolder()
    return watchCode(() => readCodeState(packageFolder(), code))
  } catch (error) {
    onerror?.(
      new Error(
        `loupe can't watch its code on disk: ${error instanceof Error ? error.message : String(error)}`,
      ),
    )
    return undefined
  }
}

export interface ServeOptions {
  registry?: Registry
  context?: CommandContext
  stdin?: Readable
  stdout?: Writable
  onerror?: (error: Error) => void
}

/**
 * Serves the tools and the skill over stdin and stdout, in each protocol
 * version that the SDK speaks. It ends when the client closes stdin.
 */
export async function serveMcp(options: ServeOptions = {}): Promise<void> {
  const {
    registry = defaultRegistry,
    context = createContext(),
    stdin = process.stdin,
    stdout = process.stdout,
    onerror,
  } = options
  const oneAtATime = serial()
  const stale = startWatch(onerror)
  const uses = trackDeviceUses(stateFolder(context))
  // A client can close stdin before the SDK makes a server, and then no
  // server closes.
  const ended = new Promise<void>((resolve) => stdin.once('end', resolve))

  const skills = await loadSkills(skillsFolder(), {
    onWarning: ({ path: file, message }) =>
      onerror?.(new Error(`The skill at ${file}: ${message}`)),
  }).catch((error: unknown) => {
    onerror?.(
      new Error(
        `loupe serves no skill: ${error instanceof Error ? error.message : String(error)}`,
      ),
    )
    return undefined
  })

  const closed = new Promise<void>((resolve) => {
    serveStdio(
      () => {
        const mcp = createMcpServer(registry, context, {
          oneAtATime,
          skills,
          stale,
          uses,
        })
        mcp.server.onclose = resolve
        return mcp
      },
      { transport: new StdioServerTransport(stdin, stdout), onerror },
    )
  })
  await Promise.race([ended, closed])
  uses.release()
}
