import { type Command, type Registry } from '../core/command'
import { type Flag, flagsOf } from './flags'
import { flagLeft, flagRight, OUTPUT_OPTIONS, usageOf } from './help'

/**
 * An option with the same text in this many commands or more is listed once,
 * in the shared table, so that a command's own table stays short.
 */
const SHARED_FROM = 3

interface Entry {
  command: Command
  flags: Flag[]
}

interface Shared {
  key: string
  flag: Flag
  count: number
}

function keyOf(flag: Flag): string {
  return JSON.stringify([flagLeft(flag), flagRight(flag), flag.positional])
}

function sharedFlags(entries: readonly Entry[]): Shared[] {
  const counts = new Map<string, Shared>()
  for (const { flags } of entries) {
    for (const flag of flags) {
      const key = keyOf(flag)
      const seen = counts.get(key)
      if (seen) seen.count++
      else counts.set(key, { key, flag, count: 1 })
    }
  }

  // Two texts of one option can each pass the limit. Only the commoner one is
  // shared, so the shared table has one row for each option.
  const byName = new Map<string, Shared>()
  for (const seen of counts.values()) {
    if (seen.count < SHARED_FROM) continue
    const best = byName.get(seen.flag.name)
    if (!best || seen.count > best.count) byName.set(seen.flag.name, seen)
  }

  return [...byName.values()].sort(
    (a, b) => b.count - a.count || a.flag.name.localeCompare(b.flag.name),
  )
}

// In a table, GitHub ends a cell at each `|`, also inside a code span, unless
// it has a backslash.
function cell(text: string): string {
  return text.replace(/\|/g, '\\|')
}

// Outside a code span, GitHub drops `<word>` as an HTML tag. Inside one, a
// backslash shows as it is.
function prose(text: string): string {
  return text
    .split(/(`[^`]*`)/)
    .map((part, index) => (index % 2 === 1 ? part : part.replace(/</g, '\\<')))
    .join('')
}

function table(rows: readonly (readonly [string, string])[]): string[] {
  return [
    '| Option | Description |',
    '| --- | --- |',
    ...rows.map(
      ([left, right]) => `| \`${cell(left)}\` | ${cell(prose(right))} |`,
    ),
  ]
}

function flagRows(flags: readonly Flag[]): [string, string][] {
  return flags.map((flag) => [flagLeft(flag), flagRight(flag)])
}

function sentence(text: string): string {
  return /[.!?]$/.test(text) ? text : `${text}.`
}

function section(entry: Entry, sharedKeys: ReadonlySet<string>): string[] {
  const { command, flags } = entry
  const own = flags.filter((flag) => !sharedKeys.has(keyOf(flag)))
  const shared = flags.filter((flag) => sharedKeys.has(keyOf(flag)))

  const lines = [`## \`${command.name}\``, '', prose(sentence(command.summary))]
  if (command.details) {
    lines.push('', prose(command.details))
  }
  if (command.readOnly) {
    lines.push('', 'It changes nothing on the device.')
  }
  lines.push('', '```sh', usageOf(command, flags), '```')
  if (own.length > 0) {
    lines.push('', ...table(flagRows(own)))
  }
  if (shared.length > 0) {
    const names = shared.map((flag) => `\`--${flag.name}\``).join(', ')
    lines.push(
      '',
      own.length > 0
        ? `It also takes these [shared options](#shared-options): ${names}.`
        : `It takes these [shared options](#shared-options): ${names}.`,
    )
  }
  if (own.length === 0 && shared.length === 0) {
    lines.push('', 'It has no options of its own.')
  }
  return lines
}

/**
 * The Markdown page of each command and its options, from the same
 * definitions as the help and the MCP tools.
 */
export function commandReference(registry: Registry): string {
  const entries = registry
    .list()
    .map((command) => ({ command, flags: flagsOf(command) }))
  const shared = sharedFlags(entries)
  const sharedKeys = new Set(shared.map(({ key }) => key))

  const lines = [
    '<!-- A test in packages/loupe/src/cli/reference.test.ts writes this page from the commands, and fails when the page is out of date. Do not edit it by hand. -->',
    '',
    '# loupe commands',
    '',
    'Each command of loupe, with its options. Run a command as `npx @rootnative/loupe <command>`. `npx @rootnative/loupe <command> --help` gives the same options in a terminal.',
    '',
    'The MCP server (`loupe mcp`) gives each command as a tool with the same name. A tool takes each option as a field, with its name in camel case: `--wait-text` is `waitText`.',
    '',
    'Each command works on Android and on an iOS simulator, unless its section says otherwise. On an iOS simulator, a command that reads or touches the screen needs `--app`.',
    '',
    'In a usage line, `<url>` is the option `--url`, which you can also give with no flag: `loupe open-url myapp://settings`. A name in square brackets, such as `[route]`, is an option that you can leave out.',
    '',
    '| Command | What it does |',
    '| --- | --- |',
    ...entries.map(
      ({ command }) =>
        `| [\`${command.name}\`](#${command.name}) | ${cell(prose(sentence(command.summary)))} |`,
    ),
    '',
    '## Shared options',
    '',
    'On the command line, each command takes these options:',
    '',
    ...table([
      ...OUTPUT_OPTIONS.map(
        ([left, right]) => [left, sentence(right)] as const,
      ),
      ['-h, --help', 'Print the options of the command.'],
    ]),
    '',
    'Many commands take the options below. The section of each command names the ones that it takes.',
    '',
    ...table(flagRows(shared.map(({ flag }) => flag))),
  ]

  for (const entry of entries) {
    lines.push('', ...section(entry, sharedKeys))
  }

  return `${lines.join('\n')}\n`
}
