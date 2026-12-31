/** Adds, replaces or removes one table of a TOML file as text; every other byte stays. */

/** Line numbers of table headers, not fooled by multi-line texts and lists. */
function headers(lines: string[]): { line: number; name: string }[] {
  const out: { line: number; name: string }[] = []
  let text: string | null = null, depth = 0
  lines.forEach((line, i) => {
    let at = 0
    if (!text && depth === 0) {
      const m = /^\s*\[\[?\s*([^\]]+?)\s*\]\]?\s*(?:#.*)?\r?$/.exec(line)
      if (m) { out.push({ line: i, name: m[1]!.replace(/\s*\.\s*/g, '.').replace(/["']/g, '') }); return }
    }
    while (at < line.length) {
      if (text) { const end = line.indexOf(text, at); if (end < 0) return; at = end + 3; text = null; continue }
      const three = line.slice(at, at + 3)
      if (three === '"""' || three === "'''") { text = three; at += 3; continue }
      const c = line[at]!
      if (c === '#') return
      if (c === '"' || c === "'") { at++; while (at < line.length && line[at] !== c) at += c === '"' && line[at] === '\\' ? 2 : 1; at++; continue }
      if (c === '[' || c === '{') depth++
      if (c === ']' || c === '}') depth = Math.max(0, depth - 1)
      at++
    }
  })
  return out
}

export type Block = { from: number; to: number; text: string }
/** The table and its sub-tables, as character positions. Blank lines and comments after it belong to what follows. */
export function findTable(text: string, name: string): Block | null {
  const lines = text.split('\n'), all = headers(lines), first = all.findIndex((h) => h.name === name || h.name.startsWith(`${name}.`))
  if (first < 0) return null
  let next = first + 1
  while (next < all.length && all[next]!.name.startsWith(`${name}.`)) next++
  let end = next < all.length ? all[next]!.line : lines.length
  while (end > all[first]!.line + 1 && /^\s*(#.*)?$/.test(lines[end - 1]!)) end--
  const pos = (line: number) => lines.slice(0, line).reduce((n, l) => n + l.length + 1, 0)
  const from = pos(all[first]!.line), to = Math.min(text.length, pos(end))
  return { from, to, text: text.slice(from, to) }
}

/** True when the parent table is written in a way that a new [parent.name] header would clash with. */
export function clashes(text: string, parent: string, name: string): boolean {
  const all = headers(text.split('\n')), lines = text.split('\n'), firstHeader = all[0]?.line ?? lines.length
  const top = lines.slice(0, firstHeader).some((l) => new RegExp(`^\\s*["']?${parent}["']?\\s*[=.]`).test(l))
  const at = all.findIndex((h) => h.name === parent)
  const inside = at >= 0 && lines.slice(all[at]!.line + 1, all[at + 1]?.line ?? lines.length).some((l) => new RegExp(`^\\s*["']?${name}["']?\\s*[=.]`).test(l))
  return top || inside
}

export function setTable(text: string, name: string, body: string[]): string {
  const nl = text.includes('\r\n') ? '\r\n' : '\n', block = [`[${name}]`, ...body].join(nl) + nl, old = findTable(text, name)
  if (old) return text.slice(0, old.from) + (old.to === text.length && !old.text.endsWith('\n') ? block.slice(0, -nl.length) : block) + text.slice(old.to)
  if (text === '') return block
  return text + (text.endsWith('\n') ? '' : nl) + nl + block
}
export function removeTable(text: string, name: string): string {
  const old = findTable(text, name)
  // The empty line in front came with the table.
  return old ? text.slice(0, old.from).replace(/(\r?\n)\r?\n$/, '$1') + text.slice(old.to) : text
}
