# Faults to consider

Go through every line. Put it in the map as a step, or write "not possible, because ..." with the line of code or setting that prevents it. A line you skip silently is a hole.

| Fault | Ask |
|---|---|
| The same request comes twice | Double click, browser retry, queue delivering again |
| The answer is lost | The work was done, the caller does not know and tries again |
| The request never arrives | Who notices? What waits forever? |
| It arrives late or out of order | The record was cancelled, deleted or finished in the meantime |
| Something was sent but not seen yet | The other side acts on what it saw last, not on what was sent last |
| Time runs out but the work goes on | The caller gave up, the other side did not |
| The program dies and starts again | Between any two lasting writes, and inside a write that has parts |
| The database connection breaks, the program lives | Is the lock gone while the code believes it holds it? |
| Nobody knows whether it was written | An error came back after the commit |
| Two workers take the same job | How is a job claimed, and can the claim expire? |
| A background job comes in between | Cleanup, expiry, sync, report |
| A write stays half done | A file, several rows, two stores |
| Reading fails for a moment | Does the code treat "could not read" as "does not exist"? |
| Cancel or stop arrives in the middle | At every step of the running work, not only at the start |

Two crash points that leave the same data behind count as one. You do not need both.

A crash during recovery needs a second fault. Allow two faults if recovery has its own steps.

Do not add a fault that this system cannot have just to have more. A reason in one line is enough.
