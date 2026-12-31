# Back to the version from before the update. Read in by update.sh and by watchdog.sh.
# May be cut anywhere: until its last step the marker is there, and the next check starts over.
old=$(cat updating)
cp backup.db data.db
ln -sfn "releases/$old" current
sync
restart 9>&-
rm -f updating
sync
echo "version $old is back"
