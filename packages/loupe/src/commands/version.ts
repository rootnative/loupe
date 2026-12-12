import { z } from 'zod'
import { defineCommand } from '../core/command'
import { version } from '../version'

export const versionCommand = defineCommand({
  name: 'version',
  summary: 'Print the loupe version and the host it runs on',
  readOnly: true,
  input: z.object({}),
  output: z.object({
    loupe: z.string().describe('The version of loupe.'),
    node: z.string().describe('The version of Node.js that runs loupe.'),
    platform: z
      .string()
      .describe(
        'The operating system of this machine, as Node.js names it: darwin, linux or win32.',
      ),
    arch: z
      .string()
      .describe(
        'The processor of this machine, as Node.js names it: arm64 or x64.',
      ),
  }),
  run: () => ({
    loupe: version,
    node: process.version,
    platform: process.platform,
    arch: process.arch,
  }),
  format: (data) =>
    `loupe ${data.loupe} (node ${data.node}, ${data.platform} ${data.arch})`,
})
