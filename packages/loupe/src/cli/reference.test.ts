import { describe, expect, it } from 'vitest'
import { z } from 'zod'
import { registry } from '../commands'
import {
  createRegistry,
  defineCommand,
  outputJsonSchema,
} from '../core/command'
import { flagsOf } from './flags'
import { commandReference } from './reference'

function command(
  name: string,
  input: Record<string, z.ZodType>,
  output: Record<string, z.ZodType> = {},
) {
  return defineCommand({
    name,
    summary: `Run ${name}`,
    input: z.object(input),
    output: z.object(output),
    run: () => ({}),
  })
}

const device = z.string().optional().describe('The device.')

type Schema = ReturnType<typeof outputJsonSchema>

/** The path of each field under `node` that has no help text. */
function untold(node: Schema['items'], path: string): string[] {
  if (typeof node !== 'object' || Array.isArray(node)) return []
  return [
    ...untold(node.items, `${path}[]`),
    ...[
      ...(node.anyOf ?? []),
      ...(node.oneOf ?? []),
      ...(node.allOf ?? []),
    ].flatMap((each) => untold(each, path)),
    ...Object.entries(node.properties ?? {}).flatMap(([key, field]) => {
      const at = path ? `${path}.${key}` : key
      const told = typeof field === 'object' && Boolean(field.description)
      return [...(told ? [] : [at]), ...untold(field, at)]
    }),
  ]
}

describe('the command reference', () => {
  // After a change of a command, write the page again with
  // `pnpm --filter @rootnative/loupe exec vitest run -u src/cli/reference.test.ts`.
  // CI never writes it, so there an old page fails.
  it('is the same as docs/commands.md', async () => {
    await expect(commandReference(registry)).toMatchFileSnapshot(
      '../../../../docs/commands.md',
    )
  })

  it('has a help text for each option', () => {
    const missing = registry.list().flatMap((each) =>
      flagsOf(each)
        .filter((flag) => !flag.description)
        .map((flag) => `${each.name} --${flag.name}`),
    )

    expect(missing).toEqual([])
  })

  it('has a help text for each field of a result, also inside a field', () => {
    const missing = registry.list().flatMap((each) => {
      const schema = outputJsonSchema(each)
      // A schema that holds itself, as the tree of ui does, is in $defs.
      return [
        ...untold(schema, ''),
        ...Object.entries(schema.$defs ?? {}).flatMap(([name, def]) =>
          untold(def, `$defs.${name}`),
        ),
      ].map((path) => `${each.name} ${path}`)
    })

    expect(missing).toEqual([])
  })

  it('lists an option of 4 commands once, in the shared table', () => {
    const page = commandReference(
      createRegistry(
        ['one', 'two', 'three', 'four'].map((name) =>
          command(name, { device }),
        ),
      ),
    )

    expect(page.match(/\| `--device <string>` \|/g)).toHaveLength(1)
    expect(page).toContain(
      'It takes these [shared options](#shared-options): `--device`, `--adb-port`.',
    )
  })

  it('keeps an option of 3 commands in the table of each one', () => {
    const page = commandReference(
      createRegistry(
        ['one', 'two', 'three'].map((name) => command(name, { device })),
      ),
    )

    expect(page.match(/\| `--device <string>` \|/g)).toHaveLength(3)
    expect(page).not.toContain('takes these [shared options]')
  })

  it('gives the type of each result field, with a ? when it can be left out', () => {
    const page = commandReference(
      createRegistry([
        command(
          'read',
          {},
          {
            source: z.enum(['probe', 'page']).describe('Where it comes from.'),
            ms: z.number().int().optional().describe('How long it took.'),
            notes: z.array(z.string()).describe('The notes.'),
          },
        ),
      ]),
    )

    expect(page).toContain(
      '| `source: "probe" \\| "page"` | Where it comes from. |',
    )
    expect(page).toContain('| `ms?: number` | How long it took. |')
    expect(page).toContain('| `notes: string[]` | The notes. |')
  })

  it('names a field of every result once, not in each section', () => {
    const page = commandReference(
      createRegistry(
        ['one', 'two', 'three', 'four'].map((name) => command(name, {})),
      ),
    )

    expect(page).toContain('Each result can have `runnerStartMs`.')
    expect(page.match(/\| `runnerStartMs\?: number` \|/g)).toHaveLength(1)
    expect(page).not.toContain('(#shared-result-fields): `runnerStartMs`')
  })

  it('escapes a pipe in a cell and an angle bracket in a text', () => {
    const page = commandReference(
      createRegistry([
        command('turn', {
          to: z.enum(['left', 'right']).describe('Files go to <dir>/<n>.png.'),
        }),
      ]),
    )

    expect(page).toContain(
      '| `--to left\\|right` | Files go to \\<dir>/\\<n>.png. (required) |',
    )
  })

  it('gives the details after the summary, with a code span as it is', () => {
    const page = commandReference(
      createRegistry([
        defineCommand({
          name: 'save',
          summary: 'Save the screen',
          details: 'It writes `<out>.png`, not <out>.jpg.',
          input: z.object({}),
          output: z.object({}),
          run: () => ({}),
        }),
      ]),
    )

    expect(page).toContain(
      '## `save`\n\nSave the screen.\n\nIt writes `<out>.png`, not \\<out>.jpg.\n',
    )
  })
})
