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

function command(name: string, input: Record<string, z.ZodType>) {
  return defineCommand({
    name,
    summary: `Run ${name}`,
    input: z.object(input),
    output: z.object({}),
    run: () => ({}),
  })
}

const device = z.string().optional().describe('The device.')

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

  it('has a help text for each field of a result', () => {
    const missing = registry.list().flatMap((each) =>
      Object.entries(outputJsonSchema(each).properties ?? {})
        .filter(([, field]) => typeof field !== 'object' || !field.description)
        .map(([key]) => `${each.name} ${key}`),
    )

    expect(missing).toEqual([])
  })

  it('lists an option of 3 commands once, in the shared table', () => {
    const page = commandReference(
      createRegistry([
        command('one', { device }),
        command('two', { device }),
        command('three', { device }),
      ]),
    )

    expect(page.match(/\| `--device <string>` \|/g)).toHaveLength(1)
    expect(page).toContain(
      'It takes these [shared options](#shared-options): `--device`.',
    )
  })

  it('keeps an option of 2 commands in the table of each one', () => {
    const page = commandReference(
      createRegistry([command('one', { device }), command('two', { device })]),
    )

    expect(page.match(/\| `--device <string>` \|/g)).toHaveLength(2)
    expect(page).not.toContain('takes these [shared options]')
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
