"""Driver for `pathstorm follow`, to copy into a project. It runs as it is, on the small sample below.

Change the three places marked CHANGE. One JSON object per line comes in and one goes out; the tool does the killing.
"""
import json
import os
import sqlite3
import sys
import time
import uuid

TMP = os.environ["PATHSTORM_TMP"]
STORE, BANK = os.path.join(TMP, "shop.db"), os.path.join(TMP, "bank")


# CHANGE 1: load your code instead of this sample, from the folder the tool starts you in:
#   sys.path.insert(0, os.getcwd()); from shop.pay import request, settle_open
def open_store(file):
    db = sqlite3.connect(file)
    db.execute("CREATE TABLE IF NOT EXISTS payments (order_id TEXT PRIMARY KEY, bank_key TEXT NOT NULL, state TEXT NOT NULL)")
    db.commit()
    return db


def request(db, order):
    added = db.execute("INSERT OR IGNORE INTO payments VALUES (?, ?, 'open')", (order, uuid.uuid4().hex)).rowcount
    db.commit()
    return "Accepted" if added else "Known"


def settle_open(db, bank):
    rows = db.execute("SELECT order_id, bank_key FROM payments WHERE state = 'open'").fetchall()
    for order, key in rows:
        bank.charge(key)
        db.execute("UPDATE payments SET state = 'paid' WHERE order_id = ?", (order,))
        db.commit()
    return len(rows)


def say(**reply):
    # A new line first: the project may have printed half a line before.
    sys.stdout.write("\n" + json.dumps(reply) + "\n")
    sys.stdout.flush()


def stand_still(id, stop):
    """Say where we are and never come back. The tool kills this process then."""
    say(id=id, stopped=stop)
    while True:
        time.sleep(60)


class Bank:
    """The world outside, handed to the code. What it did stands in a file, for it does not forget when our process dies."""

    after_charge = None

    def keys(self):
        return open(BANK).read().split() if os.path.exists(BANK) else []

    def charge(self, key):
        if key not in self.keys():
            with open(BANK, "a") as f:
                f.write(key + "\n")
        if self.after_charge:
            self.after_charge()


bank, db = Bank(), None

# CHANGE 2: the steps of your plan. Each calls the real code and says what came out.
STEPS = {
    "Asks": lambda: request(db, "order-1"),
    "Charges": lambda: "Charged" if settle_open(db, bank) else "Nothing",
}


# CHANGE 3: every fact and note of the plan, read from the store and the stand-ins, over a connection of its own.
def status():
    look = sqlite3.connect(STORE)
    row = look.execute("SELECT state FROM payments WHERE order_id = 'order-1'").fetchone()
    look.close()
    return {"facts": {"record": {"open": "Open", "paid": "Paid"}[row[0]] if row else "None"}, "notes": {"taken": len(bank.keys())}}


for line in sys.stdin:
    ask = json.loads(line)
    id, stop = ask["id"], ask.get("stop")
    try:
        # For "start" the tool has emptied PATHSTORM_TMP. For "resume" it holds what the dead process has left.
        if ask["do"] != "step":
            db = open_store(STORE)
            say(id=id, status=status())
            continue
        bank.after_charge = (lambda: stand_still(id, stop)) if stop == "after-answer" else None
        answer = STEPS[ask["step"]]()
        if stop == "after-write":
            stand_still(id, stop)
        say(id=id, answer=answer, status=status())
    except Exception as e:
        say(id=id, error=str(e))
