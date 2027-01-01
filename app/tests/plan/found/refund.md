# Giving the money back

- **AC1** Given an open order, when the customer cancels it, then we write down that the money is wanted back.
- **AC2** When our worker runs and money is wanted back, then it asks the bank to send it back, and then writes that it is refunded. If nothing is wanted back, then nothing happens.
- **AC4** Given an open order, when a manager refunds it by hand, then the product asks the bank at once and writes that it is refunded.
- **AC5** Given an order that is cancelled already, when somebody presses again, then the answer is "already".
- **P1** The bank never sends the money back twice.
- **P2** In the end no order is open that its customer has cancelled.
