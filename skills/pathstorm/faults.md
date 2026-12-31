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
| The power fails | What was written and never forced to the disk? |
| The disk is full | The program lives on and runs its error path, on a disk that is still full |
| Reading fails for a moment | Does the code treat "could not read" as "does not exist"? |
| Cancel or stop arrives in the middle | At every step of the running work, not only at the start |

Two crash points that leave the same data behind count as one. You do not need both.

Do not add a fault that this system cannot have just to have more. A reason in one line is enough.

## Repairs can be interrupted too

A rescue, an undo, a rollback, a cleanup: each is ordinary work and can be cut like any other. The most expensive bugs sit there, because the repair often removes the sign that something is broken before it has mended it.

- In `map.json`, mark every step of a repair with `"repairs": true`, and write in every fault which steps it cuts: `"cuts": ["restore_data", "switch_back"]`. `check` warns about a repair that no fault cuts. If it really cannot be cut, say why: `"cannotBeCut": "one statement in the database"`. A step that only sounds like a repair gets `"repairs": false`.
- `check` believes `cuts`; it does not try it. The fault has to be possible while that step is the next one or half done.
- A cut repair needs a second interruption: allow two (`"faults": 2`).
- Ask of every repair: if it stops here, who comes back, and how do they know? Does running it a second time do harm? Does it need something that the first run has already deleted or overwritten?

A complete map of this kind: `pathstorm example update-script`.

## The interruption box

Six interruptions, ready to copy. The pieces belong to one small map: a job writes a file and then records it in the database. Take the ones that can happen to you, and change the names.

| Interruption | What survives | What is gone |
|---|---|---|
| Killed (`kill -9`, out of memory, crash) | everything written, also what no `fsync` has seen | memory, open transactions, locks of the process |
| Connection lost, the work goes on | everything, and the child process with its locks | the one who would have done the next step |
| Power gone | only what was forced to the disk (`fsync`, COMMIT) | every process; unsaved files are old, missing or **empty** |
| Disk full | everything old, and the first part of the new file | the rest of that file; the program itself lives on |
| Started twice | everything | nothing; both believe they are alone |
| Timed out, but done | the work on the other side | the answer |

What all pieces share. `kit.Kept` holds a file twice: `seen` is what programs read, `safe` is what a power cut leaves. Use it only if the power can fail; otherwise a plain value is enough.

```blood
@derive(Eq, Hash, Copy, Show)
pub enum File { None, Empty, Whole }
@derive(Eq, Hash, Copy, Show)
pub enum Job { Idle, Writes, Records, Unsure, Failed, Done }

@derive(Eq, Hash, Copy)
pub struct State {
    pub file: kit.Kept<File>
    pub records: u8        // rows in the database; a COMMIT is safe at once
    pub a: Job             // the job
    pub b: Job             // the same job, started a second time
    pub left_alone: bool   // the child that writes the file lives, its parent does not
    pub faults: u8
}

fn begin(mut at: Job) -> kit.Did {
    if at != Job.Idle { return .No }
    at = .Writes
    .Yes
}
fn write_file(mut at: Job, mut file: kit.Kept<File>, w: World) -> kit.Did {
    if at != Job.Writes { return .No }
    file.write(.Whole)
    if w.synced { file.save() }     // fsync, a safeguard of its own
    at = .Records
    .Yes
}
fn record(mut at: Job, mut records: u8) -> kit.Did {
    if at != Job.Records || records >= 3 { return .No }
    records += 1
    at = .Done
    .Yes
}
/// First ask whether the fault is possible at all, then whether there is room. The other way round `.Full` lies.
fn room(mut s: State, w: World) -> kit.Did {
    if s.faults >= w.faults { return .Full("faults") }
    s.faults += 1
    .Yes
}
```

### 1. The process is killed

Ask: what is on the disk after each single write, and who notices? Two steps, because a cut **between** two writes and a cut **inside** one leave different things behind. `>` and most "write file" calls empty the file first, so inside means an empty or half file.

```blood
fn a_dies(mut s: State, w: World) -> kit.Did {
    if s.a != Job.Writes && s.a != Job.Records { return .No }
    s.a = .Idle
    room(mut s, w)
}
fn a_dies_inside(mut s: State, w: World) -> kit.Did {
    if s.a != Job.Writes { return .No }
    s.file.write(.Empty)
    s.a = .Idle
    room(mut s, w)
}
```

Try it: stop the program at the place (see "Was it really cut there?") and send `kill -9` to it. A normal `kill`, Ctrl-C and an exception are something else: they still run `trap`, `finally` and exit handlers.
Proof: the process ended by signal 9 (exit code 137 in a shell, `signal === 'SIGKILL'` in Node), and the next write did not happen.

### 2. The connection is lost

Ask: who gets the news? With a terminal (`ssh -t`) the running command usually gets a hang-up signal as well; without one it usually goes on until it writes to the closed connection. Under a service manager all children may be killed together. So there are two cases, and a script can meet both. In the first the parent is gone and the child goes on. In the second the child is cut too; that is `a_dies_inside` above.

```blood
fn a_loses_connection(mut s: State, w: World) -> kit.Did {
    if s.a != Job.Writes || s.left_alone { return .No }
    s.left_alone = true
    s.a = .Idle
    room(mut s, w)
}
fn child_ends(mut s: State, w: World) -> kit.Did {
    if !s.left_alone { return .No }
    s.file.write(.Whole)
    if w.synced { s.file.save() }
    s.left_alone = false
    .Yes
}
```

A lost **database** connection is the same picture turned round: the program lives, its transaction and its locks are gone. Clear the lock in the state and leave the job where it is.

Try it: kill only the parent (the shell, or the `sshd` process of the session), once with and once without a terminal.
Proof: `ps -o pid,ppid,command` shows the child alive with another parent, or shows that it is gone. Write down which of the two you saw. "The connection dropped" alone proves neither.

### 3. The power fails

Ask: after which write comes no `fsync`? Is the folder synced after a rename or a removal? `kill -9` does not show this: the system still holds what was written and saves it later. Two steps: the old content is back, or the file is there and empty.

```blood
fn power_cut(mut s: State, w: World) -> kit.Did {
    if !working(s) && !s.file.unsaved() { return .No }
    s.file.lose()
    all_off(mut s)
    room(mut s, w)
}
fn power_cut_empty(mut s: State, w: World) -> kit.Did {
    if !s.file.unsaved() { return .No }
    s.file.tear(.Empty)
    all_off(mut s)
    room(mut s, w)
}
fn working(s: State) -> bool { busy(s.a) || busy(s.b) || s.left_alone }
fn busy(at: Job) -> bool { at != Job.Idle && at != Job.Done }
fn all_off(mut s: State) {
    if busy(s.a) { s.a = .Idle }
    if busy(s.b) { s.b = .Idle }
    s.left_alone = false
}
```

A power cut stops **every** process of that machine, in one step. A removal that was not saved brings the file back; `lose` does that too.

Try it: in a virtual machine of your own, switch it off hard (not "shut down"), or on Linux use a test device that drops writes (`dm-flakey`, `dm-log-writes`). Cheaper, and weaker: kill the program, empty the file by hand (`: > file`), run the recovery. This shows what the recovery does with an empty file, not that the file can become empty.
Proof: a changed boot id (`/proc/sys/kernel/random/boot_id`). For the cheap way, a trace (`strace -f -e trace=openat,write,fsync,fdatasync,rename`) without a sync between the write and the next step. Say in the report which way you took.

### 4. The disk is full

Ask: what does the error path do? Unlike a killed program, this one goes on: it cleans up, reports, tries again, and all of that on a full disk. Copying over the only good file destroys it.

```blood
fn a_disk_full(mut s: State, w: World) -> kit.Did {
    if s.a != Job.Writes { return .No }
    s.file.write(.Empty)
    s.a = .Failed
    room(mut s, w)
}
fn a_cleans_up(mut s: State, _w: World) -> kit.Did {     // "repairs": true
    if s.a != Job.Failed { return .No }
    s.file.write(.None)
    s.a = .Idle
    .Yes
}
fn a_dies_cleaning(mut s: State, w: World) -> kit.Did {  // "cuts": ["a_cleans_up"]
    if s.a != Job.Failed { return .No }
    s.a = .Idle
    room(mut s, w)
}
```

Try it: a small file system of your own (Linux: `mount -t tmpfs -o size=1m tmpfs DIR`; macOS: `hdiutil create -size 2m`), filled up to the last few bytes. Never fill the real disk.
Proof: the error is "no space left on device" (`ENOSPC`) and came from the write you meant, not from an earlier one.

### 5. The same work starts twice

Ask: cron starts the next run while the last one still works; two people press the button; the queue delivers again. What does the check look at, and can it change between the check and the first write? An age ("older than five minutes") is no proof that somebody is dead.

```blood
fn b_begins(mut s: State, w: World) -> kit.Did {
    if w.one_at_a_time && (busy(s.a) || s.left_alone) { return .No }     // a lock the system releases by itself
    begin(mut s.b)
}
fn b_writes(mut s: State, w: World) -> kit.Did { write_file(mut s.b, mut s.file, w) }
fn b_records(mut s: State, _w: World) -> kit.Did { record(mut s.b, mut s.records) }
```

Try it: hold the first one at a place inside its work, start the second, then let the first go on. Two starts "at the same time" without holding prove little.
Proof: the log shows the begin of the second between begin and end of the first.

### 6. Timed out, but it was done

Ask: what does the caller do after an error it cannot interpret? Trying again needs a number that makes the second try harmless; giving up needs somebody who looks later.

```blood
fn a_records_unheard(mut s: State, w: World) -> kit.Did {
    if s.a != Job.Records || s.records >= 3 { return .No }
    s.records += 1
    s.a = .Unsure
    room(mut s, w)
}
fn a_tries_again(mut s: State, w: World) -> kit.Did {
    if s.a != Job.Unsure { return .No }
    s.a = if w.asks_first { .Done } else { .Records }     // looks whether its record is there
    .Yes
}
```

Try it: a small proxy that passes the request on and drops the answer. A proxy that drops the request tests the opposite case.
Proof: the other side has the record, **and** the caller got the error. You need both, or it was an ordinary failure.

## Was it really cut there?

A test that kills "after 200 ms" is green on a fast machine because the work was already done. Four things make the cut certain:

1. **The program says that it has arrived.** Replace one command or function at that place with a stand-in that writes `reached` and then waits or strikes. For a script, put a folder with the stand-in first in `PATH`; the script stays unchanged. Wait for `reached`, never for a time.
2. **The cut left its mark.** Check how the process ended, and that the next write is missing.
3. **Look before the repair runs.** Write down what is on the disk right after the cut; it must be the state the map shows after this step.
4. **No cut, no result.** If one of these is missing, the run is invalid. It is not green.

Then cut the repair in the same way, let it run again, and look at what is left.
