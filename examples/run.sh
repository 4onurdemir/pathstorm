#!/bin/sh
# Explores every example again and stores the results next to the maps.
# examples/file-upload/story/run.ts adds the real code: proof, fix, comparison. It needs MySQL.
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
