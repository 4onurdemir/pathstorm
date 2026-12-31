/** Where each supported coding agent keeps its MCP servers and looks for skills. Checked in the official documents on 2026-12-31. */
import { accessSync, constants, existsSync } from 'node:fs'
import { delimiter, join } from 'node:path'
import { keysAt } from './jsonEdit.ts'

export type AgentId = 'claude' | 'codex' | 'cursor' | 'gemini' | 'qwen' | 'opencode'
export type Command = { command: string; args: string[] }
type Home = { home: string; env: NodeJS.ProcessEnv }
export type Agent = {
  id: AgentId; name: string
  /** Signs that the agent is used here: its folder in the home folder, or its command. */
  folder: string; program: string
  config(h: Home): string
  format: 'json' | 'toml'
  /** Where the entry goes, given the present text of the file. */
  path(text: string, name: string): string[]
  entry(c: Command): Record<string, unknown>
  skills(h: Home): string
  /** The agent's instruction file in a project. */
  memory: string
}

const mcpServers = (_: string, name: string) => ['mcpServers', name]
/** Codex, Cursor, Gemini CLI, Qwen Code and OpenCode all read this folder, so one copy serves them all. */
const shared = (h: Home) => join(h.home, '.agents/skills')
const claudeDir = (h: Home) => h.env.CLAUDE_CONFIG_DIR

export const AGENTS: Agent[] = [
  {
    // https://code.claude.com/docs/en/mcp.md "User scope": ~/.claude.json, mcpServers, type stdio.
    // https://code.claude.com/docs/en/skills.md: ~/.claude/skills/<name>/SKILL.md
    id: 'claude', name: 'Claude Code', folder: '.claude', program: 'claude', format: 'json', memory: 'CLAUDE.md',
    config: (h) => join(claudeDir(h) ?? h.home, '.claude.json'), path: mcpServers,
    entry: (c) => ({ type: 'stdio', command: c.command, args: c.args, env: {} }),
    skills: (h) => join(claudeDir(h) ?? join(h.home, '.claude'), 'skills'),
  },
  {
    // https://developers.openai.com/codex/mcp: ~/.codex/config.toml, [mcp_servers.<name>] with command and args.
    // https://developers.openai.com/codex/skills: $HOME/.agents/skills
    id: 'codex', name: 'Codex', folder: '.codex', program: 'codex', format: 'toml', memory: 'AGENTS.md',
    config: (h) => join(h.env.CODEX_HOME ?? join(h.home, '.codex'), 'config.toml'), path: (_, name) => ['mcp_servers', name],
    entry: (c) => ({ command: c.command, args: c.args }), skills: shared,
  },
  {
    // https://cursor.com/docs/mcp.md: ~/.cursor/mcp.json, mcpServers, "type" required for stdio.
    // https://cursor.com/docs/skills.md: ~/.agents/skills and ~/.cursor/skills
    id: 'cursor', name: 'Cursor', folder: '.cursor', program: 'cursor', format: 'json', memory: 'AGENTS.md',
    config: (h) => join(h.home, '.cursor/mcp.json'), path: mcpServers,
    entry: (c) => ({ type: 'stdio', command: c.command, args: c.args }), skills: shared,
  },
  {
    // https://github.com/google-gemini/gemini-cli/blob/main/docs/tools/mcp-server.md: settings.json, mcpServers.
    // https://github.com/google-gemini/gemini-cli/blob/main/docs/cli/skills.md: ~/.gemini/skills or ~/.agents/skills
    id: 'gemini', name: 'Gemini CLI', folder: '.gemini', program: 'gemini', format: 'json', memory: 'GEMINI.md',
    config: (h) => join(h.home, '.gemini/settings.json'), path: mcpServers,
    entry: (c) => ({ command: c.command, args: c.args }), skills: shared,
  },
  {
    // https://github.com/QwenLM/qwen-code/blob/main/docs/users/features/mcp.md: ~/.qwen/settings.json, mcpServers.
    // https://github.com/QwenLM/qwen-code/blob/main/docs/users/features/skills.md: ~/.qwen/skills, also ~/.agents/skills
    id: 'qwen', name: 'Qwen Code', folder: '.qwen', program: 'qwen', format: 'json', memory: 'QWEN.md',
    config: (h) => join(h.home, '.qwen/settings.json'), path: mcpServers,
    entry: (c) => ({ command: c.command, args: c.args }), skills: shared,
  },
  {
    // https://opencode.ai/docs/mcp-servers and /docs/config: ~/.config/opencode/opencode.json(c), mcp.servers.<name>,
    // type local, the whole command as one list. https://opencode.ai/docs/skills: ~/.agents/skills
    // Older versions list servers directly under "mcp"; a file written that way keeps its form.
    id: 'opencode', name: 'OpenCode', folder: '.config/opencode', program: 'opencode', format: 'json', memory: 'AGENTS.md',
    config: (h) => ['opencode.jsonc', 'opencode.json'].map((f) => join(h.home, '.config/opencode', f)).find((f) => existsSync(f)) ?? join(h.home, '.config/opencode/opencode.json'),
    path: (text, name) => {
      const keys = keysAt(text, ['mcp']) ?? []
      return keys.some((k) => k !== 'servers' && k !== 'timeout') && !keys.includes('servers') ? ['mcp', name] : ['mcp', 'servers', name]
    },
    entry: (c) => ({ type: 'local', command: [c.command, ...c.args] }), skills: shared,
  },
]

export function onPath(program: string, env: NodeJS.ProcessEnv): string | null {
  for (const dir of (env.PATH ?? '').split(delimiter).filter(Boolean)) {
    for (const ending of process.platform === 'win32' ? ['.exe', '.cmd', ''] : ['']) {
      try { accessSync(join(dir, program + ending), constants.X_OK); return join(dir, program + ending) } catch { /* next */ }
    }
  }
  return null
}
export const isPresent = (a: Agent, h: Home) => existsSync(join(h.home, a.folder)) || onPath(a.program, h.env) !== null
