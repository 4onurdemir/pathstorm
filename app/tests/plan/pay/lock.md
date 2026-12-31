# Pay with a lock
- **U1** A request comes.
- **U2** The same request comes a second time.
- **AC1** When a request comes for an order that is not paid, and no other work runs, its work begins. Otherwise nothing happens.
- **AC2** The work takes the money from the bank and marks the order as paid.
- **P1** The customer never pays twice for one order.
