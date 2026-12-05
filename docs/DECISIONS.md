# Current product decisions

These decisions supersede conflicting examples in the imported conversation.

## Explicit user requirements

- All application UI, validation messages, notifications, API messages and code identifiers use English. Conversation with the user may remain in Chinese.
- Record overpayments. Never reject a payment merely because it exceeds the outstanding amount.
- Balance is calculated, not entered by the user: order total minus net recorded payments. A balance of -100.00 means an overpayment of 100.00.
- User A can access only A's information. Users B, C and D must neither read nor modify A's records.
- Repeated submission of the same payment operation must create only one payment.
- The assistant is authorized to design the database using the established requirements and reasonable implementation decisions.

## Selected implementation decisions

- Store monetary values as integer minor units; send amounts as decimal strings in the API.
- Zero or negative payment amounts remain invalid. Refunds use a positive amount with a REFUND direction, never a negative payment input.
- Outstanding balances may be negative. Do not clamp individual order balances to zero.
- Dashboard To Pay sums positive balances for active orders only. Track overpayments separately so one merchant's credit does not hide money owed to another.
- Each order uses one currency. Never sum different currencies or relabel historical amounts after changing the user's default currency.
- Support multiple quantities, partial receipt and partial resale using one inventory unit per purchased item.
- Design details and transaction rules are in DATABASE.md. This is a design baseline, not a deployed database or executed migration.

## Seller statistics allocation

- User-confirmed: allocate net sale proceeds equally per physical item, including sales spanning sellers. Deduct each item's snapshotted acquisition cost for seller profit.
- Allocate integer remainder cents in ascending inventory unit UUID order; apply the same signed rule to negative net proceeds. Shares sum exactly to the sale profit. Exclude voided sales.

