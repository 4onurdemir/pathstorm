"""
Plays one order of events on the real code. `pathstorm holds` starts it once per order, in the folder of the old or
the new code. As it stands it plays the small example in sample/. Change the three places marked CHANGE, then delete sample/.
"""
import os, signal, subprocess, sys, time

CASE, CALM = os.environ["PATHSTORM_CASE"], os.environ.get("PATHSTORM_CALM") == "1"
EVIDENCE, TMP = os.environ["PATHSTORM_EVIDENCE"], os.environ["PATHSTORM_TMP"]
sys.path.insert(0, os.getcwd())  # the code under test, never the folder of this file


def say(line):
    with open(EVIDENCE, "a") as f:
        f.write(line + "\n")


def said(line):
    with open(EVIDENCE) as f:
        return line in f.read().splitlines()


# ---- CHANGE 1: fresh data, and stand-ins for outside services only -------------------------------------------------
import sqlite3


def connect():
    return sqlite3.connect(os.path.join(TMP, "shop.db"), timeout=5, isolation_level=None)


def fresh_data():
    db = connect()
    db.execute("CREATE TABLE orders (id INTEGER PRIMARY KEY, paid INTEGER NOT NULL)")
    db.execute("INSERT INTO orders VALUES (1, 0)")


class Bank:
    """Stand-in for the payment service. Like the real one it takes the money once per key."""

    file = os.path.join(TMP, "charges")

    @classmethod
    def charges(cls):
        return open(cls.file).read().split() if os.path.exists(cls.file) else []

    def charge(self, order, key=None):
        if key is None or key not in self.charges():
            with open(self.file, "a") as f:
                f.write((key or "no-key") + "\n")
        stand("charged")


# ---- CHANGE 2: call the real entry points; stand("<write id>") right behind each write -----------------------------
def act(who):
    from pay import pay

    class Db:  # wraps the connection, so that the code itself stays as it is
        def __init__(self, db):
            self.db = db

        def execute(self, sql, values=()):
            done = self.db.execute(sql, values)
            if sql.startswith("UPDATE orders"):
                stand("marked")
            return done

    # who is "checkout" or "retry-job"; in this example both call the same function
    return pay(Db(connect()), Bank(), 1)


# ---- CHANGE 3: read the stored result ------------------------------------------------------------------------------
def result():
    taken, paid = len(Bank.charges()), connect().execute("SELECT paid FROM orders").fetchone()[0]
    broken = taken > 1
    say(f"rule {'broken' if broken else 'holds'} charges={taken}")
    say("work finished the order is marked as paid" if paid else "work stuck the order is not paid")
    return broken


# ---- The rest can stay ---------------------------------------------------------------------------------------------
def stand(write):
    """In the child: stand still behind this write until the parent lets go, or kills."""
    name, stop = sys.argv[2], sys.argv[4]
    if stop == write and not said(f"at {name} {write}"):
        say(f"at {name} {write}")
        while not os.path.exists(os.path.join(TMP, f"go-{name}")):
            time.sleep(0.01)


def start(name, who, stop="-"):
    return subprocess.Popen([sys.executable, os.path.abspath(__file__), "act", name, who, stop])


def until(line, child):
    while not said(line):
        if child.poll() is not None:
            return
        time.sleep(0.01)


def overlap(stop, second):
    a = start("a", "checkout", stop)
    until(f"at a {stop}", a)
    b = start("b", second)
    try:
        b.wait(3)
    except subprocess.TimeoutExpired:
        say("waited b")  # otherwise it is done in a fraction of that time
    open(os.path.join(TMP, "go-a"), "w").close()
    a.wait(), b.wait()


def dies(stop):
    a = start("a", "checkout", stop)
    until(f"at a {stop}", a)
    a.send_signal(signal.SIGKILL)
    if a.wait() == -signal.SIGKILL:
        say("killed a SIGKILL")
    start("a2", "retry-job").wait()  # what really starts again in your program


def once():
    start("a", "checkout").wait()


def twice():
    once()
    start("b", "checkout").wait()


PLAYS = {
    "two-clicks": lambda: overlap("charged", "checkout"),
    "job-meets-click": lambda: overlap("charged", "retry-job"),
    "dies-charged": lambda: dies("charged"),
    "dies-marked": lambda: dies("marked"),
    "comes-twice": twice,
}

if sys.argv[1:2] == ["act"]:
    _, _, me, role, _ = sys.argv
    say(f"begin {me} {role}")
    try:
        answer = act(role)
    except Exception as e:
        answer = f"error {e}"
        print(repr(e), file=sys.stderr)
    say(f"end {me} {answer}")
else:
    fresh_data()
    once() if CALM else PLAYS[CASE]()
    sys.exit(1 if result() else 0)
