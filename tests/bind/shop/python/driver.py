from pathstorm_driver import drive
from shop import buy, cancel, db


def run(*statements):
    with db() as con, con.cursor() as cur:
        for text in statements:
            cur.execute(text)
        con.commit()


def observe():
    with db() as con, con.cursor() as cur:
        cur.execute("SELECT stock FROM items WHERE id = 1")
        stock = cur.fetchone()[0]
        cur.execute("SELECT customer, status FROM orders")
        return {"stock": stock, **dict(cur.fetchall())}


drive(
    reset=lambda: run(
        "DROP TABLE IF EXISTS items, orders",
        "CREATE TABLE items (id INT PRIMARY KEY, stock INT NOT NULL)",
        "CREATE TABLE orders (customer VARCHAR(20) PRIMARY KEY, status VARCHAR(20) NOT NULL)",
        "INSERT INTO items VALUES (1, 1)",
        "INSERT INTO orders VALUES ('ann', 'none'), ('bob', 'none')",
    ),
    observe=observe,
    sql=run,
    steps={
        "buy_ann": lambda: buy("ann"), "buy_bob": lambda: buy("bob"),
        "cancel_ann": lambda: cancel("ann"), "cancel_bob": lambda: cancel("bob"),
    },
)
