# Products API (existing)

Base prefix: `/api/v1/products`

- `POST /api/v1/products` — create product (201)
- `GET /api/v1/products` — list products
- `GET /api/v1/products/{product_id}` — retrieve one
- `PATCH /api/v1/products/{product_id}` — update
- `DELETE /api/v1/products/{product_id}` — delete (204)

PATCH semantics: omitted fields stay unchanged. Explicit null clears nullable fields such as name, description, is_active, quantity, price, and brand. A null category_id is rejected because a product must belong to a category.

Setting is_active to false or null, and DELETE, deactivate the product and record deleted_at. Creating a product with the same category, normalized name, and brand as an inactive product reactivates that row and preserves its existing deleted_at timestamp.

`products.price` and `products.quantity` are legacy compatibility fields. They are not used as inventory balances or transaction prices. The source of truth for stock is posted inventory transactions, and purchase/selling prices are configured on `inventory_item_units`; each transaction line snapshots its applied unit price. The legacy product fields remain exposed for compatibility and should be removed in a separately reviewed migration.
