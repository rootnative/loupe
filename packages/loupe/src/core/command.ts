import { z } from 'zod'
import { type CommandContext } from './context'

/**
 * One command, defined once. The CLI and the MCP server are both made from
 * this definition, so the two can't drift apart.
 */
export interface Command<
  I extends z.ZodObject = z.ZodObject,
  O extends z.ZodType = z.ZodType,
> {
  /** Kebab case, for example `open-url`. */
  name: string
  /** One line for the help text and the MCP tool description. */
  summary: string
  /**
   * More for the command reference, in Markdown: what the summary leaves
   * out, and where the command differs on a platform.
   */
  details?: string
  input: I
  output: O
  /**
   * Input fields that the CLI also takes by position, in order:
   * `open-url <url>`. Each one still works as a flag.
   */
  positionals?: readonly (keyof z.output<I> & string)[]
  /**
   * The command changes nothing on the device, and it writes a file only
   * where its input names one. An MCP client can run such a tool with no
   * prompt.
   */
  readOnly?: boolean
  // `run` and `format` use the method form on purpose. A method parameter is
  // bivariant, so a list can hold commands with different input types.
  run(
    input: z.output<I>,
    context: CommandContext,
  ): Promise<z.input<O>> | z.input<O>
  /** A short summary for a person at a terminal. JSON is the default. */
  format?(data: z.output<O>): string
  /**
   * The PNG files of the result that an agent should see. The MCP result
   * also holds each one as an image block; the CLI gives only the paths.
   * `input` is as the caller sent it, with no default filled in.
   */
  images?(data: z.output<O>, input: z.input<I>): string[]
  /**
   * For a command that checks something: false when the check failed. The
   * result is still a success with all its data, and the CLI exits 1.
   */
  passed?(data: z.output<O>): boolean
}

export function defineCommand<I extends z.ZodObject, O extends z.ZodType>(
  command: Command<I, O>,
): Command<I, O> {
  return command
}

export type JsonSchema = z.core.JSONSchema.BaseSchema

/** A field that `runCommand` takes for each command that asks adb. */
export const adbPortField = z
  .number()
  .int()
  .min(1)
  .max(65535)
  .optional()
  .describe(
    "The port of adb's server for this call, for an Android device. Give it when the server on the usual port hangs and a second one runs on another port. Left out: the port in ANDROID_ADB_SERVER_PORT, or 5037.",
  )

const inputs = new WeakMap<Command, z.ZodObject>()

/**
 * The schema of what a caller sends: the command's input, and `adbPort` for
 * each command that names a device, or lists the devices. One place adds
 * it, so that each of those commands takes it in the same way.
 */
export function inputSchema(command: Command): z.ZodObject {
  let schema = inputs.get(command)
  if (!schema) {
    const asksAdb =
      'device' in command.input.shape || command.name === 'devices'
    schema =
      asksAdb && !('adbPort' in command.input.shape)
        ? command.input.extend({ adbPort: adbPortField })
        : command.input
    inputs.set(command, schema)
  }
  return schema
}

/**
 * The JSON Schema of what a caller sends: a field with a default is
 * optional. The CLI flags and the MCP tool both come from it.
 */
export function inputJsonSchema(command: Command): JsonSchema {
  return z.toJSONSchema(inputSchema(command), { io: 'input' })
}

/** A field that `runCommand` adds to the data of each result. */
export const runnerStartField = z
  .number()
  .optional()
  .describe(
    "The time in ms that loupe waited in this call for its iOS runner to start on the simulator, before the command. The command's own times, such as ms, leave it out. The timeout of expo-open, expo-reload, expo-rtl, reload and rtl counts it; other limits leave it out. Left out when the runner ran already.",
  )

const results = new WeakMap<Command, z.ZodType>()

/**
 * The schema of the data in a successful result: the command's output,
 * and the fields that `runCommand` adds to it.
 */
export function resultSchema(command: Command): z.ZodType {
  let schema = results.get(command)
  if (!schema) {
    schema =
      command.output instanceof z.ZodObject
        ? command.output.extend({ runnerStartMs: runnerStartField })
        : command.output
    results.set(command, schema)
  }
  return schema
}

/** The JSON Schema of the data in a successful result. */
export function outputJsonSchema(command: Command): JsonSchema {
  return z.toJSONSchema(resultSchema(command), { io: 'output' })
}

export interface Registry {
  list(): readonly Command[]
  get(name: string): Command | undefined
}

const COMMAND_NAME = /^[a-z][a-z0-9]*(-[a-z0-9]+)*$/

export function createRegistry(commands: readonly Command[]): Registry {
  const byName = new Map<string, Command>()

  for (const command of commands) {
    if (!COMMAND_NAME.test(command.name)) {
      throw new Error(
        `The command name "${command.name}" must be kebab case, for example "open-url".`,
      )
    }
    if (byName.has(command.name)) {
      throw new Error(`Two commands have the name "${command.name}".`)
    }
    byName.set(command.name, command)
  }

  const list = [...byName.values()]

  return {
    list: () => list,
    get: (name) => byName.get(name),
  }
}
