/**
 * The files of the skill as they are installed. In the repository the skill links to documents outside
 * its folder; a copy in an agent's folder has no such neighbours, so those documents come along and
 * links that would lead nowhere become plain words.
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { basename, dirname, join, relative, resolve, sep } from 'node:path'

function filesIn(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).filter((d) => !d.name.startsWith('.')).flatMap((d) => d.isDirectory() ? filesIn(join(dir, d.name)) : d.isFile() ? [join(dir, d.name)] : []).sort()
}
/** Names of files as they stand in links and in the package, on every system. */
const slashes = (path: string) => path.split(sep).join('/')
const LINK = /\[([^\]\n]*)\]\(([^)\s]+)\)/g
const isWeb = (to: string) => /^[a-z][a-z0-9+.-]*:/i.test(to) || to.startsWith('#')

export function skillFiles(skill: string, root = resolve(skill, '../..')): Map<string, Buffer> {
  const out = new Map<string, Buffer>(), extra = new Map<string, string>()
  const inside = (path: string, dir: string) => path.startsWith(dir + sep)
  const rewrite = (file: string, at: string, mayAdd: boolean) => readFileSync(file, 'utf8').replace(LINK, (whole, label: string, to: string) => {
    if (isWeb(to)) return whole
    const [path, anchor] = to.split('#') as [string, string | undefined], target = resolve(dirname(file), path), tail = anchor ? `#${anchor}` : ''
    let place: string | undefined
    if (existsSync(target) && inside(target, resolve(skill))) place = slashes(relative(resolve(skill), target))
    else if (extra.has(target)) place = extra.get(target)
    else if (mayAdd && existsSync(target) && inside(target, root) && target.endsWith('.md')) extra.set(target, place = `docs/${basename(target)}`)
    if (place === undefined) return label
    const link = slashes(relative(dirname(at), place))
    return `[${label === to ? link : label.endsWith(path) && path.startsWith('..') ? basename(path) : label}](${link}${tail})`
  })
  for (const file of filesIn(skill)) {
    const at = slashes(relative(skill, file))
    out.set(at, file.endsWith('.md') ? Buffer.from(rewrite(file, at, true)) : readFileSync(file))
  }
  // Documents that came along may point at each other, but bring no further ones.
  for (const [file, at] of [...extra]) out.set(at, Buffer.from(rewrite(file, at, false)))
  return out
}
