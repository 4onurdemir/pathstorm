# Choosing sizes

There is no fixed number. Choose, and write the reason in `why`: which event does this number make possible?

## Where to start

These are starting points, not limits.

- **A service with a database:** two identical requests; also two different requests that change the same record; one background job if there is one; one fault.
- **Several machines that send each other messages:** three nodes, one background job, one crash with a restart. If that is clean, a second crash.
- Something else: the smallest number at which two things can get in each other's way, and one interruption.

Start from two situations: an **empty** system, and a **used** one with old records, a half-finished job or a limit already passed. A map may have several start states. If the second is missing, list it under `notCovered`.

## Growing

1. Ask a new question before you make the map larger. A new fault, a second start state or a missing rule usually shows more than a third copy of the same request.
2. Raise one number at a time.
3. The tool tries every bound one larger by itself and shows what changed. Read that table.
4. Stop when the last increase brought no newly broken rule and no new kind of step, and the run has no open warnings. Grow at least once.

This is a practical stopping point and proves nothing about larger numbers. Say so: "tried with 2 and 3 workers", never "works for any number".

## Full bounds

If a bound was full, some paths ended there. That is fine when `why` explains it and one more changes nothing. If work looks stuck only because a bound was full, raise the bound.

## Too many states

Reduce what does not matter first:

- drop stored values that no rule and no step reads;
- replace a number by what matters about it (0, 1, more);
- drop counters kept only for display.

Then, if needed, lower a size. Lowering a size because the run did not finish is a loosening: report the largest size that **finished**, and what was not reached. The number of states is not a quality mark. Do not present it as one.
