import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { registry } from './commands'
import { RULES } from './core/check'
import { ERROR_CODES } from './core/errors'

const ROOT = new URL('../../../', import.meta.url)
const GITHUB = 'https://github.com/rootnative/loupe/blob/main/'
const LLMS = 'packages/loupe/llms.txt'

// Git on Windows checks out text files with CRLF line ends.
function read(url: URL): string {
  return readFileSync(url, 'utf8').replace(/\r\n/g, '\n')
}

const pages = readdirSync(new URL('docs/', ROOT))
  .filter((name) => name.endsWith('.md'))
  .map((name) => `docs/${name}`)

// The anchor that GitHub gives a heading.
function slug(heading: string): string {
  return heading
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s_-]/gu, '')
    .replace(/\s/g, '-')
}

function anchorsOf(text: string): Set<string> {
  const outside = text.replace(/^```[\s\S]*?^```/gm, '')
  return new Set(
    [...outside.matchAll(/^#{1,6} (.+)$/gm)].map(([, heading]) =>
      slug(heading ?? ''),
    ),
  )
}

interface Link {
  link: string
  file: URL
  anchor: string | undefined
}

function linksOf(path: string): Link[] {
  const from = new URL(path, ROOT)
  return [...read(from).matchAll(/\]\(([^)\s]+)\)/g)]
    .map(([, link]) => link ?? '')
    .filter((link) => link.startsWith(GITHUB) || !/^[a-z]+:/.test(link))
    .map((link) => {
      const [target = '', anchor] = link.split('#')
      const file = link.startsWith(GITHUB)
        ? new URL(target.slice(GITHUB.length), ROOT)
        : new URL(target, from)
      return { link, file, anchor }
    })
}

describe('the docs', () => {
  it.each(RULES)('explain the rule %s', (rule) => {
    expect(read(new URL('docs/rules.md', ROOT))).toContain(`## \`${rule}\``)
  })

  it.each(ERROR_CODES)('explain the error code %s', (code) => {
    expect(read(new URL('docs/output.md', ROOT))).toContain(`| \`${code}\` |`)
  })

  it.each([...pages, 'packages/loupe/README.md', LLMS])(
    'link from %s to files and headings that exist',
    (path) => {
      const broken = linksOf(path)
        .filter(({ file, anchor }) => {
          if (!existsSync(file)) return true
          if (!anchor || !file.pathname.endsWith('.md')) return false
          return !anchorsOf(read(file)).has(anchor)
        })
        .map(({ link }) => link)

      expect(broken).toEqual([])
    },
  )

  it.each(pages)('have a link from the package README: %s', (page) => {
    expect(read(new URL('packages/loupe/README.md', ROOT))).toContain(
      `(${GITHUB}${page})`,
    )
  })
})

describe('llms.txt', () => {
  const llms = read(new URL(LLMS, ROOT))

  it.each(pages)('links the page %s', (page) => {
    expect(llms).toContain(`(${GITHUB}${page})`)
  })

  it.each(RULES)('links the rule %s', (rule) => {
    expect(llms).toContain(`(${GITHUB}docs/rules.md#${rule})`)
  })

  it.each(registry.list().map(({ name }) => name))(
    'links the command %s',
    (name) => {
      expect(llms).toContain(`(${GITHUB}docs/commands.md#${name})`)
    },
  )
})
