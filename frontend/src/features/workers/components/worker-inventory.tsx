"use client";

import { useCallback, useEffect, useState } from "react";
import { backendApi } from "@/lib/supabase/backend-api";

type Unit = {
  unit_id: string;
  name: string;
  symbol: string;
  conversion_factor: string;
  purchase_price: string | null;
  selling_price: string | null;
  can_purchase: boolean;
  can_sell: boolean;
  is_active: boolean;
  unit_active: boolean;
};
type Stock = {
  inventory_item_id: string;
  name: string;
  brand: string | null;
  category: string;
  product_variant_id: string | null;
  label: string | null;
  current_stock: string;
  stock_name: string;
  stock_symbol: string;
  inventory_active: boolean;
  product_active: boolean;
  category_active: boolean;
  stock_unit_active: boolean;
  units: Unit[];
};

const money = new Intl.NumberFormat("en-ET", {
  minimumFractionDigits: 2,
  maximumFractionDigits: 6,
});
const price = (value: string | null) => (value === null ? "—" : "ETB " + money.format(Number(value)));
const number = (value: string) =>
  new Intl.NumberFormat("en-ET", { maximumFractionDigits: 6 }).format(Number(value));
function status(item: Stock) {
  if (!item.inventory_active || !item.product_active || !item.category_active || !item.stock_unit_active)
    return "Inactive";
  if (item.product_variant_id && !item.label) return "Incomplete variant";
  if (Number(item.current_stock) < 0) return "Negative stock";
  return Number(item.current_stock) === 0 ? "Out of stock" : "In stock";
}

export default function WorkerInventory() {
  const [rows, setRows] = useState<Stock[]>([]);
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState("All");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      setRows(await backendApi<Stock[]>("/sales/inventory"));
    } catch (e) {
      setRows([]);
      setError(e instanceof Error ? e.message : "Inventory is unavailable.");
    } finally {
      setLoading(false);
    }
  }, []);
  useEffect(() => {
    void load();
  }, [load]);
  const visible = rows.filter(
    (r) =>
      (filter === "All" || status(r) === filter) &&
      [r.name, r.brand, r.category, r.label, ...r.units.map((u) => u.name)]
        .join(" ")
        .toLowerCase()
        .includes(query.toLowerCase()),
  );
  return (
    <section className="worker-inventory">
      <header>
        <div>
          <h1>Inventory</h1>
          <p>Read-only stock levels, purchase and selling prices, and unit availability.</p>
        </div>
        <button disabled={loading} onClick={() => void load()}>
          Refresh
        </button>
      </header>
      {!loading && !error && (
        <div className="sales-totals">
          {["All", "In stock", "Out of stock", "Inactive", "Incomplete variant", "Negative stock"].map(
            (label) => (
              <article key={label}>
                <span>{label === "All" ? "Inventory items" : label}</span>
                <strong>
                  {label === "All" ? rows.length : rows.filter((r) => status(r) === label).length}
                </strong>
              </article>
            ),
          )}
        </div>
      )}
      <div className="inventory-search">
        <input
          aria-label="Search inventory"
          placeholder="Search products, brands or units"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
        <select aria-label="Stock status" value={filter} onChange={(e) => setFilter(e.target.value)}>
          {["All", "In stock", "Out of stock", "Inactive", "Incomplete variant", "Negative stock"].map(
            (v) => (
              <option key={v}>{v}</option>
            ),
          )}
        </select>
      </div>
      {error && (
        <p className="auth-alert" role="alert">
          {error}
        </p>
      )}
      {loading ? (
        <p>Loading stock…</p>
      ) : visible.length === 0 ? (
        <p className="sales-empty">{error ? "" : "No matching inventory."}</p>
      ) : (
        <div className="worker-stock-list">
          {visible.map((r) => (
            <article className="worker-stock-card" key={r.inventory_item_id}>
              <header>
                <div>
                  <h2>
                    {r.name || "Product"}
                    {r.label ? " · " + r.label : ""}
                  </h2>
                  <p>{[r.category, r.brand].filter(Boolean).join(" · ")}</p>
                </div>
                <div className="stock-reading">
                  <strong>
                    {number(r.current_stock)} {r.stock_symbol}
                  </strong>
                  <span className={"stock-state " + (status(r) === "In stock" ? "in-stock" : "")}>
                    {status(r)}
                  </span>
                </div>
              </header>
              <div className="worker-unit-list">
                {r.units.map((u) => (
                  <div className="worker-unit" key={u.unit_id}>
                    <div>
                      <strong>
                        {u.name} ({u.symbol})
                      </strong>
                      <small>
                        1 {u.symbol} = {number(u.conversion_factor)} {r.stock_symbol}
                      </small>
                    </div>
                    <div>
                      <small>Purchase price</small>
                      <strong>{price(u.purchase_price)}</strong>
                    </div>
                    <div>
                      <small>Selling price</small>
                      <strong>{price(u.selling_price)}</strong>
                    </div>
                    <div>
                      <small>Availability</small>
                      <strong>
                        {!u.is_active || !u.unit_active
                          ? "Inactive"
                          : [u.can_purchase ? "Purchase" : "", u.can_sell ? "Sale" : ""]
                              .filter(Boolean)
                              .join(" / ")}
                      </strong>
                    </div>
                  </div>
                ))}
                {!r.units.length && <p>No configured units.</p>}
              </div>
            </article>
          ))}
        </div>
      )}
    </section>
  );
}
