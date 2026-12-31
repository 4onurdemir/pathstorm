/** Just enough reading of map.blood to compare two versions and to take a rule from one to the other. */

type Piece = { kind: 'code' | 'text' | 'comment'; start: number; end: number }
/** Cuts the source from `from` on into code, texts and comments. */
function* pieces(source: string, from = 0): Generator<Piece> {
  const special = /"(?:\\[\s\S]|[^"\\])*"?|'(?:\\.|[^'\\\n])'|\/\/[^\n]*|\/\*[\s\S]*?(?:\*\/|$)/g
  special.lastIndex = from
  let at = from
  for (let m = special.exec(source); m; m = special.exec(source)) {
    if (m.index > at) yield { kind: 'code', start: at, end: m.index }
    at = special.lastIndex
    yield { kind: m[0].startsWith('/') ? 'comment' : 'text', start: m.index, end: at }
  }
  if (at < source.length) yield { kind: 'code', start: at, end: source.length }
}
/** Calls `see` for every character of code until it answers true. */
function walk(source: string, from: number, see: (c: string, at: number) => boolean | void): void {
  for (const p of pieces(source, from)) if (p.kind === 'code') for (let i = p.start; i < p.end; i++) if (see(source[i]!, i)) return
}

/** Position behind the bracket that closes the one at `open`. */
function closing(source: string, open: number): number {
  let depth = 0, end = source.length
  walk(source, open, (c, at) => {
    if ('([{'.includes(c)) depth++
    else if (')]}'.includes(c) && --depth === 0) { end = at + 1; return true }
  })
  return end
}

/** Without comments and extra spacing. Texts are kept as they are. Line ends count, the language uses them. */
export function bare(source: string): string {
  let out = ''
  for (const p of pieces(source)) {
    const text = source.slice(p.start, p.end)
    out += p.kind === 'text' ? text : p.kind === 'comment' ? ' ' : text.replace(/[ \t\r]+/g, ' ').replace(/\s*\n\s*/g, '\n')
  }
  return out.replace(/ *\n\s*/g, '\n').replace(/  +/g, ' ').trim()
}

export type Fn = { name: string; start: number; end: number; text: string }
export function functionsIn(source: string): Map<string, Fn> {
  const out = new Map<string, Fn>()
  let until = 0
  walk(source, 0, (c, at) => {
    if (at < until || c !== 'f' || /\w/.test(source[at - 1] ?? ' ')) return
    const m = /^fn\s+([A-Za-z_]\w*)/.exec(source.slice(at, at + 200))
    if (!m) return
    let open = -1
    walk(source, at, (d, i) => { if (d === '{') { open = i; return true } })
    if (open < 0) return
    const pub = /pub\s+$/.exec(source.slice(Math.max(0, at - 20), at)), start = at - (pub?.[0].length ?? 0)
    until = closing(source, open)
    out.set(m[1]!, { name: m[1]!, start, end: until, text: source.slice(start, until) })
  })
  return out
}
/** Everything outside of functions: types, imports, attributes. */
export function outsideOf(source: string): string {
  let out = '', at = 0
  for (const f of functionsIn(source).values()) { out += source.slice(at, f.start); at = f.end }
  return bare(out + source.slice(at))
}

export type RuleCode = { id: string; call: string; helpers: Fn[] }
/** Each `kit.rule...("id", ...)` with the functions it uses, directly or through others. */
/** The functions a piece of code uses, directly or through others. */
function usedBy(text: string, fns: Map<string, Fn>, found = new Map<string, Fn>()): Map<string, Fn> {
  for (const [name, f] of fns) {
    if (name === 'rules' || found.has(name) || !new RegExp(`\\b${name}\\b`).test(bare(text))) continue
    found.set(name, f)
    usedBy(f.text.slice(f.text.indexOf('{')), fns, found)
  }
  return found
}
export function rulesIn(source: string): Map<string, RuleCode> {
  const fns = functionsIn(source), body = fns.get('rules'), out = new Map<string, RuleCode>()
  if (!body) return out
  const head = /kit\.rule\w*\s*\(\s*"([^"]+)"/g
  for (let m = head.exec(body.text); m; m = head.exec(body.text)) {
    const call = body.text.slice(m.index, closing(body.text, body.text.indexOf('(', m.index)))
    out.set(m[1]!, { id: m[1]!, call, helpers: [...usedBy(call.replace(/"[^"]*"/, '""'), fns).values()] })
    head.lastIndex = m.index + call.length
  }
  return out
}
/** One function with everything it uses, for comparing. */
export function wholeFunction(source: string, name: string): string {
  const fns = functionsIn(source), f = fns.get(name)
  return f ? [f, ...usedBy(f.text.slice(f.text.indexOf('{')), fns).values()].map((x) => bare(x.text)).join('\n') : ''
}
export const sameRule = (a: RuleCode, b: RuleCode) => meaning(a) === meaning(b)
const meaning = (r: RuleCode) => [bare(r.call), ...r.helpers.map((h) => bare(h.text)).sort()].join('\n')

/** `source` with nothing but the given rules of an older version, and that version's own helpers under other names. */
export function withRulesOf(source: string, rules: RuleCode[]): string {
  const body = functionsIn(source).get('rules')
  if (!body) throw new Error('the map has no function "rules"')
  const helpers = new Map(rules.flatMap((r) => r.helpers.map((h) => [h.name, h] as const)))
  const rename = (text: string) => [...helpers.keys()].reduce((s, name) => s.replace(new RegExp(`(?<![\\w."])${name}\\b(?!")`, 'g'), `${name}_agreed`), text)
  const list = `${body.text.slice(0, body.text.indexOf('{'))}{\n    [\n${rules.map((r) => `        ${rename(r.call)},`).join('\n')}\n    ]\n}`
  return `${source.slice(0, body.start)}${list}${source.slice(body.end)}\n${[...helpers.values()].map((h) => rename(h.text)).join('\n')}\n`
}
