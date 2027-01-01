#!/bin/sh
# One archive for a release: the program, its guide, the installer and the licences.   tools/pack.sh <program> <system> <folder>
set -eu
here=$(cd "$(dirname "$0")/.." && pwd); program=$1; name="pathstorm-$2"; out=$3
"$program" --version >/dev/null
rm -rf "${out:?}/$name"; mkdir -p "$out/$name/tools" "$out/$name/skill"
cp "$program" "$out/$name/pathstorm"; chmod +x "$out/$name/pathstorm"
cp -R "$here/skill/pathstorm" "$out/$name/skill/pathstorm"
cp "$here/tools/install.sh" "$out/$name/tools/install.sh"
cp "$here/README.md" "$here/README_TR.md" "$here/NOTICE.md" "$here/../LICENSE" "$out/$name/"
tar -czf "$out/$name.tar.gz" -C "$out" "$name"; rm -rf "${out:?}/$name"; echo "$out/$name.tar.gz"
