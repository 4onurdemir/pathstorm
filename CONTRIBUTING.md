# Contributing

Bug reports, small fixes and examples of wrong results are welcome. For a bug fix you can open a pull request straight away. For a new command, a new database or a change to what a result means, open an issue first; [DECISIONS.md](DECISIONS.md) has the reasons behind the current shape.

Security problems go through [SECURITY.md](SECURITY.md), not a public issue.

## Set up

You need Node 22.18 or newer. The engine also needs `clang`: the Xcode Command Line Tools on macOS, version 16 or newer from your package manager on Linux.

```sh
npm ci
npm ci --prefix ui
npm run engine -- setup      # downloads the pinned engine into the tool's own cache, about 140 MB
npm run engine -- selftest   # maps whose answers are known
npm test
```

Node runs the TypeScript sources directly, so there is no build step while you work. `npm run build` and `npm run build --prefix ui` make `dist/`.

### Tests that skip themselves

The tests that compare a map with real code start their own temporary MySQL server. Without the programs below they skip, and a skipped test is not a pass.

| For | You need |
|---|---|
| All of them | `mysqld` (8.4 is the version we test with) and `php` with PDO MySQL. Set `PATHSTORM_MYSQLD` if `mysqld` is in an unusual place |
| Python | `python3 -m pip install --target "$DIR/py" pymysql` |
| TypeScript | `npm install --prefix "$DIR/node" mysql2` |

Set `PATHSTORM_TEST_CLIENTS` to that `$DIR`.

## Where things are

| Path | What |
|---|---|
| `docs/CONTRACT.md` | Shared types, file formats and words. Change it first, then the code |
| `engine/`, `src/engine/` | The engine program, and the only code that knows about Blood |
| `src/bind/` | Comparing a map with real code, races and proofs |
| `src/cli/`, `src/mcp/`, `src/report/`, `src/server/`, `src/setup/` | Commands, MCP server, report, local page, agent setup |
| `ui/` | The local page and the exported report. `ui/src/result` is the page of `pathstorm open` in `app/`; `npm run result --prefix ui` puts it into the program |
| `skills/` | Instructions for agents |
| `examples/` | Maps to learn from |

## Rules for a change

- **A test that fails without it.** Run it against the old code once to be sure.
- **Never make an unfinished run look finished.** Partial, crashed, sampled and untested each keep their own name. If a check cannot run, say so.
- **Judge in code, not in a prompt.** The tool calls no model and has no network access while it explores or judges.
- **Few dependencies.** Say in the pull request why a new one is worth it.
- **The same words everywhere:** map, actor, step, rule, explore paths, possible bug, confirmed bug, safeguard. The product name comes from `src/product.ts`.
- **Update `CHANGELOG.md`** under "Unreleased" when users will notice.

## Following the engine

The pinned version is in `engine/engine.json`. `.github/workflows/engine-update.yml` looks for a newer Blood release every day and keeps one pull request, on the branch `engine-update`, or one issue if a check fails. Do not push to that branch; the workflow rewrites it. If our code has to change for a new engine, do both in a branch of your own:

```sh
node scripts/engine-bump.mjs <version>
npm run engine -- setup
npm run test:engine-compat
npm test
```

GitHub does not start CI for a pull request made with the workflow's own token. The update workflow therefore runs the same checks (`test.yml`) before it opens the pull request, and puts the result on the commit as a status.

For maintainers: the workflow needs "Allow GitHub Actions to create and approve pull requests" in the repository's Actions settings.

## Before you push

```sh
node scripts/check-public.mjs
```

It looks for home folder paths, keys, e-mail addresses, authorship lines of AI tools and large files, in what git would commit and in commit messages. Put names that must stay private in `PATHSTORM_PRIVATE_NAMES`, separated by commas. After a build, `--pack` does the same for the npm package and checks that nothing is missing from it.

You may use any tool to write a change. The person who opens the pull request is its author and answers for it, so leave out lines that credit a tool.

## Licence

The project uses [MITNC-1.0](LICENSE): permissive terms, with a section that grants no rights to Anthropic, PBC, its affiliates and those acting for them. It is not an OSI-approved open source licence. Read section 2 before you contribute. By opening a pull request you agree that your change is published under the same licence.
