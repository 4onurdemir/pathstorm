# Pay once

## Use
- **U1** The customer presses "pay", and a request comes.
- **U2** The same request comes a second time.
- **U3** The bank takes the money and remembers the key of the order. For a key that it knows, it takes nothing.

## Criteria
- **AC1** When a request comes for an order that is not paid, the request is saved and its work begins. If the order is paid, or this request is being worked on, nothing happens.
- **AC2** The work asks the bank for the money, always with the key of the order. Whether the bank took money now or knew the key already, the money counts as taken.
- **AC3** When the money is taken, the work marks the order as paid.
- **AC4** When a saved request is not paid and nobody works on it, a worker begins its work again.

## Promises
- **P1** The customer never pays twice for one order.
- **P2** In the end, an order that the customer paid for is never left unpaid.
