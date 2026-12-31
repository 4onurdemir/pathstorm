import type { Messages } from './i18n/en.ts'

type Row = { left: [number, string] | null; right: [number, string] | null; same: boolean }
type File = { name: string; hunks: { at: string; rows: Row[] }[] }
export function parseDiff(text: string): File[] {
  const files: File[] = []
  let file: File | null = null, l = 0, r = 0, minus: [number, string][] = [], plus: [number, string][] = []
  const flush = () => {
    const rows = file?.hunks.at(-1)?.rows
    for (let i = 0; rows && i < Math.max(minus.length, plus.length); i++) rows.push({ left: minus[i] ?? null, right: plus[i] ?? null, same: false })
    minus = []; plus = []
  }
  let inside = false
  for (const line of text.replace(/\n$/, '').split('\n')) {
    const head = /^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@(.*)/.exec(line)
    if (line.startsWith('--- ') && !minusLooksLikeCode(line, inside)) { flush(); file = { name: strip(line.slice(4)), hunks: [] }; files.push(file); inside = false }
    else if (line.startsWith('+++ ') && !inside) { const n = strip(line.slice(4)); if (file && n !== '/dev/null') file.name = n }
    else if (head) { flush(); if (!file) { file = { name: '', hunks: [] }; files.push(file) } l = +head[1]; r = +head[2]; file.hunks.push({ at: head[3].trim(), rows: [] }); inside = true }
    else if (inside && line[0] === '-') minus.push([l++, line.slice(1)])
    else if (inside && line[0] === '+') plus.push([r++, line.slice(1)])
    else if (inside && (line[0] === ' ' || line === '')) { flush(); file!.hunks.at(-1)!.rows.push({ left: [l++, line.slice(1)], right: [r++, line.slice(1)], same: true }) }
    else if (line.startsWith('diff ')) { flush(); inside = false }
  }
  flush()
  return files
}
const strip = (s: string) => s.replace(/\t.*$/, '').replace(/^[ab]\//, '')
/** A removed line that itself starts with "-- " looks like a file header. Real headers carry a path. */
const minusLooksLikeCode = (line: string, inside: boolean) => inside && !/^--- (a\/|\/dev\/null|\S+\/)/.test(line)

export function Diff({ text, t }: { text: string; t: Messages }) {
  const files = parseDiff(text)
  if (!files.length) return <pre class="raw">{text}</pre>
  return <>{files.map((f) => <figure class="diff" key={f.name}>
    <figcaption><code>{f.name}</code><span class="diff-heads" aria-hidden="true"><span>{t.changes.before}</span><span>{t.changes.after}</span></span></figcaption>
    <div class="diff-scroll" tabIndex={0} role="region" aria-label={f.name}>
      {f.hunks.map((h, i) => <div class="hunk" key={i}>
        {i > 0 && <div class="gap">{h.at || '⋯'}</div>}
        {h.rows.map((row, j) => <div class={row.same ? 'row same' : 'row'} key={j}>
          <Cell side="old" cell={row.left} on={!row.same} /><Cell side="new" cell={row.right} on={!row.same} />
        </div>)}
      </div>)}
    </div>
  </figure>)}</>
}
function Cell({ side, cell, on }: { side: 'old' | 'new'; cell: [number, string] | null; on: boolean }) {
  if (!cell) return <div class={`cell ${side} blank`} />
  return <div class={`cell ${side}${on ? ' on' : ''}`}><span class="no">{cell[0]}</span><code>{on && <i class="sign">{side === 'old' ? '−' : '+'}</i>}{cell[1] || ' '}</code></div>
}
