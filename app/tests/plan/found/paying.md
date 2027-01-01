# Paying for an order

- **AC1** Given an open order, when the customer pays, then we write down that the payment was asked for.
- **AC2** Given a payment that was asked for, when our worker runs, then it asks the bank for the money, and then writes down that the order is paid. Otherwise nothing happens.
- **AC3** Given an order that is asked for or paid, when the customer pays again, then nothing changes.
- **P1** The bank never takes the money twice.
- **P2** An order never says that it is paid while the bank has taken no money.
