# Transaction API

Transaction routes are part of the inventory API under `/api/v1/inventory/transactions`.

Transactions begin as drafts. A draft does not change stock and can be edited. Posting records its stock movement and locks the transaction against further editing. The database stock balance view reflects posted movement using each line's saved stock quantity.

Use `RECEIPT` and `CUSTOMER_RETURN` for incoming stock; use `SALE`, `SUPPLIER_RETURN` and `ADJUSTMENT_OUT` for outgoing stock. `ADJUSTMENT_IN` adds stock. All quantities must be positive; direction comes from transaction type.

Sales can receive one or more payment records after posting. Return lines must link to an eligible original posted line and cannot exceed the remaining returnable quantity. Posted transaction voiding is unavailable until authentication and authorization are designed.
