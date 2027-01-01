#!/bin/sh
# Puts the finished program and its guide where a coding agent finds them.
#   tools/install.sh <program> [--yes]     tools/install.sh --undo
# What was there before is copied first. Whatever stops this script (Ctrl-C, a full disk, a folder that cannot be written): the old program and the old
# guide are in their place, or --undo brings them back. --undo takes away only what this script put there.
set -eu
here=$(cd "$(dirname "$0")/.." && pwd)
bins="$HOME/.local/bin"; skills="$HOME/.claude/skills"; state="$HOME/.local/state/pathstorm"
bin="$bins/pathstorm"; skill="$skills/pathstorm"
# Beside their places, so that only a name has to change in the end. `aside`: the guide that is being replaced at this moment.
new_bin="$bins/.pathstorm.new"; new_skill="$skills/.pathstorm.new"; aside="$skills/.pathstorm.old"
# keep/bin and keep/skill: what was there before; missing if nothing was. keep/ours: a line for everything this script ever put there.
keep="$state/before-0.5"

there() { [ -e "$1" ] || [ -L "$1" ]; }
sum() { { if command -v shasum >/dev/null; then shasum -a 256; elif command -v sha256sum >/dev/null; then sha256sum; else cksum; fi; } | tr -d ' -'; }
# One word for what stands at this place, a link, a file or a folder with everything in it.
what_is() {
  if [ -L "$1" ]; then echo "link $(readlink "$1")" | sum
  elif [ -d "$1" ]; then (cd "$1" && find . ! -type d | LC_ALL=C sort | while IFS= read -r f; do if [ -L "$f" ]; then echo "$f link $(readlink "$f")"; else echo "$f $(wc -c < "$f")"; cat "$f"; fi; done) | sum
  elif [ -e "$1" ]; then sum < "$1"
  else echo nothing; fi
}
ours() { [ -f "$keep/ours" ] && grep -qx "$1 $(what_is "$2")" "$keep/ours"; }
copy() { rm -rf "$2"; cp -RPp "$1" "$2"; [ "$(what_is "$1")" = "$(what_is "$2")" ] || { echo "The copy of $1 is not whole. Nothing was replaced." >&2; exit 1; }; }
# The guide is a folder, and a folder cannot take the place of another in one step.
put_skill() { if there "$skill"; then mv "$skill" "$aside"; fi; mv "$new_skill" "$skill"; rm -rf "$aside"; }
# A script that was killed in that moment left the guide beside its place.
tidy() {
  if there "$aside" && ! there "$skill"; then mv "$aside" "$skill"; fi
  rm -rf "$aside" "$new_bin" "$new_skill" "$keep.part" "$keep.gone"
}
# How far it has come: nothing touched yet, the new things are being laid beside their places, names are changing, done.
now=begin
finish() {
  code=$?; trap - EXIT; [ $now = done ] || [ $now = begin ] || tidy || true
  case $code:$now in
    0:* | *:begin) ;;
    *:beside) echo "Stopped. What was there before is in its place." >&2 ;;
    *) echo "Stopped halfway. Run this again, or bring back what was there: tools/install.sh --undo" >&2 ;;
  esac
  exit $code
}
trap finish EXIT; trap 'exit 129' HUP; trap 'exit 130' INT; trap 'exit 143' TERM

if [ "${1:-}" = "--undo" ]; then
  [ -d "$keep" ] || { echo "Nothing to take back."; exit 1; }
  now=names; tidy; left=
  for name in bin skill; do
    if [ $name = bin ]; then at=$bin; else at=$skill; fi
    [ "$(what_is "$at")" = "$(what_is "$keep/$name")" ] && continue
    if there "$at" && ! ours $name "$at"; then echo "$at was changed since, so it is left as it is. What was there before: $keep/$name"; left=yes; continue; fi
    if ! there "$keep/$name"; then rm -rf "$at"
    elif [ $name = bin ]; then copy "$keep/bin" "$new_bin"; mv -f "$new_bin" "$bin"
    else copy "$keep/skill" "$new_skill"; put_skill; fi
  done
  if [ -z "$left" ]; then mv "$keep" "$keep.gone"; rm -rf "$keep.gone"; fi
  now=done; echo "Taken back."
  there "$bin" || echo "If you added the server to Claude Code: claude mcp remove --scope user pathstorm"
  exit 0
fi

program=${1:?"which program? tools/install.sh <program>"}
# Without a slash a shell would look for the name everywhere but here.
case $program in */*) ;; *) program=./$program ;; esac
[ -f "$program" ] || { echo "There is no file $program." >&2; exit 1; }
"$program" --version >/dev/null || { echo "$program does not run." >&2; exit 1; }
[ -f "$here/skill/pathstorm/SKILL.md" ] || { echo "The guide is missing: $here/skill/pathstorm" >&2; exit 1; }
if [ -d "$bin" ]; then echo "$bin is a folder. Move it away first." >&2; exit 1; fi
if [ -d "$keep" ]; then for name in bin skill; do
  if [ $name = bin ]; then at=$bin; else at=$skill; fi
  if there "$at" && ! ours $name "$at" && [ "$(what_is "$at")" != "$(what_is "$keep/$name")" ]; then echo "$at was changed since the last time. Move it away first; what was there before is in $keep." >&2; exit 1; fi
done; fi
echo "Program: $bin"; echo "Guide:   $skill"
first=$(command -v pathstorm || true)
if [ -n "$first" ] && [ "$first" != "$bin" ]; then echo "Note: '$first' comes first in your PATH and stays in use until ~/.local/bin stands before it."; fi
if [ "${2:-}" != "--yes" ]; then printf 'Go on? [y/N] '; read -r answer || answer=; [ "$answer" = y ] || { echo "Nothing was done."; exit 1; }; fi

# First everything that can go wrong: folders, the copy of the old, the new beside its place.
now=beside
mkdir -p "$bins" "$skills" "$state"
tidy
if [ ! -d "$keep" ]; then
  mkdir "$keep.part"
  if there "$bin"; then copy "$bin" "$keep.part/bin"; fi
  if there "$skill"; then copy "$skill" "$keep.part/skill"; fi
  : > "$keep.part/ours"; mv "$keep.part" "$keep"
fi
copy "$program" "$new_bin"; chmod +x "$new_bin"; copy "$here/skill/pathstorm" "$new_skill"
{ cat "$keep/ours"; echo "bin $(what_is "$new_bin")"; echo "skill $(what_is "$new_skill")"; } > "$keep/ours.new"; mv "$keep/ours.new" "$keep/ours"
# Now only names change.
now=names
mv -f "$new_bin" "$bin"; put_skill
now=done

echo "Done. To take it back: tools/install.sh --undo"
add="claude mcp add --scope user pathstorm -- '$bin' mcp"
# A server of this name cannot be added twice, so the older one has to go in the same line.
if grep -q '"pathstorm"' "$HOME/.claude.json" 2>/dev/null; then add="claude mcp remove --scope user pathstorm; $add"; fi
echo "To offer it to Claude Code as tools as well, run this once. This script does not change the settings of your agent:"
echo "  $add"
