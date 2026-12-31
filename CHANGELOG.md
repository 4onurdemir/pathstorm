# Changelog

Notable changes for users. Versions follow [semantic versioning](https://semver.org); before 1.0 a minor version may change file formats.

## Unreleased

- One language, chosen once: `setup` asks for it and never guesses, `pathstorm language` shows or changes it. The agent writes everything a person reads in it, and `check` refuses a map in another. An existing installation needs `pathstorm setup --language <code> --yes` once.
- `pathstorm example [name]` puts an example into the current folder, code included, and explores it; `--proof` also shows its bugs in the real code. The examples exist in English and Turkish.
- Maps can give words to the names and values of `show` (`fields`). Findings have a `summary`, and `report --final` waits until every finding has its sentences.
- The page is shown once, at the end. `open` uses the page and the server that are there already.

## 0.1.0

First complete version, for trial use. Developed and tested on a Mac with Apple silicon only.
