# What it cannot catch

Back to the [README](../README.md). This page grows with every bug we learn it missed.

## Because of the method

- **Anything that is not on the map.** A forgotten writer, a background job nobody mentioned, a library that does more than its name says. Comparing with the real code reduces this. It does not remove it.
- **Rules nobody wrote down.** The agent goes through a fixed list (money, repeats, lost data, access, stuck work, deleted things coming back), but your business may have a rule that no document and no test mentions.
- **A wrong rule everybody believes.** If your words, the documents and the map share the same mistake, nothing raises an alarm.
- **Larger numbers.** A clean result for two workers says nothing certain about three. The report names the sizes.
- **False assumptions.** The result holds only while the listed assumptions do.
- **"It always finishes", and "within 30 seconds".** The tool looks for stuck work and for states from which the work can no longer finish. Whether it finishes every time, and how fast, are other questions.

## Because it is the wrong tool

| Question | Better method |
|---|---|
| Is the price calculated correctly? | Property-based testing |
| May this role do this action? | A test of the whole table of roles, resources and actions |
| Do these many settings work together? | Pairwise testing |
| Does it survive broken input files? | Fuzzing |
| Do threads write the same memory? | A race detector |
| The bug happens every time with the same input | One failing test |
| Is it fast enough? | Measuring |
| Does it look right? | Looking at it |

The tool may name one of these. It does not run them.

## Because of today's version

- Comparing with real code holds requests only where the map draws a border between two steps. A gap the map does not know is not tried there. A killed process can be played; a power cut, a database crash and lost messages are only explored on the map.
- Overlapping requests are tested with MySQL 8.4 only. PostgreSQL is not supported yet.
- Ready drivers exist for PHP, Python and TypeScript.
- The comparison covers the states and values on the map, and only what the driver reads back.

Details: [Comparing with real code](../skills/pathstorm/docs/binding.md#what-this-cannot-show)

## Because an agent writes the map

An agent can misread code, join two steps that belong apart, or write a rule that is too weak. The tool checks for several of these mistakes: rules that cannot fail, steps that never do anything, size limits that cut silently, safeguards no rule looks at. A map can pass all these checks and still be wrong.

Read the short message before you say ok. If an actor or a rule you know is missing there, say so. You know the business, and the agent does not.
