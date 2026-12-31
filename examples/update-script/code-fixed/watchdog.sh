#!/bin/sh
# Every five minutes, from cron: repairs an update that was cut short.
set -eu
cd "$APP"
exec 9> lock
flock -n 9 || exit 0        # somebody is still at work, however long it takes
[ -s updating ] || exit 0   # no update, nothing to repair
. ./go-back.sh
