# Security

## Report a problem

Please use GitHub's private form: [Report a vulnerability](../../security/advisories/new), also found under the repository's Security tab. Do not open a public issue.

Say what you found, how to reproduce it, the version and system, and what an attacker could do with it. Only the latest release gets fixes.

## What the tool does on your machine

It runs code, on purpose:

- Exploring compiles and runs `map.blood`.
- Comparing and proving run the driver your agent wrote, and through it your project's code, with your user's rights and environment variables.

There is no sandbox. Using it on a repository you do not trust is like running that repository's tests.

These guards exist to stop mistakes, not a determined attacker:

- The user's ok is stored as a file. An agent with a shell can write that file.
- A run that empties tables refuses a database that does not look temporary, unless exactly that database is allowed.
- Proofs run on copies in a temporary folder.

A wrong verdict is a serious bug but usually not a security problem. Use the "Wrong result" issue form.

## In scope

- Opening, checking or viewing a map, result or report runs commands or script it should not.
- The local page can be reached from another machine, or by a website or another user without the token.
- The engine download is accepted although it does not match its pinned SHA-256.
- Files are written or deleted outside the project's own data folder, the tool's cache, temporary folders and the agent settings the user agreed to change.
- The check for temporary databases can be bypassed without the explicit permission.
- A published package does not match its source.

For problems in the engine itself, see the [Blood repository](https://github.com/anomalyco/blood).
