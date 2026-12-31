#!/usr/bin/env node
/**
 * Fails when something that should stay private is about to become public.
 *
 *   node scripts/check-public.mjs          files git would commit (tracked, staged, new and not ignored) and commit messages
 *   node scripts/check-public.mjs --pack   the files `npm pack` would ship; build first
 *
 * PATHSTORM_PRIVATE_NAMES: names that must not appear, separated by commas or new lines.
 * Output names the place and the kind of hit, never the value, because CI logs can be public.
 * It reads files as they are on disk. A clean run means these patterns were not found, nothing more.
 */
import { execFileSync } from 'node:child_process'
import { lstatSync, readFileSync, readlinkSync } from 'node:fs'
import { join } from 'node:path'
import { answerOf, npm } from './npm.mjs'

const root = join(import.meta.dirname, '..')
const MAX_BYTES = 5 * 1000 * 1000
const run = (command, args, options = {}) => execFileSync(command, args, { cwd: root, encoding: 'utf8', maxBuffer: 1 << 28, ...options })

/** Reserved for documentation (RFC 2606), or an address that is not a mailbox. */
const ALLOWED_EMAILS = [/@(?:[\w-]+\.)*example\.(?:com|net|org)$/i, /\.(?:example|test|invalid|localhost)$/i, /^git@github\.com$/i, /^support@github\.com$/ /* the sign-off of Dependabot */, /@users\.noreply\.github\.com$/i]
/** Notices of bundled third-party work must stay complete, addresses included. */
const THIRD_PARTY_NOTICE = /\.LICENSE\.txt$/
/** Stand-ins used in documentation, and the home folder of a CI runner. */
const HOME = /(?<![\w.])(?:\/(?:Users|home)\/|\/?[A-Za-z]:[\\/]{1,2}Users[\\/]{1,2})(?!(?:you|user|username|name|runner|example|Shared)(?![\w.-]))[\w.-]+/g
const USER_TEMP = /\/var\/folders\/\w\w\/\w{8,}/g
const EMAIL = /[\w.%+-]+@[a-z0-9](?:[a-z0-9.-]*[a-z0-9])?\.[a-z]{2,}(?![\w-])/gi
const AI = String.raw`(?:claude|anthropic|chatgpt|gpt-?\d|openai|codex|copilot|gemini|qwen|cursor|devin|aider)`
const AUTHORSHIP = new RegExp([
  String.raw`(?:co-?authored|signed-?off|assisted|generated)-?by:.*\b${AI}`,
  String.raw`\b(?:generated|written|created|authored|made) (?:with|by) \[?${AI}\b`,
  String.raw`^\W*${AI}-session:`,
].join('|'), 'gim')
const SECRETS = {
  'private key': /-----BEGIN [A-Z ]*PRIVATE KEY/g,
  'AWS key': /\b(?:AKIA|ASIA)[A-Z0-9]{16}\b/g,
  'GitHub token': /\b(?:gh[pousr]_[A-Za-z0-9]{36,}|github_pat_\w{50,})/g,
  'npm token': /\bnpm_[A-Za-z0-9]{36}\b/g,
  'API key': /\b(?:sk|pk|rk)[-_](?:[A-Za-z]+[-_])*[A-Za-z0-9_-]{20,}/g,
  'Google key': /\bAIza[\w-]{35}/g,
  'Slack token': /\bxox[abeoprs]-[\w-]{10,}|hooks\.slack\.com\/services\/\w+/g,
  'Telegram token': /\b\d{8,10}:AA[\w-]{33}\b/g,
  'signed token': /\beyJ[\w-]{10,}\.eyJ[\w-]{10,}\.[\w-]{10,}/g,
  'password in a URL': /\b[a-z][a-z0-9+.-]*:\/\/[^\s/:@'"`$<{]+:[^\s/@'"`$<{]+@/gi,
  'hard-coded secret': /\b\w*(?:password|passwd|secret|token|api_?key)["']?\s*[:=]\s*["'](?=[^"']*\d)(?=[^"']*[a-z])[\w+/=.-]{16,}["']/gi,
}
const SECRET_FILE = /(?:^|\/)(?:\.env(?!\.example$)(?:\..+)?|\.npmrc|\.netrc|id_(?:rsa|ed25519|ecdsa)|credentials\.json|settings\.local\.json|[^/]+\.(?:pem|p12|pfx|key|keystore))$/i

const escape = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
const names = (process.env.PATHSTORM_PRIVATE_NAMES ?? '').split(/[,\n]/).map((n) => n.trim()).filter(Boolean)
// Short names only as whole words, because they turn up inside ordinary words.
const PRIVATE = names.map((n) => new RegExp(n.length < 6 ? `(?<![\\p{L}\\p{N}])${escape(n)}(?![\\p{L}\\p{N}])` : escape(n), 'giu'))

const hits = []
const hit = (place, kind) => hits.push({ place, kind })

function find(place, text, kind, pattern, allowed = () => false) {
  for (const match of text.matchAll(pattern)) {
    if (!allowed(match[0])) hit(`${place}:${text.slice(0, match.index).split('\n').length}`, kind)
  }
}
const findNames = (place, text) => PRIVATE.forEach((pattern, i) => find(place, text, `private name (entry ${i + 1} of the list)`, pattern))

function checkText(place, text, { emails = true } = {}) {
  find(place, text, 'home folder path', HOME)
  find(place, text, 'personal temp folder path', USER_TEMP)
  if (emails) find(place, text, 'e-mail address', EMAIL, (found) => ALLOWED_EMAILS.some((ok) => ok.test(found)))
  find(place, text, 'AI authorship line', AUTHORSHIP)
  for (const [kind, pattern] of Object.entries(SECRETS)) find(place, text, kind, pattern)
  findNames(place, text)
}

function checkFile(path) {
  let stat
  try { stat = lstatSync(join(root, path)) } catch (error) { if (error.code === 'ENOENT') return false; throw error }
  if (stat.isDirectory()) { hit(path, 'nested repository'); return true }
  if (PRIVATE.some((p) => path.search(p) >= 0)) hit(path, 'private name in the path')
  if (SECRET_FILE.test(path)) hit(path, 'file that usually holds secrets')
  if (stat.size > MAX_BYTES) hit(path, `file over ${MAX_BYTES / 1e6} MB`)
  const bytes = stat.isSymbolicLink() ? Buffer.from(readlinkSync(join(root, path))) : readFileSync(join(root, path))
  if (bytes.includes(0)) {
    // Binary: names and paths can hide in metadata; the other patterns would only match noise.
    const text = bytes.toString('latin1')
    find(path, text, 'home folder path in a binary file', HOME)
    findNames(path, text)
  } else checkText(path, bytes.toString('utf8'), { emails: !THIRD_PARTY_NOTICE.test(path) })
  return true
}

function packedFiles() {
  const answer = answerOf(run(...npm(['pack', '--dry-run', '--json', '--ignore-scripts'])))
  return (Array.isArray(answer) ? answer[0] : Object.values(answer)[0]).files.map((f) => f.path.replaceAll('\\', '/'))
}

function checkPackage(files) {
  const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')), shipped = new Set(files)
  const need = (path, why) => { if (!shipped.has(path.replace(/^\.\//, ''))) hit(path, `missing from the package: ${why}`) }
  const bins = typeof pkg.bin === 'string' ? [pkg.bin] : Object.values(pkg.bin ?? {})
  if (bins.length === 0) hit('package.json', 'no "bin": the package installs no command')
  for (const path of bins) need(path, 'named in "bin"')
  need('LICENSE', 'the licence text')
  need('README.md', 'the page npm shows')
  need('engine/main.blood', 'the engine program')
  for (const path of ['dist/ui/index.html', 'dist/ui/report.html']) need(path, 'the interface; run the UI build')
  // The compiler copies only TypeScript, so files read at run time are easy to lose.
  for (const name of ['pathstorm.php', 'pathstorm_driver.py']) {
    if (!files.some((f) => f.endsWith(`/${name}`))) hit(name, 'missing from the package: driver loop users copy')
  }
  for (const path of files) {
    if (/(?:^|\/)(?:node_modules|tests?|\.github|\.fixtures|\.pathstorm)\//.test(path)) hit(path, 'does not belong in the package')
  }
}

const pack = process.argv.includes('--pack')
const listed = pack ? packedFiles() : [...new Set(run('git', ['ls-files', '-z', '--cached', '--others', '--exclude-standard']).split('\0').filter(Boolean))]
const read = listed.filter(checkFile).length
if (pack) checkPackage(listed)

let commits = 0
if (!pack && run('git', ['for-each-ref', '--count=1']).trim()) {
  for (const entry of run('git', ['log', '--branches', '--tags', '--remotes', 'HEAD', '-z', '--format=%h%n%B']).split('\0').filter(Boolean)) {
    const cut = entry.indexOf('\n')
    checkText(`commit ${entry.slice(0, cut)}`, entry.slice(cut + 1))
    commits++
  }
}

for (const { place, kind } of hits) console.error(`${place}  ${kind}`)
if (names.length === 0) console.error('note: PATHSTORM_PRIVATE_NAMES is not set, so private names were NOT checked')
console.error(`${hits.length} hits in ${read} files${pack ? ' of the package' : ` and ${commits} commit messages`}${names.length ? `, ${names.length} private names checked` : ''}`)
if (read === 0) { console.error('nothing was read, which is not a clean result'); process.exit(1) }
process.exit(hits.length > 0 ? 1 : 0)
