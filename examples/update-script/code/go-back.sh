# Back to the version from before the update. Read in by update.sh and by watchdog.sh.
rm -f updating   # first, so that the next check does not start the same repair again
cp backup.db data.db
ln -sfn "$(readlink previous)" current
restart
echo "the old version is back"
