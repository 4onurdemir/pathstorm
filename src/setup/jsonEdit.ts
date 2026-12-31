/**
 * Changes one entry of a settings file as text. Comments, order, spacing and everything that is not
 * ours stay byte for byte. Reads JSON with comments and trailing commas.
 */
type Node = { start: number; end: number; members?: Member[] }
type Member = { key: string; start: number; value: Node }

class Reader {
  readonly text: string
  at = 0
  constructor(text: string) { this.text = text }
  fail(what: string): never { throw new Error(`${what} at line ${this.text.slice(0, this.at).split('\n').length}`) }
  match(pattern: RegExp): string | null {
    pattern.lastIndex = this.at
    const m = pattern.exec(this.text)
    if (m) this.at = pattern.lastIndex
    return m ? m[0] : null
  }
  skip() { this.match(/(?:[\s\uFEFF]+|\/\/[^\n]*|\/\*[\s\S]*?\*\/)*/y) }
  string(): string {
    const raw = this.match(/"(?:\\.|[^"\\\n])*"/y)
    if (raw === null) this.fail('expected a text in double quotes')
    return JSON.parse(raw) as string
  }
  value(): Node {
    this.skip()
    const start = this.at, c = this.text[start]
    if (c === '"') { this.string(); return { start, end: this.at } }
    if (c === '{' || c === '[') {
      const close = c === '{' ? '}' : ']', members: Member[] = []
      this.at++
      for (let first = true; ; first = false) {
        this.skip()
        if (this.text[this.at] === close) { this.at++; return { start, end: this.at, ...(c === '{' ? { members } : {}) } }
        if (!first) {
          if (this.text[this.at] !== ',') this.fail(`expected , or ${close}`)
          this.at++
          this.skip()
          if (this.text[this.at] === close) continue
        }
        if (c === '[') { this.value(); continue }
        const from = this.at, key = this.string()
        this.skip()
        if (this.text[this.at] !== ':') this.fail('expected :')
        this.at++
        if (members.some((m) => m.key === key)) this.fail(`"${key}" appears twice`)
        members.push({ key, start: from, value: this.value() })
      }
    }
    if (this.match(/true|false|null|-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?/y) === null) this.fail('not valid JSON')
    return { start, end: this.at }
  }
}

function parse(text: string): Node & { members: Member[] } {
  const r = new Reader(text), root = r.value()
  r.skip()
  if (r.at !== text.length) r.fail('something follows the end')
  if (!root.members) throw new Error('the file does not hold a JSON object')
  return root as Node & { members: Member[] }
}

function find(text: string, path: string[]): { parent: Node & { members: Member[] }; member: Member | undefined; depth: number } {
  let parent = parse(text)
  for (let i = 0; ; i++) {
    const member = parent.members.find((m) => m.key === path[i])
    if (!member || i === path.length - 1) return { parent, member, depth: i }
    if (!member.value.members) throw new Error(`"${path.slice(0, i + 1).join('.')}" is not an object`)
    parent = member.value as Node & { members: Member[] }
  }
}

/** The raw text of an entry, or null. */
export function getRaw(text: string, path: string[]): string | null {
  if (text.trim() === '') return null
  const { member, depth } = find(text, path)
  return member && depth === path.length - 1 ? text.slice(member.value.start, member.value.end) : null
}
export const keysAt = (text: string, path: string[]): string[] | null => {
  if (text.trim() === '') return null
  const raw = path.length === 0 ? text : getRaw(text, path)
  return raw === null ? null : (new Reader(raw).value().members?.map((m) => m.key) ?? null)
}

const lineIndent = (text: string, at: number) => /^[ \t]*/.exec(text.slice(text.lastIndexOf('\n', at - 1) + 1))![0]

/** Sets an entry; missing objects on the way are made. `raw` is JSON text. */
export function setRaw(text: string, path: string[], raw: string): string {
  if (text.trim() === '') return `{\n  ${nest(path, raw, '  ', '  ', '\n')}\n}\n`
  const { parent, member, depth } = find(text, path)
  if (member) return text.slice(0, member.value.start) + raw + text.slice(member.value.end)
  const nl = text.includes('\r\n') ? '\r\n' : '\n', last = parent.members.at(-1)
  const oneLine = !text.slice(parent.start, parent.end).includes('\n') && parent.members.length > 0
  const outer = lineIndent(text, parent.start)
  const root = parse(text), sample = root.members[0]
  const unit = (sample && text.slice(root.start, sample.start).includes('\n') ? lineIndent(text, sample.start) : '') || '  '
  const indent = last && !oneLine ? lineIndent(text, last.start) : outer + unit
  const entry = nest(path.slice(depth), raw, indent, unit, nl)
  if (oneLine) return `${text.slice(0, last!.value.end)}, ${nest(path.slice(depth), raw, null, unit, nl)}${text.slice(last!.value.end)}`
  if (last) return `${text.slice(0, last.value.end)},${nl}${indent}${entry}${text.slice(last.value.end)}`
  // An empty object: what stood between the braces is kept behind the entry only if it was more than spaces.
  const inside = text.slice(parent.start + 1, parent.end - 1)
  if (inside.trim() !== '') return `${text.slice(0, parent.end - 1).trimEnd()}${nl}${indent}${entry}${nl}${outer}${text.slice(parent.end - 1)}`
  return `${text.slice(0, parent.start + 1)}${nl}${indent}${entry}${nl}${outer}${text.slice(parent.end - 1)}`
}

function nest(path: string[], raw: string, indent: string | null, unit: string, nl: string): string {
  const key = `${JSON.stringify(path[0])}: `
  if (path.length === 1) return key + (indent === null ? raw : raw.replace(/\r?\n/g, nl + indent))
  if (indent === null) return `${key}{ ${nest(path.slice(1), raw, null, unit, nl)} }`
  return `${key}{${nl}${indent}${unit}${nest(path.slice(1), raw, indent + unit, unit, nl)}${nl}${indent}}`
}

/** Takes an entry out together with the comma that belongs to it. */
export function removeAt(text: string, path: string[]): string {
  const { parent, member, depth } = find(text, path)
  if (!member || depth !== path.length - 1) return text
  const i = parent.members.indexOf(member), before = parent.members[i - 1], after = parent.members[i + 1]
  if (before) return text.slice(0, before.value.end) + text.slice(member.value.end)
  if (after) return text.slice(0, member.start) + text.slice(after.start)
  const rest = text.slice(parent.start + 1, member.start) + text.slice(member.value.end, parent.end - 1).replace(/^\s*,/, '')
  return text.slice(0, parent.start + 1) + (rest.trim() === '' ? '' : rest) + text.slice(parent.end - 1)
}
