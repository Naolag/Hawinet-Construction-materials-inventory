"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { backendApi } from "@/lib/supabase/backend-api";

type Product = { product_id: string; name: string | null; brand: string | null; category_id: string };
type Variant = { product_variant_id: string; product_id: string; label: string | null };
type Unit = { unit_id: string; name: string; symbol: string; category_id: string | null; is_active: boolean };
type ItemUnit = {
  inventory_item_unit_id: string;
  unit_id: string;
  conversion_factor: string;
  can_purchase: boolean;
  can_sell: boolean;
  purchase_price: string | null;
  selling_price: string | null;
  is_active: boolean;
};
type InventoryItem = {
  inventory_item_id: string;
  product_id: string | null;
  product_variant_id: string | null;
  stock_unit_id: string;
  is_active: boolean;
  current_stock: string;
  units: ItemUnit[];
};
const input: React.CSSProperties = {
  width: "100%",
  boxSizing: "border-box",
  padding: "10px 12px",
  border: "1px solid #cbd5e1",
  borderRadius: 8,
  font: "inherit",
};

export default function InventoryLivePage() {
  const [items, setItems] = useState<InventoryItem[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [variants, setVariants] = useState<Variant[]>([]);
  const [units, setUnits] = useState<Unit[]>([]);
  const [categories, setCategories] = useState<Array<{ category_id: string; name: string }>>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [query, setQuery] = useState("");
  const [modal, setModal] = useState<"new" | "unit" | "">("");
  const [owner, setOwner] = useState("");
  const [variantId, setVariantId] = useState("");
  const [stockUnit, setStockUnit] = useState("");
  const [unitItem, setUnitItem] = useState<InventoryItem | null>(null);
  const [newUnit, setNewUnit] = useState("");
  const [factor, setFactor] = useState("1");
  const [buy, setBuy] = useState("");
  const [sell, setSell] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const [inventory, productRows, unitRows, categoryRows] = await Promise.all([
        backendApi<InventoryItem[]>("/inventory/items?include_inactive=true"),
        backendApi<Product[]>("/products"),
        backendApi<Unit[]>("/measurement-units"),
        backendApi<Array<{ category_id: string; name: string }>>("/categories"),
      ]);
      const variantRows = await backendApi<Variant[]>("/inventory/variant-labels");
      setItems(inventory);
      setProducts(productRows);
      setUnits(unitRows);
      setCategories(categoryRows);
      setVariants(variantRows);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load inventory.");
    } finally {
      setLoading(false);
    }
  }, []);
  useEffect(() => {
    void load();
  }, [load]);

  const unitById = useMemo(() => new Map(units.map((unit) => [unit.unit_id, unit])), [units]);
  const productById = useMemo(
    () => new Map(products.map((product) => [product.product_id, product])),
    [products],
  );
  const categoryById = useMemo(
    () => new Map(categories.map((category) => [category.category_id, category.name])),
    [categories],
  );
  const ownerName = (item: InventoryItem) =>
    item.product_id
      ? (productById.get(item.product_id)?.name ?? "Product")
      : (productById.get(
          variants.find((variant) => variant.product_variant_id === item.product_variant_id)?.product_id ??
            "",
        )?.name ?? "Variant");
  const filtered = items.filter((item) =>
    `${ownerName(item)} ${item.inventory_item_id}`.toLowerCase().includes(query.toLowerCase()),
  );

  async function createItem() {
    if ((!owner && !variantId) || !stockUnit) return;
    setBusy(true);
    setError("");
    try {
      await backendApi("/inventory/items", {
        method: "POST",
        body: JSON.stringify({
          product_id: variantId ? null : owner,
          product_variant_id: variantId || null,
          stock_unit_id: stockUnit,
          units: [{ unit_id: stockUnit, conversion_factor: 1, can_purchase: true, can_sell: true }],
        }),
      });
      setModal("");
      setOwner("");
      setVariantId("");
      setStockUnit("");
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not create inventory item.");
    } finally {
      setBusy(false);
    }
  }
  async function setActive(item: InventoryItem) {
    setBusy(true);
    setError("");
    try {
      await backendApi(`/inventory/items/${item.inventory_item_id}/status`, {
        method: "PATCH",
        body: JSON.stringify({ is_active: !item.is_active }),
      });
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not update inventory status.");
    } finally {
      setBusy(false);
    }
  }
  async function addUnit() {
    if (!unitItem || !newUnit || !factor || Number(factor) <= 0) return;
    setBusy(true);
    setError("");
    try {
      await backendApi(`/inventory/items/${unitItem.inventory_item_id}/units`, {
        method: "POST",
        body: JSON.stringify({
          unit_id: newUnit,
          conversion_factor: factor,
          can_purchase: true,
          can_sell: true,
          purchase_price: buy || null,
          selling_price: sell || null,
        }),
      });
      setModal("");
      setUnitItem(null);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not add this item unit.");
    } finally {
      setBusy(false);
    }
  }
  async function saveUnitPrice(item: InventoryItem, unit: ItemUnit) {
    const purchase = window.prompt("Purchase price for this unit", unit.purchase_price ?? "");
    if (purchase === null) return;
    const selling = window.prompt("Selling price for this unit", unit.selling_price ?? "");
    if (selling === null) return;
    if (
      (purchase && (!Number.isFinite(Number(purchase)) || Number(purchase) < 0)) ||
      (selling && (!Number.isFinite(Number(selling)) || Number(selling) < 0))
    ) {
      setError("Prices must be zero or greater.");
      return;
    }
    setBusy(true);
    setError("");
    try {
      await backendApi(`/inventory/items/${item.inventory_item_id}/units/${unit.inventory_item_unit_id}`, {
        method: "PATCH",
        body: JSON.stringify({ purchase_price: purchase || null, selling_price: selling || null }),
      });
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not update unit prices.");
    } finally {
      setBusy(false);
    }
  }

  const selectedStockCategory =
    modal === "unit" ? unitById.get(unitItem?.stock_unit_id ?? "")?.category_id : null;
  const compatibleUnits = units.filter(
    (unit) =>
      unit.is_active &&
      unit.category_id &&
      (!selectedStockCategory || unit.category_id === selectedStockCategory),
  );
  return (
    <main style={{ maxWidth: 1200, margin: "0 auto", color: "#1e293b" }}>
      <header
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          gap: 12,
          flexWrap: "wrap",
          marginBottom: 18,
        }}
      >
        <div>
          <h1 style={{ margin: 0, fontSize: 28, fontWeight: 500 }}>Inventory Management</h1>
          <p style={{ color: "#64748b" }}>Live stock balances, item units, conversions, and prices.</p>
        </div>
        <button
          onClick={() => {
            setOwner("");
            setVariantId("");
            setStockUnit("");
            setModal("new");
          }}
        >
          Create Inventory Item
        </button>
      </header>
      {error && (
        <p role="alert" style={{ color: "#991b1b", padding: 12, background: "#fef2f2" }}>
          {error}
        </p>
      )}
      <section style={{ display: "flex", gap: 12, flexWrap: "wrap", marginBottom: 14 }}>
        <div style={{ padding: 14, border: "1px solid #e2e8f0", borderRadius: 10 }}>
          Inventory items: <b>{items.length}</b>
        </div>
        <div style={{ padding: 14, border: "1px solid #e2e8f0", borderRadius: 10 }}>
          Active items: <b>{items.filter((item) => item.is_active).length}</b>
        </div>
        <div style={{ padding: 14, border: "1px solid #e2e8f0", borderRadius: 10 }}>
          Out of stock: <b>{items.filter((item) => Number(item.current_stock) === 0).length}</b>
        </div>
      </section>
      <input
        style={{ ...input, maxWidth: 420, marginBottom: 14 }}
        placeholder="Search inventory items"
        value={query}
        onChange={(event) => setQuery(event.target.value)}
      />
      <section
        style={{ border: "1px solid #e2e8f0", borderRadius: 12, background: "white", overflow: "auto" }}
      >
        {loading ? (
          <p style={{ padding: 18 }}>Loading inventory…</p>
        ) : (
          <table style={{ width: "100%", minWidth: 850, borderCollapse: "collapse" }}>
            <thead>
              <tr>
                {[
                  "Product / variant",
                  "Category",
                  "Current stock",
                  "Stock unit",
                  "Configured units",
                  "Status",
                  "Actions",
                ].map((label) => (
                  <th
                    key={label}
                    style={{ textAlign: "left", padding: 12, borderBottom: "1px solid #e2e8f0" }}
                  >
                    {label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {filtered.map((item) => {
                const productId =
                  item.product_id ??
                  variants.find((variant) => variant.product_variant_id === item.product_variant_id)
                    ?.product_id;
                const product = productId ? productById.get(productId) : undefined;
                const stockUnitData = unitById.get(item.stock_unit_id);
                return (
                  <tr key={item.inventory_item_id}>
                    <td style={{ padding: 12, borderBottom: "1px solid #f1f5f9" }}>
                      {ownerName(item)}
                      {item.product_variant_id && (
                        <small style={{ display: "block", color: "#64748b" }}>
                          {variants.find((v) => v.product_variant_id === item.product_variant_id)?.label ??
                            "Incomplete variant"}
                        </small>
                      )}
                    </td>
                    <td style={{ padding: 12, borderBottom: "1px solid #f1f5f9" }}>
                      {product ? categoryById.get(product.category_id) : "—"}
                    </td>
                    <td style={{ padding: 12, borderBottom: "1px solid #f1f5f9" }}>{item.current_stock}</td>
                    <td style={{ padding: 12, borderBottom: "1px solid #f1f5f9" }}>
                      {stockUnitData ? `${stockUnitData.name} (${stockUnitData.symbol})` : "—"}
                    </td>
                    <td style={{ padding: 12, borderBottom: "1px solid #f1f5f9" }}>
                      {item.units.filter((unit) => unit.is_active).length}
                    </td>
                    <td style={{ padding: 12, borderBottom: "1px solid #f1f5f9" }}>
                      {item.is_active ? "Active" : "Inactive"}
                    </td>
                    <td style={{ padding: 12, borderBottom: "1px solid #f1f5f9", whiteSpace: "nowrap" }}>
                      <button
                        disabled={busy}
                        onClick={() => {
                          setUnitItem(item);
                          setNewUnit("");
                          setFactor("1");
                          setBuy("");
                          setSell("");
                          setModal("unit");
                        }}
                      >
                        Add unit
                      </button>{" "}
                      <button
                        disabled={busy || !item.units.some((u) => u.unit_id === item.stock_unit_id)}
                        onClick={() =>
                          void saveUnitPrice(
                            item,
                            item.units.find((u) => u.unit_id === item.stock_unit_id)!,
                          )
                        }
                      >
                        Stock unit prices
                      </button>{" "}
                      <button disabled={busy} onClick={() => void setActive(item)}>
                        {item.is_active ? "Deactivate" : "Activate"}
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </section>
      <p style={{ color: "#64748b", fontSize: 12, marginTop: 12 }}>
        Stock balances change through posted transactions. Minimum-stock thresholds are not stored by the
        current backend.
      </p>
      {modal && (
        <div
          role="presentation"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) setModal("");
          }}
          style={{
            position: "fixed",
            inset: 0,
            zIndex: 1000,
            background: "#0f172a66",
            display: "grid",
            placeItems: "center",
            padding: 16,
          }}
        >
          <section
            role="dialog"
            aria-modal="true"
            style={{ background: "white", borderRadius: 12, padding: 22, width: "min(520px, 100%)" }}
          >
            {modal === "new" ? (
              <>
                <h2>Create Inventory Item</h2>
                <label style={{ display: "block", margin: "12px 0" }}>
                  Product
                  <select
                    style={input}
                    value={owner}
                    onChange={(event) => {
                      setOwner(event.target.value);
                      setVariantId("");
                      setStockUnit("");
                    }}
                  >
                    <option value="">Choose a product (without variant)</option>
                    {products
                      .filter(
                        (p) =>
                          !items.some((i) => i.product_id === p.product_id) &&
                          !variants.some((v) => v.product_id === p.product_id),
                      )
                      .map((product) => (
                        <option key={product.product_id} value={product.product_id}>
                          {product.name}
                        </option>
                      ))}
                  </select>
                </label>
                <label style={{ display: "block", margin: "12px 0" }}>
                  Or choose a variant
                  <select
                    style={input}
                    value={variantId}
                    onChange={(event) => {
                      setVariantId(event.target.value);
                      setOwner("");
                      setStockUnit("");
                    }}
                  >
                    <option value="">Choose a variant</option>
                    {variants
                      .filter(
                        (v) => v.label && !items.some((i) => i.product_variant_id === v.product_variant_id),
                      )
                      .map((variant) => (
                        <option key={variant.product_variant_id} value={variant.product_variant_id}>
                          {productById.get(variant.product_id)?.name ?? "Product"} · {variant.label}
                        </option>
                      ))}
                  </select>
                </label>
                <label style={{ display: "block", margin: "12px 0" }}>
                  Stock unit
                  <select
                    style={input}
                    value={stockUnit}
                    onChange={(event) => setStockUnit(event.target.value)}
                  >
                    <option value="">Choose stock unit</option>
                    {compatibleUnits.map((unit) => (
                      <option key={unit.unit_id} value={unit.unit_id}>
                        {unit.name} ({unit.symbol})
                      </option>
                    ))}
                  </select>
                </label>
                <button
                  disabled={busy || !stockUnit || (!owner && !variantId)}
                  onClick={() => void createItem()}
                >
                  {busy ? "Creating…" : "Create item"}
                </button>
              </>
            ) : (
              <>
                <h2>Add item unit conversion</h2>
                <label style={{ display: "block", margin: "12px 0" }}>
                  Alternative unit
                  <select style={input} value={newUnit} onChange={(event) => setNewUnit(event.target.value)}>
                    <option value="">Choose unit</option>
                    {compatibleUnits
                      .filter((unit) => !unitItem?.units.some((mapping) => mapping.unit_id === unit.unit_id))
                      .map((unit) => (
                        <option key={unit.unit_id} value={unit.unit_id}>
                          {unit.name} ({unit.symbol})
                        </option>
                      ))}
                  </select>
                </label>
                <label style={{ display: "block", margin: "12px 0" }}>
                  Conversion factor
                  <input
                    style={input}
                    type="number"
                    min="0.000001"
                    value={factor}
                    onChange={(event) => setFactor(event.target.value)}
                  />
                </label>
                <label style={{ display: "block", margin: "12px 0" }}>
                  Purchase price
                  <input
                    style={input}
                    type="number"
                    min="0"
                    value={buy}
                    onChange={(event) => setBuy(event.target.value)}
                  />
                </label>
                <label style={{ display: "block", margin: "12px 0" }}>
                  Selling price
                  <input
                    style={input}
                    type="number"
                    min="0"
                    value={sell}
                    onChange={(event) => setSell(event.target.value)}
                  />
                </label>
                <button disabled={busy || !newUnit} onClick={() => void addUnit()}>
                  Save conversion
                </button>
              </>
            )}
            <button style={{ marginLeft: 10 }} onClick={() => setModal("")}>
              Cancel
            </button>
          </section>
        </div>
      )}
    </main>
  );
}
