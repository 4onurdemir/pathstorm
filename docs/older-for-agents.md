# For agents: installing the older tool (0.4)

Only if the user asks for maps. Otherwise read [for-agents.md](for-agents.md).

Read this when a user asks you to install or set up this tool. To *use* the tool, read [the skill](../skills/pathstorm/SKILL.md) instead.

The user's request covers the steps below. Ask before anything that needs an administrator password, before you install or upgrade Node.js, a compiler or a database, and before you write into the user's agent instruction file. Do not change other settings.

## 1. Look at the system

```sh
uname -sm
node --version
clang --version
git --version
```

| `uname -sm` | Do |
|---|---|
| `Darwin arm64` | Run `sw_vers -productVersion`. 15 or newer: go on. Older: stop and say so |
| `Darwin x86_64` | Stop: Intel Macs are not supported. If `sysctl -n sysctl.proc_translated` prints `1`, this is an Apple silicon Mac running a translated terminal; ask the user to open a normal one |
| `Linux x86_64` or `Linux aarch64` | Run `ldd --version`. It must say glibc 2.27 or newer; musl (Alpine) is not supported. On `aarch64`, tell the user before you go on: "Linux on arm64 has not been tested yet" |
| Windows (`uname` missing, or it prints `MINGW` or `MSYS`) | x64 only. Tell the user: "Windows is experimental: maps are tested there, comparing with running code is not." Go on only if they still want it. If it fails, do not repair it by experiment; report the error |

Missing or too old:

- **Node.js** older than 22.18: tell the user, and update it the way it was installed, after they agree.
- **clang** on a Mac: `xcode-select --install` opens a window. The user has to click there. Wait until they say it is done.
- **clang** on Linux: version 16 or newer from the package manager. It needs the administrator password, so give the user the command.

## 2. Install

Work outside the user's project, for example in `~/tools`. If it is there already, use the update steps in [install.md](install.md#update).

```sh
mkdir -p ~/tools && cd ~/tools
git clone --depth 1 https://github.com/4onurdemir/pathstorm.git
cd pathstorm && npm pack && npm install -g ./pathstorm-*.tgz
```

If the global install is refused for missing rights, do not use `sudo`. Tell the user and offer to set an npm folder in their home directory.

Never use `npm install -g git+https://...` instead. Stop at the first command that fails.

Then go **back to the user's project folder** and:

0. Ask the user one question, and wait for the answer: **"In which language should I write the results?"** Do not guess it from the chat or the system, also if it looks obvious. You need the code of the language, for example `en`, `tr` or `de`. Everything a person reads will be in it; `pathstorm language <code>` changes it later. If the user named the language when asking for the installation, that is the answer.
1. Run `pathstorm setup --language <code> --dry-run`. It only shows what it would change in the settings of the agents it finds. Tell the user in one or two lines.
2. Run `pathstorm setup --language <code> --yes`. The engine is a download of about 140 MB. The user can take the changes back with `pathstorm setup --undo`.
3. `setup` also shows a short reminder text for the project's agent instruction file. Show it to the user and ask. Only after a yes, run `pathstorm setup --write-reminder --yes` in the project folder. Without an answer, leave it out and finish the rest.

If `setup` does not know the agent you are running in, connect it by hand as [install.md](install.md#which-agents) describes.

## 3. Check

```sh
pathstorm doctor
pathstorm selftest
```

Both must end with exit code 0. The self-test can take a minute. Lines marked "optional" in `doctor` are not errors. If `doctor` prints a repair, apply it under the rules at the top of this page and run it again. If `selftest` fails, stop and tell the user that the results cannot be trusted. Do not call the tool installed.

MySQL is optional. `pathstorm holds` runs the project's own test command and works without it; with it the tool can hold requests at a statement by itself. Mention it only if the user's project uses MySQL.

## 4. Restart the session

New skills and tools are usually read when a session starts. Do not try to use the tool in this session. Ask the user to close it and open a new one in their project.

## 5. Tell the user

Keep it short, and say only what you saw:

> It is installed, and its self-test passed. I connected it to <agents>. The source is in <folder>.
> Please start a new session. You do not have to do anything special after that: work as usual. After a fix for something that happens only sometimes, I will play it on the old and the new code and tell you whether it held, and what was not tried. This is a trial version.
> Not available here: <only what is missing, for example holding requests at a MySQL statement, because MySQL is not installed>.

If something did not work, say that first, with the exact error and the next step.

## Do not

- Do not draw a map of the user's project now. Installing is the whole task.
- Do not choose the language yourself.
- Do not commit the changes in the user's project.
- Do not go around a checksum error or an unsupported system.
