import os
import pymysql


def db():
    e = os.environ
    return pymysql.connect(host=e["PATHSTORM_DB_HOST"], port=int(e["PATHSTORM_DB_PORT"]), user=e["PATHSTORM_DB_USER"],
                           password=e["PATHSTORM_DB_PASSWORD"], database=e["PATHSTORM_DB_NAME"])


def buy(customer):
    with db() as con, con.cursor() as cur:
        cur.execute("SELECT stock FROM items WHERE id = 1 FOR UPDATE")
        stock = cur.fetchone()[0]
        cur.execute("SELECT status FROM orders WHERE customer = %s", (customer,))
        if stock < 1 or cur.fetchone()[0] != "none":
            return False
        cur.execute("UPDATE items SET stock = stock - 1 WHERE id = 1")
        cur.execute("UPDATE orders SET status = 'paid' WHERE customer = %s", (customer,))
        con.commit()
        return True


def cancel(customer):
    with db() as con, con.cursor() as cur:
        if cur.execute("UPDATE orders SET status = 'cancelled' WHERE customer = %s AND status = 'paid'", (customer,)) != 1:
            return False
        cur.execute("UPDATE items SET stock = stock + 1 WHERE id = 1")
        con.commit()
        return True
