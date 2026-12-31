"""Driver loop for Python. Copy this file next to your own driver.py, which looks like this:

    from pathstorm_driver import drive
    drive(
        reset=...,                      # put the database in the map's start state
        observe=lambda: {"stock": 1},   # read the real state, committed data only
        sql=...,                        # run the given text on the code's own connection
        steps={"buy": lambda: buy(1)},  # call the real code, return True or False
    )

A step returns what the code answered. It must not work out what the map expects.
An exception is reported as "could not compare", never as a refusal.
In the code under test, point("name") marks a point that is not a database statement.
"""
import json
import sys

_out = sys.stdout
_current = None


def _send(message):
    _out.write("\n" + json.dumps(message) + "\n")
    _out.flush()


def point(name):
    if _current is not None:
        _send({"id": _current, "at": name})
        sys.stdin.readline()


def drive(reset, observe, steps, sql=None):
    global _current
    # The project's own prints go to stderr, so they cannot be mistaken for an answer.
    sys.stdout = sys.stderr
    while line := sys.stdin.readline():
        ask = json.loads(line)
        answer = {"id": ask["id"]}
        try:
            call = ask["call"]
            if call == "hello":
                if sql:
                    sql(ask["sql"])
                answer["steps"] = list(steps)
            elif call == "reset":
                reset()
                answer["ok"] = True
            elif call == "observe":
                answer["state"] = observe()
            elif call == "step":
                _current = ask["id"]
                answer["accepted"] = steps[ask["step"]]()
        except Exception as e:
            answer = {"id": ask["id"], "error": f"{type(e).__name__}: {e}"}
        _current = None
        _send(answer)
