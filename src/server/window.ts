/** Opens the page in a window of its own. The user's own browser profile and open windows are never used for that. */
import { spawn } from 'node:child_process'
import { accessSync, constants, mkdirSync } from 'node:fs'
import { homedir } from 'node:os'
import { posix, win32 } from 'node:path'

export type How = 'window' | 'tab' | 'none'
export type Launch = (command: string, args: string[]) => Promise<boolean>

/** Chrome, Edge, Brave and Chromium all know --app (a window without address bar) and --user-data-dir. */
export function browsersOf(platform: NodeJS.Platform, env: NodeJS.ProcessEnv, home = homedir()): string[] {
  // The paths of the asked system, whatever system this runs on.
  const { join, delimiter } = platform === 'win32' ? win32 : posix
  if (platform === 'darwin') {
    const apps = [['Google Chrome', 'Google Chrome'], ['Microsoft Edge', 'Microsoft Edge'], ['Brave Browser', 'Brave Browser'], ['Chromium', 'Chromium']]
    return apps.flatMap(([app, bin]) => ['/Applications', join(home, 'Applications')].map((dir) => join(dir, `${app}.app/Contents/MacOS/${bin}`)))
  }
  if (platform === 'win32') {
    const roots = [env.PROGRAMFILES, env['PROGRAMFILES(X86)'], env.LOCALAPPDATA].filter((r): r is string => !!r)
    return ['Google\\Chrome\\Application\\chrome.exe', 'Microsoft\\Edge\\Application\\msedge.exe', 'BraveSoftware\\Brave-Browser\\Application\\brave.exe', 'Chromium\\Application\\chrome.exe'].flatMap((p) => roots.map((r) => join(r, p)))
  }
  const names = ['google-chrome', 'google-chrome-stable', 'microsoft-edge', 'microsoft-edge-stable', 'brave-browser', 'chromium', 'chromium-browser']
  return names.flatMap((n) => (env.PATH ?? '').split(delimiter).filter(Boolean).map((d) => join(d, n)))
}

/** Without a screen a window would open nowhere, or on somebody else's screen. */
export function hasDisplay(env: NodeJS.ProcessEnv, platform: NodeJS.Platform = process.platform): boolean {
  if (env.SSH_CONNECTION && !env.DISPLAY) return false
  return platform === 'darwin' || platform === 'win32' || !!(env.DISPLAY || env.WAYLAND_DISPLAY)
}

const runnable = (path: string) => { try { accessSync(path, constants.X_OK); return true } catch { return false } }

/** True when the program started; its output and life are its own. Whether anything is on the screen, `arrived` tells. */
const start: Launch = (command, args) => new Promise((done) => {
  const child = spawn(command, args, { detached: true, stdio: 'ignore' })
  child.once('error', () => done(false))
  child.once('spawn', () => { child.unref(); done(true) })
})

export async function openWindow(url: string, o: { profileDir: string; platform?: NodeJS.Platform; env?: NodeJS.ProcessEnv; browsers?: string[]; launch?: Launch; /** Waits for the page itself to call. */ arrived?: () => Promise<boolean> }): Promise<How> {
  const platform = o.platform ?? process.platform, env = o.env ?? process.env, launch = o.launch ?? start, arrived = o.arrived ?? (async () => true)
  const browser = (o.browsers ?? browsersOf(platform, env)).find(runnable)
  if (browser) {
    // A profile of our own: a separate program instance, no sign-ins, nothing of the user's is opened or closed.
    mkdirSync(o.profileDir, { recursive: true, mode: 0o700 })
    if (await launch(browser, [`--app=${url}`, `--user-data-dir=${o.profileDir}`, '--no-first-run', '--no-default-browser-check', '--disable-sync', '--disable-features=Translate', '--window-size=1320,860']) && await arrived()) return 'window'
  }
  const [command, args] = platform === 'darwin' ? ['open', [url]] : platform === 'win32' ? ['rundll32', ['url.dll,FileProtocolHandler', url]] : ['xdg-open', [url]]
  return await launch(command as string, args as string[]) && await arrived() ? 'tab' : 'none'
}
