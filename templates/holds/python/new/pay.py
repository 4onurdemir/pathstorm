def pay(db, bank, order):
    if db.execute("SELECT paid FROM orders WHERE id = ?", (order,)).fetchone()[0]:
        return "paid already"
    bank.charge(order, key=f"order-{order}")
    db.execute("UPDATE orders SET paid = 1 WHERE id = ?", (order,))
    return "paid"
