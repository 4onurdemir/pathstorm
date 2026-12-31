/** Builds dist/ui: a served page (index.html, app.js, app.css, fonts) and report.html, one file for exports. */
import { build } from 'esbuild'
import { cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const here = import.meta.dirname, out = join(here, '../dist/ui')
const { names: product } = await import('../src/names.ts')
rmSync(out, { recursive: true, force: true }); mkdirSync(join(out, 'fonts'), { recursive: true })
const icon = (file, type) => `data:${type};base64,${readFileSync(join(here, 'brand', file)).toString('base64')}`
const icons = `<link rel="icon" type="image/png" sizes="128x128" href="${icon('icon-128.png', 'image/png')}">\n<link rel="icon" type="image/svg+xml" sizes="any" href="${icon('icon.svg', 'image/svg+xml')}">`
const page = readFileSync(join(here, 'index.html'), 'utf8').replace('<!--icons-->', () => icons).replace('__NAME__', product.name)
const common = { bundle: true, minify: true, target: 'es2022', jsx: 'automatic', jsxImportSource: 'preact', legalComments: 'none', write: false, logLevel: 'warning' }
const js = (await build({ ...common, entryPoints: [join(here, 'src/app.tsx')], format: 'esm' })).outputFiles[0].text
const css = async (loader) => (await build({ ...common, entryPoints: [join(here, 'src/styles.css')], outdir: out, loader: { '.woff2': loader }, assetNames: 'fonts/[name]' })).outputFiles.find((f) => f.path.endsWith('.css')).text
const put = (html, mark, text) => html.replace(mark, () => text)

writeFileSync(join(out, 'app.js'), js); writeFileSync(join(out, 'app.css'), await css('file'))
cpSync(join(here, 'assets/fonts'), join(out, 'fonts'), { recursive: true })
cpSync(join(here, 'node_modules/preact/LICENSE'), join(out, 'preact.LICENSE.txt'))
writeFileSync(join(out, 'index.html'), put(put(put(page, '<!--styles-->', '<link rel="stylesheet" href="app.css">'), '<!--data-->', ''), '<!--script-->', '<script type="module" src="app.js"></script>'))
writeFileSync(join(out, 'report.html'), put(put(put(page, '<!--styles-->', `<style>${await css('dataurl')}</style>`), '<!--data-->', '<script type="application/json" id="embedded-result">null</script>'),
  '<!--script-->', `<script type="module">${js.replaceAll('</script', '<\\/script')}</script>`))
console.log(`dist/ui built, app.js ${(js.length / 1024).toFixed(0)} KB`)
