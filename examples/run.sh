#!/bin/sh
# Explores every example again and stores the results next to the maps.
# With --proof also the whole story of file-upload in real code; that needs MySQL and downloads mysql2.
set -eu
cd "$(dirname "$0")/.."
again() { # folder, result file, fix
  rm -rf .cache/example
  node src/engine/cli.ts explore "examples/$1" --unapproved --out .cache/example ${3:+--fix "$3"} >/dev/null
  mv .cache/example/result.json "examples/$1/$2"
  rm -rf .cache/example
}
again file-upload result.json
again double-charge result.json
again double-charge result-first-fix.json reuse
again file-upload-large result.json
again update-script result.json
[ "${1:-}" = --proof ] || exit 0
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
main="$PWD/src/cli/main.ts" story="$PWD/examples/file-upload/result-story.json"
mkdir "$work/.git" "$work/home"
# A home folder of its own: the language of the person who runs this must not end up in the example.
export PATHSTORM_CACHE="${PATHSTORM_CACHE:-${XDG_CACHE_HOME:-$HOME/.cache}/pathstorm}" HOME="$work/home"
cd "$work"
node "$main" language en >/dev/null
node "$main" example file-upload --proof --yes >/dev/null || [ $? = 1 ]
node "$main" report --json | node -e 'let s = ""; process.stdin.on("data", (d) => s += d).on("end", () => console.log(JSON.stringify(JSON.parse(s).result, null, 1)))' > "$story"
