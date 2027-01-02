"use client";

import { useCallback, useEffect, useState } from "react";
import { backendApi } from "@/lib/supabase/backend-api";

type Product = { product_id: string; name: string | null };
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

export default function UnitConversionsLivePage() {
  const [items, setItems] = useState<InventoryItem[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [variants, setVariants] = useState<Variant[]>([]);
  const [units, setUnits] = useState<Unit[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [modal, setModal] = useState(false);
  const [itemId, setItemId] = useState("");
  const [unitId, setUnitId] = useState("");
  const [factor, setFactor] = useState("1");
  const [buy, setBuy] = useState("");
  const [sell, setSell] = useState("");
  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const [itemRows, productRows, unitRows] = await Promise.all([
        backendApi<InventoryItem[]>("/inventory/items?include_inactive=true"),
        backendApi<Product[]>("/products"),
        backendApi<Unit[]>("/measurement-units"),
      ]);
      const variantRows = await backendApi<Variant[]>("/inventory/variant-labels");
      setItems(itemRows);
      setProducts(productRows);
      setUnits(unitRows);
      setVariants(variantRows);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load conversions.");
    } finally {
      setLoading(false);
    }
  }, []);
  useEffect(() => {
    void load();
  }, [load]);
  const unitById = new Map(units.map((unit) => [unit.unit_id, unit]));
  const productName = (item: InventoryItem) => {
    const productId =
      item.product_id ??
      variants.find((variant) => variant.product_variant_id === item.product_variant_id)?.product_id;
    return [
      products.find((product) => product.product_id === productId)?.name ?? "Product",
      variants.find((v) => v.product_variant_id === item.product_variant_id)?.label,
    ]
      .filter(Boolean)
      .join(" · ");
  };
  const selected = items.find((item) => item.inventory_item_id === itemId);
  const availableUnits = units.filter(
    (unit) =>
      unit.is_active &&
      unit.category_id === unitById.get(selected?.stock_unit_id ?? "")?.category_id &&
      unit.unit_id !== selected?.stock_unit_id &&
      !selected?.units.some((configured) => configured.unit_id === unit.unit_id),
  );
  async function add() {
    if (!selected || !unitId || Number(factor) <= 0) return;
    setBusy(true);
    setError("");
    try {
      await backendApi(`/inventory/items/${selected.inventory_item_id}/units`, {
        method: "POST",
        body: JSON.stringify({
          unit_id: unitId,
          conversion_factor: factor,
          can_purchase: true,
          can_sell: true,
          purchase_price: buy || null,
          selling_price: sell || null,
        }),
      });
      setModal(false);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not add conversion.");
    } finally {
      setBusy(false);
    }
  }
  async function edit(item: InventoryItem, configured: ItemUnit) {
    const nextFactor = window.prompt("Stock units per selected unit", configured.conversion_factor);
    if (nextFactor === null) return;
    const buyPrice = window.prompt("Purchase price", configured.purchase_price ?? "");
    if (buyPrice === null) return;
    const sellPrice = window.prompt("Selling price", configured.selling_price ?? "");
    if (sellPrice === null) return;
    if (
      Number(nextFactor) <= 0 ||
      (buyPrice && Number(buyPrice) < 0) ||
      (sellPrice && Number(sellPrice) < 0)
    ) {
      setError("Enter a positive conversion factor and non-negative prices.");
      return;
    }
    setBusy(true);
    setError("");
    try {
      await backendApi(
        `/inventory/items/${item.inventory_item_id}/units/${configured.inventory_item_unit_id}`,
        {
          method: "PATCH",
          body: JSON.stringify({
            conversion_factor: nextFactor,
            purchase_price: buyPrice || null,
            selling_price: sellPrice || null,
          }),
        },
      );
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not update conversion.");
    } finally {
      setBusy(false);
    }
  }
  async function toggle(item: InventoryItem, configured: ItemUnit) {
    setBusy(true);
    setError("");
    try {
      await backendApi(
        `/inventory/items/${item.inventory_item_id}/units/${configured.inventory_item_unit_id}`,
        { method: "PATCH", body: JSON.stringify({ is_active: !configured.is_active }) },
      );
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not update unit status.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <main className="demo-live-workspace" style={{ maxWidth: 1200, margin: "0 auto", color: "#1e293b" }}>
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
          <h1 style={{ margin: 0, fontSize: 28, fontWeight: 500 }}>Unit Conversions</h1>
          <p style={{ color: "#64748b" }}>Conversion factors and prices are stored per inventory item.</p>
        </div>
        <button className="live-primary"
          onClick={() => {
            setItemId("");
            setUnitId("");
            setFactor("1");
            setBuy("");
            setSell("");
            setModal(true);
          }}
        >
          Add conversion
        </button>
      </header>
      {error && (
        <p role="alert" style={{ color: "#991b1b" }}>
          {error}
        </p>
      )}
      <section
        style={{ border: "1px solid #e2e8f0", borderRadius: 12, overflow: "auto", background: "white" }}
      >
        {loading ? (
          <p style={{ padding: 18 }}>Loading unit conversions…</p>
        ) : (
          <table style={{ width: "100%", minWidth: 900, borderCollapse: "collapse" }}>
            <thead>
              <tr>
                {[
                  "Inventory item",
                  "Stock unit",
                  "Unit",
                  "Factor",
                  "Purchase price",
                  "Selling price",
                  "Status",
                  "Actions",
                ].map((label) => (
                  <th
                    key={label}
                    style={{ padding: 12, textAlign: "left", borderBottom: "1px solid #e2e8f0" }}
                  >
                    {label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {items.flatMap((item) =>
                item.units.map((configured) => (
                  <tr key={configured.inventory_item_unit_id}>
                    <td style={{ padding: 12, borderBottom: "1px solid #f1f5f9" }}>
                      {productName(item)}
                      {item.product_variant_id && (
                        <small style={{ display: "block" }}>
                          {variants.find((v) => v.product_variant_id === item.product_variant_id)?.label ??
                            "Incomplete variant"}
                        </small>
                      )}
                    </td>
                    <td style={{ padding: 12, borderBottom: "1px solid #f1f5f9" }}>
                      {unitById.get(item.stock_unit_id)?.symbol ?? "—"}
                    </td>
                    <td style={{ padding: 12, borderBottom: "1px solid #f1f5f9" }}>
                      {unitById.get(configured.unit_id)?.symbol ?? "—"}
                    </td>
                    <td style={{ padding: 12, borderBottom: "1px solid #f1f5f9" }}>
                      {configured.conversion_factor}
                    </td>
                    <td style={{ padding: 12, borderBottom: "1px solid #f1f5f9" }}>
                      {configured.purchase_price ?? "—"}
                    </td>
                    <td style={{ padding: 12, borderBottom: "1px solid #f1f5f9" }}>
                      {configured.selling_price ?? "—"}
                    </td>
                    <td style={{ padding: 12, borderBottom: "1px solid #f1f5f9" }}>
                      {configured.is_active ? "Active" : "Inactive"}
                    </td>
                    <td style={{ padding: 12, borderBottom: "1px solid #f1f5f9", whiteSpace: "nowrap" }}>
                      <button disabled={busy} onClick={() => void edit(item, configured)}>
                        Edit
                      </button>{" "}
                      <button
                        disabled={busy || configured.unit_id === item.stock_unit_id}
                        onClick={() => void toggle(item, configured)}
                      >
                        {configured.is_active ? "Deactivate" : "Activate"}
                      </button>
                    </td>
                  </tr>
                )),
              )}
            </tbody>
          </table>
        )}
      </section>
      {modal && (
        <div
          role="presentation"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) setModal(false);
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
            style={{ width: "min(520px,100%)", background: "white", borderRadius: 12, padding: 20 }}
          >
            <h2>Add item unit</h2>
            <label>
              Inventory item
              <select
                style={input}
                value={itemId}
                onChange={(event) => {
                  setItemId(event.target.value);
                  setUnitId("");
                }}
              >
                <option value="">Choose item</option>
                {items
                  .filter((item) => item.is_active)
                  .map((item) => (
                    <option key={item.inventory_item_id} value={item.inventory_item_id}>
                      {productName(item)}
                    </option>
                  ))}
              </select>
            </label>
            <label>
              Alternative unit
              <select style={input} value={unitId} onChange={(event) => setUnitId(event.target.value)}>
                <option value="">Choose unit</option>
                {availableUnits.map((unit) => (
                  <option key={unit.unit_id} value={unit.unit_id}>
                    {unit.name} ({unit.symbol})
                  </option>
                ))}
              </select>
            </label>
            <label>
              Conversion factor
              <input
                style={input}
                type="number"
                min="0.000001"
                value={factor}
                onChange={(event) => setFactor(event.target.value)}
              />
            </label>
            <label>
              Purchase price
              <input
                style={input}
                type="number"
                min="0"
                value={buy}
                onChange={(event) => setBuy(event.target.value)}
              />
            </label>
            <label>
              Selling price
              <input
                style={input}
                type="number"
                min="0"
                value={sell}
                onChange={(event) => setSell(event.target.value)}
              />
            </label>
            <button disabled={busy || !itemId || !unitId} onClick={() => void add()}>
              Save conversion
            </button>{" "}
            <button onClick={() => setModal(false)}>Cancel</button>
          </section>
        </div>
      )}
    </main>
  );
}
