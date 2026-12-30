import { type CommandContext } from '../../core/context'
import { LoupeError } from '../../core/errors'
import { ADB, createSdkTool, type SdkTool } from './sdk-tool'

export interface Adb extends SdkTool {
  /** The same adb, with `-s <serial>` before each command. */
  forDevice(serial: string): SdkTool
}

/** The port of adb's server when `ANDROID_ADB_SERVER_PORT` names none. */
const ADB_SERVER_PORT = '5037'

/**
 * A call to adb's server itself, such as `adb devices`, that times out: the
 * server can hang, and then each adb call waits. The error gives the way
 * out. A call for one device keeps its own message: a busy device is slow
 * too.
 */
function withHungServer(context: CommandContext, tool: SdkTool): SdkTool {
  const port = String(
    context.adbPort ?? (context.env.ANDROID_ADB_SERVER_PORT || ADB_SERVER_PORT),
  )
  const other = Number(port) + 1
  const explain = async <T>(call: Promise<T>): Promise<T> => {
    try {
      return await call
    } catch (error) {
      if (!(error instanceof LoupeError) || error.code !== 'timeout') {
        throw error
      }
      throw new LoupeError(
        'timeout',
        `${error.message} The adb server on port ${port} can hang, and then each adb call waits. "lsof -ti tcp:${port}" gives the PID of the server. When it doesn't stop, start a second server on another port ("ANDROID_ADB_SERVER_PORT=${other} adb start-server"), check that "adb devices" on that port lists the device, and give loupe that port: adbPort in each call, or ANDROID_ADB_SERVER_PORT in the shell for the CLI, or in the env of the MCP server, with a reconnect of the server.`,
        { cause: error, transient: error.transient },
      )
    }
  }
  return {
    run: (args, options) => explain(tool.run(args, options)),
    text: (args, options) => explain(tool.text(args, options)),
    result: (args, options) => explain(tool.result(args, options)),
  }
}

/**
 * The step of a call for one device, such as `shell uiautomator`: the
 * command and, for `shell` and `exec-out`, the program on the device. The
 * other arguments stay out of a message: they can hold an app's id, or the
 * text that `type` types.
 */
function stepOf(args: readonly string[]): string {
  const [command = '', next = ''] = args
  const program = next.trim().split(/\s+/)[0] ?? ''
  return command === 'shell' || command === 'exec-out'
    ? `${command} ${program}`.trim()
    : command
}

/**
 * A call for one device that times out names its step, as "adb didn't
 * finish" didn't say which call ran out, or what to do.
 */
function withStep<T>(args: readonly string[], call: Promise<T>): Promise<T> {
  return call.catch((error: unknown) => {
    if (!(error instanceof LoupeError) || error.code !== 'timeout') {
      throw error
    }
    throw new LoupeError(
      'timeout',
      `${error.message.replace(/^adb\b/, `adb ${stepOf(args)}`.trim())} A device that just booted, or a busy one, can be this slow: a second try often works.`,
      { cause: error, transient: error.transient },
    )
  })
}

/** The tool with `-P <port>` before each command: adb's server on that port. */
function onPort(tool: SdkTool, port: number): SdkTool {
  const to = (args: readonly string[]) => ['-P', String(port), ...args]
  return {
    run: (args, options) => tool.run(to(args), options),
    text: (args, options) => tool.text(to(args), options),
    result: (args, options) => tool.result(to(args), options),
  }
}

export function createAdb(context: CommandContext): Adb {
  const tool = createSdkTool(context, ADB)
  const adb =
    context.adbPort === undefined ? tool : onPort(tool, context.adbPort)
  return {
    ...withHungServer(context, adb),
    forDevice: (serial) => ({
      run: (args, options) =>
        withStep(args, adb.run(['-s', serial, ...args], options)),
      text: (args, options) =>
        withStep(args, adb.text(['-s', serial, ...args], options)),
      result: (args, options) =>
        withStep(args, adb.result(['-s', serial, ...args], options)),
    }),
  }
}

/**
 * Quotes a value for the shell on the device. `adb shell` joins its
 * arguments into one command line, so a value with a space or a quote needs
 * this to stay one argument.
 */
export function shellQuote(value: string): string {
  return `'${value.replaceAll("'", `'\\''`)}'`
}
