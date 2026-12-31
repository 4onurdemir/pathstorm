#!/bin/sh
# Every five minutes, from cron: repairs an update that was cut short.
set -eu
cd "$APP"
[ -s updating ] || exit 0                      # no update, nothing to repair
[ -n "$(find updating -mmin +5)" ] || exit 0   # younger than five minutes: probably still running
. ./go-back.sh
