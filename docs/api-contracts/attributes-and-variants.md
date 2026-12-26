# Attributes and Variants API (existing)

- `POST /api/v1/attributes`, `GET /api/v1/attributes`, `GET /api/v1/attributes/{attribute_id}`, `PATCH /api/v1/attributes/{attribute_id}`, `DELETE /api/v1/attributes/{attribute_id}`
- `GET /api/v1/categories/{category_id}/attributes`, `POST /api/v1/categories/{category_id}/attributes`, `DELETE /api/v1/categories/{category_id}/attributes/{attribute_id}`
- `POST /api/v1/products/{product_id}/variants`, `GET /api/v1/products/{product_id}/variants`, `GET /api/v1/products/{product_id}/variants/{variant_id}`, `DELETE /api/v1/products/{product_id}/variants/{variant_id}`
- `POST /api/v1/variants/{variant_id}/attributes`, `GET /api/v1/variants/{variant_id}/attributes`, `PATCH /api/v1/variants/{variant_id}/attributes/{variant_attribute_id}`, `DELETE /api/v1/variants/{variant_id}/attributes/{variant_attribute_id}`

For PATCH requests, omitted fields stay unchanged. Attribute names are required, so a null name is rejected. Attribute names are trimmed and unique without regard to case; duplicate creates or renames return HTTP 409. A category/attribute pair can be assigned only once; duplicate assignments return HTTP 409.

ProductVariant currently stores only its ID, parent product ID, and creation time, so there is no variant-level PATCH endpoint. Variant attribute values can be edited with PATCH /api/v1/variants/{variant_id}/attributes/{variant_attribute_id}. Add a variant-level edit contract only if editable fields are added to the variant model.
