/** Finds what is missing on this computer and says the exact command that repairs it. */
import { spawnSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { arch, platform, release } from 'node:os'
import { join } from 'node:path'
import { product } from '../product.ts'
import type { Lang } from '../cli/text.ts'

/** Everything the checks look at, so that tests can describe other computers. */
export type Machine = {
  platform: string; arch: string; node: string
  macos: string | null; translated: boolean
  /** Null on systems without glibc, such as Alpine. */
  glibc: string | null
  clang: string | null; linuxTool: string | null; wsl: boolean
  engine: boolean; ui: boolean; skill: boolean; mysqld: string | null
}
export type Check = { id: string; ok: boolean; required: boolean; text: string; fix?: string }

const NODE = [22, 18], GLIBC = [2, 27], CLANG_LINUX = [16], MACOS = [15]
const atLeast = (have: string, want: number[]) => {
  const parts = (/\d+(\.\d+)*/.exec(have)?.[0] ?? '0').split('.').map(Number)
  for (let i = 0; i < want.length; i++) { const d = (parts[i] ?? 0) - want[i]!; if (d !== 0) return d > 0 }
  return true
}

const ask = (command: string, args: string[]) => {
  const r = spawnSync(command, args, { encoding: 'utf8', timeout: 10_000, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] })
  return r.status === 0 ? r.stdout.trim() : null
}
export async function lookAround(root: string, engine: () => Promise<boolean>, mysqld: () => string | null): Promise<Machine> {
  const linux = platform() === 'linux', mac = platform() === 'darwin'
  const header = linux ? (process.report?.getReport() as { header?: { glibcVersionRuntime?: string } } | undefined)?.header : undefined
  return {
    platform: platform(), arch: arch(), node: process.versions.node,
    macos: mac ? ask('sw_vers', ['-productVersion']) : null, translated: mac && arch() === 'x64' && ask('sysctl', ['-n', 'sysctl.proc_translated']) === '1',
    glibc: header?.glibcVersionRuntime ?? null,
    clang: /version (\d[\d.]*)/.exec(ask(process.env.BLOOD_CC ?? 'clang', ['--version']) ?? '')?.[1] ?? null,
    linuxTool: linux ? ['apt-get', 'dnf', 'pacman', 'zypper', 'apk'].find((t) => ['/usr/bin', '/bin', '/sbin', '/usr/sbin'].some((d) => existsSync(join(d, t)))) ?? null : null,
    wsl: linux && /microsoft/i.test(release()),
    engine: await engine(), ui: existsSync(join(root, 'dist/ui/index.html')), skill: existsSync(join(root, 'skills', product.bin, 'SKILL.md')), mysqld: mysqld(),
  }
}

const INSTALL_CLANG: Record<string, string> = {
  'apt-get': 'sudo apt-get install clang', dnf: 'sudo dnf install clang', pacman: 'sudo pacman -S clang', zypper: 'sudo zypper install clang', apk: 'apk add clang',
}

export function diagnose(m: Machine, lang: Lang): Check[] {
  const say = (en: string, tr: string) => (lang === 'tr' ? tr : en), out: Check[] = []
  const add = (id: string, ok: boolean, text: string, fix?: string, required = true) => out.push({ id, ok, required, text, ...(ok || !fix ? {} : { fix }) })
  const { bin } = product

  add('node', atLeast(m.node, NODE), `Node.js ${m.node}`, say(`Install Node.js ${NODE.join('.')} or newer the way you installed this one, for example from https://nodejs.org`, `Node.js ${NODE.join('.')} ya da yenisini, bunu kurduğun yoldan kur; örneğin https://nodejs.org`))

  if (m.platform === 'darwin' && m.arch === 'arm64') {
    const ok = m.macos !== null && atLeast(m.macos, MACOS)
    add('system', ok, `macOS ${m.macos ?? '?'}, Apple silicon`, say(`The engine needs macOS ${MACOS[0]} or newer: System Settings > General > Software Update`, `Motor macOS ${MACOS[0]} ya da yenisini ister: Sistem Ayarları > Genel > Yazılım Güncelleme`))
  } else if (m.platform === 'darwin') {
    add('system', false, m.translated ? say('This is an Apple silicon Mac, but this Node.js is built for Intel', 'Bu bir Apple silicon Mac, ama buradaki Node.js Intel için derlenmiş') : say('Macs with an Intel processor are not supported: there is no engine for them', 'Intel işlemcili Mac desteklenmiyor: motorun bu sürümü yok'),
      m.translated ? say('Open a terminal without Rosetta and install the arm64 version of Node.js', 'Rosetta olmadan bir terminal aç ve Node.js\'in arm64 sürümünü kur') : say('Use a Mac with Apple silicon or a Linux computer (x64 or arm64, glibc)', 'Apple silicon bir Mac ya da Linux (x64 veya arm64, glibc) kullan'))
  } else if (m.platform === 'linux') {
    const cpu = m.arch === 'x64' || m.arch === 'arm64'
    const ok = cpu && m.glibc !== null && atLeast(m.glibc, GLIBC)
    add('system', ok, !cpu ? say(`Linux on ${m.arch}: there is no engine for it`, `${m.arch} üzerinde Linux: motorun bu sürümü yok`) : m.glibc === null ? say('Linux without glibc (musl, for example Alpine): there is no engine for it', 'glibc olmayan Linux (musl, örneğin Alpine): motorun bu sürümü yok') : `Linux ${m.arch}, glibc ${m.glibc}`,
      m.glibc === null || !cpu ? say('Use a distribution with glibc, for example the container image node:22-bookworm', 'glibc kullanan bir dağıtım seç, örneğin node:22-bookworm imajı') : say(`glibc ${GLIBC.join('.')} or newer is needed: use a newer release of your distribution`, `glibc ${GLIBC.join('.')} ya da yenisi gerekli: dağıtımının daha yeni bir sürümünü kullan`))
    // Tested in CI on x64 only.
    const where = m.wsl ? 'WSL' : m.arch === 'arm64' ? 'Linux arm64' : null
    if (ok && where) add('untested', true, say(`Not tested on ${where} yet: trust it only after "${bin} selftest"`, `${where} üzerinde henüz denenmedi: "${bin} selftest" geçmeden güvenme`), undefined, false)
  } else if (m.platform === 'win32' && m.arch === 'x64') {
    add('system', true, 'Windows x64')
    add('untested', true, say(`Windows is experimental: maps are tested there, comparing with running code is not. Run "${bin} selftest" first`, `Windows deneysel: haritalar orada deneniyor, çalışan kodla karşılaştırma denenmedi. Önce "${bin} selftest" çalıştır`), undefined, false)
  } else {
    add('system', false, say(`${m.platform} ${m.arch} is not supported: there is no engine for it`, `${m.platform} ${m.arch} desteklenmiyor: motorun bu sürümü yok`), say('Use macOS on Apple silicon or Linux with glibc', 'Apple silicon macOS ya da glibc kullanan bir Linux kullan'))
  }

  const clangOk = m.clang !== null && (m.platform === 'darwin' || atLeast(m.clang, CLANG_LINUX))
  add('clang', clangOk, m.clang ? `clang ${m.clang}` : say('clang is missing', 'clang yok'),
    m.platform === 'darwin' ? 'xcode-select --install' : m.platform === 'win32' ? say('winget install LLVM.LLVM, and the Visual Studio Build Tools with the C++ workload and a Windows SDK', 'winget install LLVM.LLVM, bir de C++ iş yükü ve Windows SDK ile Visual Studio Build Tools') : INSTALL_CLANG[m.linuxTool ?? ''] ?? say(`Install clang ${CLANG_LINUX[0]} or newer with your package manager`, `Paket yöneticinle clang ${CLANG_LINUX[0]} ya da yenisini kur`))
  add('engine', m.engine, m.engine ? `Blood ${product.engineVersion}` : say(`the engine (Blood ${product.engineVersion}) is not installed`, `motor (Blood ${product.engineVersion}) kurulu değil`), `${bin} doctor --install`)
  add('skill', m.skill, m.skill ? say('skill for the agents', 'ajan talimatı') : say('the skill is missing from the package', 'pakette ajan talimatı yok'), say('Install the package again', 'Paketi yeniden kur'))
  add('ui', m.ui, m.ui ? say('interface', 'arayüz') : say('the interface is not built', 'arayüz derlenmemiş'), 'npm run build:ui', false)
  add('mysql', m.mysqld !== null, m.mysqld ? `MySQL (${m.mysqld})` : say('mysqld is missing; it is needed only to play overlapping requests on real code', 'mysqld yok; yalnız çakışan istekleri gerçek kodda oynatmak için gerekli'),
    m.platform === 'darwin' ? 'brew install mysql' : say('Install MySQL 8.4, or set PATHSTORM_MYSQLD to its mysqld program', 'MySQL 8.4 kur ya da PATHSTORM_MYSQLD ile mysqld programını göster'), false)
  return out
}

export const packageVersion = (root: string) => (JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')) as { version: string }).version
