#!/bin/sh
# Puts the finished program and its guide where a coding agent finds them. Nothing is overwritten without a copy.
#   tools/install.sh <program> [--yes]     install.sh --undo
set -eu
here=$(cd "$(dirname "$0")/.." && pwd)
bin="$HOME/.local/bin/pathstorm"; skill="$HOME/.claude/skills/pathstorm"; keep="$HOME/.local/state/pathstorm/before-0.5"
if [ "${1:-}" = "--undo" ]; then
  [ -d "$keep" ] || { echo "Nothing to take back."; exit 1; }
  rm -rf "$bin" "$skill"
  [ -e "$keep/bin" ] || [ -L "$keep/bin" ] && mv "$keep/bin" "$bin"
  [ -e "$keep/skill" ] || [ -L "$keep/skill" ] && mv "$keep/skill" "$skill"
  rm -rf "$keep"; echo "Taken back."; exit 0
fi
program=${1:?"which program? tools/install.sh <program>"}; "$program" --version >/dev/null
echo "Program: $bin"; echo "Guide:   $skill"
[ -d "$keep" ] && { echo "Already installed once. First: tools/install.sh --undo"; exit 1; }
first=$(command -v pathstorm || true)
[ -n "$first" ] && [ "$first" != "$bin" ] && echo "Note: '$first' comes first in your PATH and stays in use until ~/.local/bin stands before it."
if [ "${2:-}" != "--yes" ]; then printf 'Go on? [y/N] '; read -r a; [ "$a" = y ] || exit 1; fi
mkdir -p "$keep" "$(dirname "$bin")" "$(dirname "$skill")"
{ [ -e "$bin" ] || [ -L "$bin" ]; } && mv "$bin" "$keep/bin"
{ [ -e "$skill" ] || [ -L "$skill" ]; } && mv "$skill" "$keep/skill"
cp "$program" "$bin"; chmod +x "$bin"; cp -R "$here/skill/pathstorm" "$skill"
echo "Done. To take it back: tools/install.sh --undo"
