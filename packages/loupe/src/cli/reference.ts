import {
  type Command,
  type JsonSchema,
  outputJsonSchema,
  type Registry,
} from '../core/command'
import { type Flag, flagsOf } from './flags'
import { flagLeft, flagRight, OUTPUT_OPTIONS, usageOf } from './help'

/**
 * An option or a result field with the same text in this many commands or
 * more is listed once, in a shared table, so that a command's own tables stay
 * short. At 3, the fields of the three Expo Go commands, such as `ms` and
 * `warnings`, went in the shared table, where other results use those names
 * for other things.
 */
const SHARED_FROM = 4

/** An enum with more values than this shows as its type. */
const ENUM_LIMIT = 5

/** One row of a table: an option, or a field of a result. */
interface Row {
  /** How a section names a shared row: `--device`, or `orientation`. */
  name: string
  left: string
  right: string
  /** Rows with the same key are the same row in each command. */
  key: string
}

interface Entry {
  command: Command
  flags: Flag[]
  options: Row[]
  fields: Row[]
}

interface Shared {
  row: Row
  count: number
}

function optionRow(flag: Flag): Row {
  const left = flagLeft(flag)
  const right = flagRight(flag)
  return {
    name: `--${flag.name}`,
    left,
    right,
    key: JSON.stringify([left, right, flag.positional]),
  }
}

function typeOf(node: JsonSchema['items'], inList = false): string {
  if (typeof node !== 'object' || Array.isArray(node)) return 'value'
  if (node.type === 'array') return `${typeOf(node.items, true)}[]`
  if (Array.isArray(node.enum)) {
    if (!inList && node.enum.length <= ENUM_LIMIT) {
      return node.enum.map((value) => JSON.stringify(value)).join(' | ')
    }
    return typeof node.enum[0] === 'number' ? 'number' : 'string'
  }
  if (node.type === 'integer') return 'number'
  if (typeof node.type === 'string') return node.type
  return node.$ref ? 'object' : 'value'
}

function fieldRows(command: Command): Row[] {
  const schema = outputJsonSchema(command)
  const required = new Set(schema.required)
  return Object.entries(schema.properties ?? {}).map(([name, node]) => {
    const left = `${name}${required.has(name) ? '' : '?'}: ${typeOf(node)}`
    const right =
      typeof node === 'object' && node.description ? node.description : ''
    return { name, left, right, key: JSON.stringify([left, right]) }
  })
}

function sharedRows(lists: readonly (readonly Row[])[]): Shared[] {
  const counts = new Map<string, Shared>()
  for (const rows of lists) {
    for (const row of rows) {
      const seen = counts.get(row.key)
      if (seen) seen.count++
      else counts.set(row.key, { row, count: 1 })
    }
  }

  // Two texts of one name can each pass the limit. Only the commoner one is
  // shared, so the shared table has one row for each name.
  const byName = new Map<string, Shared>()
  for (const seen of counts.values()) {
    if (seen.count < SHARED_FROM) continue
    const best = byName.get(seen.row.name)
    if (!best || seen.count > best.count) byName.set(seen.row.name, seen)
  }

  return [...byName.values()].sort(
    (a, b) => b.count - a.count || a.row.name.localeCompare(b.row.name),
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

function table(
  head: 'Option' | 'Field',
  rows: readonly (readonly [string, string])[],
): string[] {
  return [
    `| ${head} | Description |`,
    '| --- | --- |',
    ...rows.map(
      ([left, right]) => `| \`${cell(left)}\` | ${cell(prose(right))} |`,
    ),
  ]
}

function pairs(rows: readonly Row[]): [string, string][] {
  return rows.map(({ left, right }) => [left, right])
}

function namesOf(rows: readonly Row[]): string {
  return rows.map(({ name }) => `\`${name}\``).join(', ')
}

function sentence(text: string): string {
  return /[.!?]$/.test(text) ? text : `${text}.`
}

interface SharedKeys {
  options: ReadonlySet<string>
  fields: ReadonlySet<string>
  /** The shared fields of every result, which no section names again. */
  everywhere: ReadonlySet<string>
}

function section(entry: Entry, shared: SharedKeys): string[] {
  const { command, flags } = entry
  const ownOptions = entry.options.filter((row) => !shared.options.has(row.key))
  const sharedOptions = entry.options.filter((row) =>
    shared.options.has(row.key),
  )
  const ownFields = entry.fields.filter((row) => !shared.fields.has(row.key))
  const sharedFields = entry.fields.filter(
    (row) => shared.fields.has(row.key) && !shared.everywhere.has(row.key),
  )

  const lines = [`## \`${command.name}\``, '', prose(sentence(command.summary))]
  if (command.details) {
    lines.push('', prose(command.details))
  }
  if (command.readOnly) {
    lines.push('', 'It changes nothing on the device.')
  }
  lines.push('', '```sh', usageOf(command, flags), '```')
  if (ownOptions.length > 0) {
    lines.push('', ...table('Option', pairs(ownOptions)))
  }
  if (sharedOptions.length > 0) {
    const names = namesOf(sharedOptions)
    lines.push(
      '',
      ownOptions.length > 0
        ? `It also takes these [shared options](#shared-options): ${names}.`
        : `It takes these [shared options](#shared-options): ${names}.`,
    )
  }
  if (ownOptions.length === 0 && sharedOptions.length === 0) {
    lines.push('', 'It has no options of its own.')
  }

  if (ownFields.length > 0) {
    lines.push('', 'Its result:', '', ...table('Field', pairs(ownFields)))
  }
  if (sharedFields.length > 0) {
    const names = namesOf(sharedFields)
    lines.push(
      '',
      ownFields.length > 0
        ? `Its result also has these [shared fields](#shared-result-fields): ${names}.`
        : `Its result has these [shared fields](#shared-result-fields): ${names}.`,
    )
  }
  if (ownFields.length === 0 && sharedFields.length === 0) {
    lines.push('', 'Its result has no fields of its own.')
  }
  return lines
}

/**
 * The Markdown page of each command, its options and its result, from the
 * same definitions as the help and the MCP tools.
 */
export function commandReference(registry: Registry): string {
  const entries = registry.list().map((command): Entry => {
    const flags = flagsOf(command)
    return {
      command,
      flags,
      options: flags.map(optionRow),
      fields: fieldRows(command),
    }
  })
  const options = sharedRows(entries.map((entry) => entry.options))
  const fields = sharedRows(entries.map((entry) => entry.fields))
  const everywhere = fields.filter(({ count }) => count === entries.length)
  const keysOf = (list: readonly Shared[]) =>
    new Set(list.map(({ row }) => row.key))
  const shared: SharedKeys = {
    options: keysOf(options),
    fields: keysOf(fields),
    everywhere: keysOf(everywhere),
  }

  const lines = [
    '<!-- A test in packages/loupe/src/cli/reference.test.ts writes this page from the commands, and fails when the page is out of date. Do not edit it by hand. -->',
    '',
    '# loupe commands',
    '',
    'Each command of loupe, with its options and its result. Run a command as `npx @rootnative/loupe <command>`. `npx @rootnative/loupe <command> --help` gives the same options in a terminal.',
    '',
    'The MCP server (`loupe mcp`) gives each command as a tool with the same name. A tool takes each option as a field, with its name in camel case: `--wait-text` is `waitText`.',
    '',
    'Each command works on Android and on an iOS simulator, unless its section says otherwise. On an iOS simulator, a command that reads or touches the screen needs `--app`.',
    '',
    'In a usage line, `<url>` is the option `--url`, which you can also give with no flag: `loupe open-url myapp://settings`. A name in square brackets, such as `[route]`, is an option that you can leave out.',
    '',
    'The result of a command is the `data` of its JSON output, and the structured content of its MCP tool result: see [The output and the errors](output.md). A `?` after the name of a field marks a field that can be left out. The tables give the top-level fields. The MCP output schema of each tool also has the fields inside them.',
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
    ...table('Option', [
      ...OUTPUT_OPTIONS.map(
        ([left, right]) => [left, sentence(right)] as const,
      ),
      ['-h, --help', 'Print the options of the command.'],
    ]),
    '',
    'Many commands take the options below. The section of each command names the ones that it takes.',
    '',
    ...table('Option', pairs(options.map(({ row }) => row))),
    '',
    '## Shared result fields',
    '',
    'Many results have the fields below. The section of each command names the ones that its result has.',
    ...(everywhere.length > 0
      ? [`Each result can have ${namesOf(everywhere.map(({ row }) => row))}.`]
      : []),
    '',
    ...table('Field', pairs(fields.map(({ row }) => row))),
  ]

  for (const entry of entries) {
    lines.push('', ...section(entry, shared))
  }

  return `${lines.join('\n')}\n`
}
