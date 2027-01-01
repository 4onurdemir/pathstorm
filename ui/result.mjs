/**
 * Builds the page of `pathstorm open` and writes it into the program as app/src/page/made.blood: the style with its fonts, the script, and the
 * signs for the tab. The file stays in the repository, so that the program can be built without Node. Its head names every file it was made
 * from, with the first digits of its SHA-256; tests compare them, here (tests/ui/result.test.ts) and in the program (app/tests/page).
 *
 *   npm ci --prefix ui && npm run result --prefix ui
 */
import { createHash } from 'node:crypto'
import { readFileSync, writeFileSync } from 'node:fs'
import { join, relative, sep } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = import.meta.dirname, root = join(here, '..')
export const TARGET = join(root, 'app/src/page/made.blood')
// Line ends can differ from one checkout to the next.
const bytesOf = (path) => { const b = readFileSync(path); return /\.(woff2|png)$/.test(path) ? b : Buffer.from(b.toString('utf8').replaceAll('\r\n', '\n')) }
export const stampOf = (path) => createHash('sha256').update(bytesOf(path)).digest('hex').slice(0, 16)
/** A raw text needs one # more than any run of them behind a quote inside. */
function raw(text) { let marks = '#'; while (text.includes(`"${marks}`)) marks += '#'; return `r${marks}"${text}"${marks}` }

export async function make() {
  const { build } = await import('esbuild')
  const common = { bundle: true, minify: true, target: 'es2022', jsx: 'automatic', jsxImportSource: 'preact', legalComments: 'none', charset: 'utf8', write: false, metafile: true, logLevel: 'warning', absWorkingDir: root }
  const js = await build({ ...common, entryPoints: ['ui/src/result/main.tsx'], format: 'iife' })
  const css = await build({ ...common, entryPoints: ['ui/src/result/result.css'], outdir: 'out', loader: { '.woff2': 'dataurl' } })
  const icon = (file, type) => `data:${type};base64,${readFileSync(join(here, 'brand', file)).toString('base64')}`
  // Nothing in the script may end it early or begin a comment of the page.
  const script = js.outputFiles[0].text.trim().replaceAll('</script', '<\\/script').replaceAll('<!--', '<\\!--'), style = css.outputFiles[0].text.trim()
  const files = [...new Set([...Object.keys(js.metafile.inputs), ...Object.keys(css.metafile.inputs)])].filter((f) => !f.includes('node_modules'))
  const inputs = [...files, 'ui/brand/icon-128.png', 'ui/brand/icon.svg', 'ui/package-lock.json', 'ui/result.mjs'].map((f) => relative(root, join(root, f)).split(sep).join('/')).sort()
  return `/// Made by ui/result.mjs from the files below; change those and run: npm run result --prefix ui
/// The page holds preact (MIT, Copyright (c) 2015-present Jason Miller) and the fonts Sofia Sans and Spline Sans Mono (SIL Open Font License 1.1); see NOTICE.md.
${inputs.map((f) => `// ${stampOf(join(root, f))} ${f}`).join('\n')}
namespace pathstorm.page

/// What the browser compares the script with: no other one runs in this page.
const SCREEN_SCRIPT_SHA: str = "${createHash('sha256').update(script).digest('base64')}"
const SCREEN_ICON_PNG: str = "${icon('icon-128.png', 'image/png')}"
const SCREEN_ICON_SVG: str = "${icon('icon.svg', 'image/svg+xml')}"
const SCREEN_STYLE: str = ${raw(style)}
const SCREEN_SCRIPT: str = ${raw(script)}
`
}
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const text = await make()
  writeFileSync(TARGET, text)
  console.log(`${relative(root, TARGET)}: ${(Buffer.byteLength(text) / 1024).toFixed(0)} KB`)
}
