#!/bin/sh
# update.sh VERSION: moves this machine to a new version. Started by hand, often over ssh.
# `migrate`, `healthy` and `restart` come with the program. `healthy`: it runs, and its data fits.
set -eu
cd "$APP"
new=$1
[ ! -e updating ] || { echo "an update is running"; exit 1; }
healthy || { echo "repair this installation first"; exit 1; }

cp data.db backup.db
sync backup.db
basename "$(readlink current)" > updating   # tells the watchdog that an update is running
migrate data.db "$new"                      # one transaction
ln -sfn "$(readlink current)" previous
ln -sfn "releases/$new" current
restart
if healthy; then
  rm -f updating
  sync
  echo "version $new is installed"
else
  . ./go-back.sh
fi
