import assert from "node:assert/strict";
import { test } from "node:test";
import { loadProductVariants } from "../../src/features/products/components/catalog-data.ts";

const product = (id, active = true) => ({
  product_id: id, category_id: "category", name: id, brand: null,
  description: null, is_active: active,
});
const variant = { product_variant_id: "v1", product_id: "active" };
const attribute = { variant_attribute_id: "a1", attribute_id: "grade", attribute_name: "Grade", value: "42.5R" };

test("inactive products are listed without calling their active-only variant endpoint", async () => {
  const calls = [];
  const inactive = await loadProductVariants(product("inactive", false), async (path) => {
    calls.push(path);
    throw new Error("Product not found");
  });
  assert.deepEqual(calls, []);
  assert.equal(inactive.variantState, "inactive");
  assert.deepEqual(inactive.variants, []);
});

test("a failed variant request does not reject the whole catalog", async () => {
  const get = async (path) => {
    if (path === "/products/broken/variants") throw new Error("Product not found");
    if (path === "/products/active/variants") return [variant];
    if (path === "/variants/v1/attributes") return [attribute];
    throw new Error("Unexpected request: " + path);
  };
  const rows = await Promise.all(["active", "broken"].map(id => loadProductVariants(product(id), get)));
  assert.equal(rows[0].variantState, "ready");
  assert.deepEqual(rows[0].variants, [{ ...variant, attributes: [attribute] }]);
  assert.equal(rows[1].variantState, "error");
  assert.equal(rows[1].variantError, "Product not found");
});

test("failure to read attributes is not mislabeled as an empty or incomplete variant", async () => {
  const result = await loadProductVariants(product("active"), async path => {
    if (path.endsWith("/variants")) return [variant];
    throw new Error("Unavailable");
  });
  assert.equal(result.variantState, "error");
  assert.deepEqual(result.variants, []);
});

test("reactivating a product reloads its preserved variants", async () => {
  const get = async path => path.endsWith("/variants") ? [variant] : [attribute];
  const archived = await loadProductVariants(product("active", false), get);
  const restored = await loadProductVariants({ ...archived, is_active: true }, get);
  assert.equal(restored.variantState, "ready");
  assert.deepEqual(restored.variants, [{ ...variant, attributes: [attribute] }]);
});
