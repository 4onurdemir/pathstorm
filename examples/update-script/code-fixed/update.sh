#!/bin/sh
# update.sh VERSION: moves this machine to a new version. Started by hand, often over ssh.
# `migrate`, `healthy` and `restart` come with the program. `healthy`: it runs, and its data fits.
set -eu
cd "$APP"
new=$1
exec 9> lock     # belongs to this script and everything it starts; the system lets go when the last of them ends
flock -n 9 || { echo "an update or a repair is running"; exit 1; }
[ ! -e updating ] || { echo "the watchdog has to repair the last update first"; exit 1; }
healthy || { echo "repair this installation first"; exit 1; }

cp data.db backup.db
sync backup.db
basename "$(readlink current)" > updating.new
sync updating.new
mv updating.new updating   # whole, or not there at all
sync .
migrate data.db "$new"     # one transaction
ln -sfn "$(readlink current)" previous
ln -sfn "releases/$new" current
restart 9>&-               # the service must not keep the lock
if healthy; then
  rm -f updating
  sync
  echo "version $new is installed"
else
  . ./go-back.sh
fi
