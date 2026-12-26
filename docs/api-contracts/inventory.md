# Inventory API

All routes are under `/api/v1/inventory`.

## Inventory items

- `POST /items` creates an inventory record for exactly one product or product variant. It requires a stock unit and one or more item-specific unit mappings. The stock unit must be included with a conversion factor of `1`. Mapped units must belong to the stock unit's measurement category.
- `GET /items` lists active records. Set `include_inactive=true` to include inactive records.
- `GET /items/{inventory_item_id}` reads the item, unit mappings and current stock in the stock unit.
- `PATCH /items/{inventory_item_id}/status` changes `is_active`; records are retained for history.
- `POST /items/{inventory_item_id}/units` adds a unit mapping.
- `PATCH /items/{inventory_item_id}/units/{inventory_item_unit_id}` updates conversion, purchase/sale availability, prices or mapping status. Omitted fields are unchanged. Explicit `null` clears nullable prices; non-nullable fields reject `null`.

## Transactions

- `POST /transactions` creates a draft. The API creates its ID and transaction date. Lines store the selected unit, entered quantity, current item conversion factor and optional price snapshot.
- Purchase and selling prices belong to the inventory item's unit mapping. A sale line must resolve to a price from its request or configured selling price; the transaction line keeps that price snapshot. Legacy product price and quantity fields do not drive inventory transactions.
- `GET /transactions` accepts optional `transaction_type` and `status` filters. `GET /transactions/{inventory_transaction_id}` reads one transaction with lines and payments.
- `PATCH /transactions/{inventory_transaction_id}` edits a draft's reference, notes or full line list. Posted transactions are immutable.
- `POST /transactions/{inventory_transaction_id}/post` posts a draft atomically. Posting checks active items and units, and blocks a stock-out that would make stock negative.
- For `CUSTOMER_RETURN` and `SUPPLIER_RETURN`, every line must identify `original_transaction_item_id`. The source must be a posted sale or receipt, respectively. Posting prevents cumulative returned stock quantity from exceeding the source line quantity.
- `POST /transactions/{inventory_transaction_id}/payments` adds a payment to a posted sale. Payment total cannot exceed the sale total. Payments are append-only in this API.

Posted transaction voiding is unavailable until authentication, authorization and reason capture are designed. No `VOID` endpoint is exposed.
