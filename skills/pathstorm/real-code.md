# Comparing the map with the real code

A clean map says nothing about the code until the two were compared. Do it for clean maps too: a step you forgot raises no alarm by itself.

The full description, with drivers for PHP, Python and TypeScript, is in [docs/binding.md](../../docs/binding.md). The settings go into `bind.json` next to the map. `bind --help` prints an example and the folder with the ready driver loops.

## The driver

You write a small driver that does two things: call the real code for each step, and read the stored result.

- **Never calculate the expected answer in the driver.** No conditions that repeat the rule or the map.
- Turn the code's own refusal into "refused". Let every other error through.
- Read saved data with a fresh look, not from the transaction that wrote it.
- Steps the code should refuse are played too. That is how a missing check shows up.
- Half-finished requests are where overlap bugs live. Fill in `stepped`, so that requests are also held after each step of the map, not only played one at a time.
- Every step you skip, and every value you cannot observe, shortens the comparison. Keep those lists short and report them.

Then break the driver or the code on purpose once. If the comparison does not notice, it is worth nothing. Undo the damage.

## Where it runs

- Only on a temporary database and a temporary folder. The tool refuses others. Do not work around the refusal.
- Outside services are fakes.
- Use the same kind of database as the project. A race shown or not shown on another one proves nothing. SQLite cannot stand in for a server database.
- Read [docs/binding.md](../../docs/binding.md) for the databases supported today. If yours is missing, the race cannot be compared. Say so.
- In PHP, two requests of the same session wait for each other. Use two sessions, or the race stays invisible.

## If the two differ

1. Read the path to the difference.
2. Decide which one is wrong, with `file:line`.
3. The map is wrong: correct it and explore **all** rules again. Earlier results no longer count.
4. The code is wrong: that is a possible bug. Go to [prove-and-fix.md](prove-and-fix.md).
5. Never delete a path from the map because the test did not match.

A write in the database log that the map does not have is a forgotten step. Add it.

## If it cannot be compared

Say it in the first line of the report: "No bug path in the map; **not compared with the real code**." Do not hide it further down.
