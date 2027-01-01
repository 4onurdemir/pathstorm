#!/bin/sh
# tools/install.sh in a home folder of its own. Stops it at every single step, in four ways, and looks whether the old program and the old guide survive.
#   sh tests-holds/install_test.sh [a word of the test]     All of it takes some minutes; with QUICK=1, as in `blood test`, only the hardest stops.
set -u; FAST=
app=$(cd "$(dirname "$0")/.." && pwd); all=$(cd "$(mktemp -d "${TMPDIR:-/tmp}/pathstorm-install-XXXXXX")" && pwd -P); only=${1:-}; bad=0; ran=0
trap 'chmod -R u+w "$all" 2>/dev/null; rm -rf "$all"' EXIT
fine() { ran=$((ran + 1)); }
wrong() { bad=$((bad + 1)); ran=$((ran + 1)); echo "WRONG $name: $*"; }
check() { what=$1; shift; if "$@"; then fine; else wrong "$what"; fi; }

# A copy of the script, a small guide, a new program beside them, and wrappers for the commands that change something.
mkdir -p "$all/app/tools" "$all/app/skill" "$all/shim"; cp "$app/tools/install.sh" "$all/app/tools/"; mkdir "$all/app/skill/pathstorm"; echo new > "$all/app/skill/pathstorm/SKILL.md"; echo new > "$all/app/skill/pathstorm/orders.md"
printf '#!/bin/sh\necho 0.5.0\n' > "$all/app/pathstorm"; chmod +x "$all/app/pathstorm"
for c in cp mv rm mkdir chmod; do cat > "$all/shim/$c" <<SHIM
#!/bin/sh
n=\$((\$(cat "$all/count") + 1)); echo \$n > "$all/count"
if [ "\$n" = "\$STOP_AT" ]; then
  case \$HOW in
    fail) echo "$c: No space left on device" >&2; exit 1 ;;
    half) [ $c = cp ] && { for last; do :; done; /bin/mkdir -p "\$(dirname "\$last")"; printf half > "\$last" 2>/dev/null; }; echo "$c: No space left on device" >&2; exit 1 ;;
    before) kill -\$SIG \$PPID; sleep 0.05; exit 1 ;;
    after) /bin/$c "\$@"; kill -\$SIG \$PPID; sleep 0.05; exit 0 ;;
  esac
fi
exec /bin/$c "\$@"
SHIM
done
# A thousand runs need a quicker sum than the real one.
mkdir "$all/fast"; printf '#!/bin/sh\nexec /usr/bin/cksum\n' > "$all/fast/shasum"; chmod +x "$all/shim"/* "$all/fast/shasum"

# $1: what was there before: nothing, files, links
new_home() {
  chmod -R u+w "$all/home" 2>/dev/null; rm -rf "$all/home"; H=$all/home; mkdir -p "$H/.local/bin" "$H/.claude/skills/other" "$H/old/guide"
  echo '{"mcpServers":{}}' > "$H/.claude.json"; echo '{}' > "$H/.claude/settings.json"; echo mine > "$H/.claude/skills/other/SKILL.md"; echo mine > "$H/.local/bin/other"
  echo "old program" > "$H/old/program"; chmod +x "$H/old/program"; echo "old guide" > "$H/old/guide/SKILL.md"; echo "old page" > "$H/old/guide/a page.md"
  case $1 in
    files) cp "$H/old/program" "$H/.local/bin/pathstorm"; cp -R "$H/old/guide" "$H/.claude/skills/pathstorm" ;;
    links) ln -s ../../old/program "$H/.local/bin/pathstorm"; ln -s "$H/old/guide" "$H/.claude/skills/pathstorm" ;;
  esac
  seen > "$all/before"
}
# Everything in the home folder except what the script keeps for itself.
seen() { (cd "$H" && find . -path ./.local/state -prune -o -print | LC_ALL=C sort | while IFS= read -r f; do if [ -L "$f" ]; then echo "$f -> $(readlink "$f")"; elif [ -f "$f" ]; then echo "$f $(cksum < "$f")"; else echo "$f"; fi; done); }
as_before() { seen > "$all/now"; cmp -s "$all/before" "$all/now" || { diff "$all/before" "$all/now" | head -5; false; }; }
install() { (cd "$all/app" && HOME=$H PATH=${P:-$FAST/usr/bin:/bin} STOP_AT=${STOP_AT:-0} HOW=${HOW:-} SIG=${SIG:-} sh tools/install.sh "$@" > "$all/out" 2>&1); }
installed() { [ "$(cat "$H/.local/bin/pathstorm")" = "$(cat "$all/app/pathstorm")" ] && [ -x "$H/.local/bin/pathstorm" ] && diff -r "$H/.claude/skills/pathstorm" "$all/app/skill/pathstorm" >/dev/null; }
says() { grep -q -- "$1" "$all/out"; }
start() { name=$1; case $name in *"$only"*) return 0 ;; *) return 1 ;; esac; }

if start "in and out again"; then for was in nothing files links; do name="in and out again, $was"
  new_home $was; check "install" install ./pathstorm --yes; check "is there" installed; check "one command for the agent" [ "$(grep -c 'claude mcp add' "$all/out")" = 1 ]
  check "settings of the agent" grep -q '"mcpServers":{}' "$H/.claude.json"; check "undo" install --undo; check "as before" as_before; check "nothing to undo" eval '! install --undo'
done; fi
if start "a bare name is the file in this folder"; then new_home files; check "install" install pathstorm --yes; check "is there" installed; fi
if start "a folder that does not exist behind a link"; then
  new_home files; rm -rf "$H/.claude/skills"; ln -s /Volumes/NoSuchDisk/skills "$H/.claude/skills"; seen > "$all/before"
  check "install fails" eval '! install ./pathstorm --yes'; check "again" eval '! install ./pathstorm --yes'; check "as before" as_before; install --undo; check "as before after undo" as_before
fi
if start "a folder that cannot be written"; then new_home files; chmod 555 "$H/.local/bin"; check "install fails" eval '! install ./pathstorm --yes'; chmod 755 "$H/.local/bin"; check "as before" as_before; fi
if start "nobody says yes"; then new_home files; check "no" eval 'echo n | install ./pathstorm && false || true'; check "as before" as_before; check "end of input" eval '! install ./pathstorm < /dev/null'; check "as before" as_before; fi
if start "a newer one over it"; then
  new_home files; install ./pathstorm --yes; echo '# newer' >> "$all/app/pathstorm"; echo newer >> "$all/app/skill/pathstorm/SKILL.md"
  check "install again" install ./pathstorm --yes; check "is there" installed; check "undo" install --undo; check "as before" as_before
fi
if start "what somebody else put there stays"; then
  new_home files; install ./pathstorm --yes; echo "my own" > "$H/.local/bin/pathstorm"; echo "my note" > "$H/.claude/skills/pathstorm/note.md"
  check "not installed over" eval '! install ./pathstorm --yes'; install --undo
  check "program stays" [ "$(cat "$H/.local/bin/pathstorm")" = "my own" ]; check "guide stays" [ "$(cat "$H/.claude/skills/pathstorm/note.md")" = "my note" ]; check "says so" says "left as it is"
  check "the old one is kept" [ "$(cat "$H/.local/state/pathstorm/before-0.5/bin")" = "old program" ]
fi
FAST=$all/fast:
# At every step: an error, a full disk in the middle of a copy, Ctrl-C, the end of the computer.
if start "stopped at every step"; then for was in nothing files links; do for how in fail half "before INT" "after INT" "before KILL" "after KILL" "after TERM"; do
  case "${QUICK:-}:$was:$how" in :* | "1:files:after KILL") ;; *) continue ;; esac
  set -- $how; HOW=$1 SIG=${2:-}; k=1
  while [ $k -lt 80 ]; do name="stopped at step $k ($how), $was"
    new_home $was; echo 0 > "$all/count"; STOP_AT=$k P=$all/shim:$FAST/usr/bin:/bin install ./pathstorm --yes; code=$?
    [ "$(cat "$all/count")" -lt $k ] && break
    if [ $code = 0 ]; then check "says done and is not" installed; fi
    # Whoever runs it again gets it; whoever wants the old one gets that.
    # After an error or Ctrl-C nobody stands without a program and a guide, the old ones or the new.
    if [ "$SIG" != KILL ] && [ $was != nothing ]; then check "both are in their places" eval '[ -e "$H/.local/bin/pathstorm" ] && [ -f "$H/.claude/skills/pathstorm/SKILL.md" ]'; fi
    check "the rest of the home folder" eval '[ -f "$H/.local/bin/other" ] && [ -f "$H/.claude/skills/other/SKILL.md" ]'
    cp -RPp "$H" "$all/copy"; STOP_AT=0 install --undo; check "undo" as_before
    [ "${QUICK:-}" ] && { rm -rf "$all/copy"; k=$((k + 1)); continue; }
    rm -rf "$H"; mv "$all/copy" "$H"; check "again" eval 'STOP_AT=0 install ./pathstorm --yes || { cat "$all/out"; false; }'; check "is there" installed; STOP_AT=0 install --undo; check "undo of the second" as_before
    k=$((k + 1))
  done
done; done; fi
if start "undo stopped at every step"; then for was in nothing files links; do for how in fail half "before INT" "after INT" "before KILL" "after KILL"; do
  case "${QUICK:-}:$was:$how" in :* | "1:files:after KILL") ;; *) continue ;; esac
  set -- $how; HOW=$1 SIG=${2:-}; k=1
  while [ $k -lt 80 ]; do name="undo stopped at step $k ($how), $was"
    new_home $was; STOP_AT=0 install ./pathstorm --yes; echo 0 > "$all/count"; STOP_AT=$k P=$all/shim:$FAST/usr/bin:/bin install --undo
    [ "$(cat "$all/count")" -lt $k ] && break
    STOP_AT=0 install --undo; check "as before" as_before
    k=$((k + 1))
  done
done; done; fi
echo "$ran checks, $bad wrong"; [ $bad = 0 ]
