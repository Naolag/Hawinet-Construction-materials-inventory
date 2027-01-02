"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { backendApi } from "@/lib/supabase/backend-api";

type Product = { product_id: string; name: string | null; category_id: string };
type Variant = { product_variant_id: string; product_id: string; label: string | null };
type Category = { category_id: string; name: string };
type InventoryItem = {
  inventory_item_id: string;
  product_id: string | null;
  product_variant_id: string | null;
  stock_unit_id: string;
  is_active: boolean;
  current_stock: string;
};
type Summary = {
  receivable: string;
  refund_due: string;
  supplier_returns: string;
  posted: number;
  gross: string;
  credits: string;
  net: string;
};
type Unit = { unit_id: string; symbol: string };
export default function LiveBusinessOverview({ report = false }: { report?: boolean }) {
  const [items, setItems] = useState<InventoryItem[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [variants, setVariants] = useState<Variant[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [summary, setSummary] = useState<Summary | null>(null);
  const [units, setUnits] = useState<Unit[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const [inventory, productRows, categoryRows, txRows, unitRows] = await Promise.all([
        backendApi<InventoryItem[]>("/inventory/items?include_inactive=true"),
        backendApi<Product[]>("/products"),
        backendApi<Category[]>("/categories"),
        backendApi<Summary>("/inventory/summary"),
        backendApi<Unit[]>("/measurement-units"),
      ]);
      const variantRows = await backendApi<Variant[]>("/inventory/variant-labels");
      setItems(inventory);
      setProducts(productRows);
      setCategories(categoryRows);
      setSummary(txRows);
      setUnits(unitRows);
      setVariants(variantRows);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load business data.");
    } finally {
      setLoading(false);
    }
  }, []);
  useEffect(() => {
    void load();
  }, [load]);
  const productById = useMemo(
    () => new Map(products.map((product) => [product.product_id, product])),
    [products],
  );
  const categoryById = useMemo(
    () => new Map(categories.map((category) => [category.category_id, category.name])),
    [categories],
  );
  const inStockCount = items.filter((item) => item.is_active && Number(item.current_stock) > 0).length;
  const outCount = items.filter((item) => item.is_active && Number(item.current_stock) === 0).length;
  const title = report ? "Reports" : "Dashboard";
  const ownerName = (item: InventoryItem) => {
    const productId =
      item.product_id ??
      variants.find((variant) => variant.product_variant_id === item.product_variant_id)?.product_id;
    return productById.get(productId ?? "")?.name ?? "Product";
  };
  return (
    <main className="demo-live-workspace" style={{ maxWidth: 1200, margin: "0 auto", color: "#1e293b" }}>
      <header
        style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 18 }}
      >
        <div>
          <h1 style={{ fontSize: 28, fontWeight: 500, margin: 0 }}>{title}</h1>
          <p style={{ color: "#64748b" }}>
            All posted transactions · Current stock by unit. Refund and supplier settlements are tracked
            outside Hawinet.
          </p>
        </div>
        <button onClick={() => void load()}>Refresh</button>
      </header>
      {error && (
        <p role="alert" style={{ color: "#991b1b" }}>
          {error}
        </p>
      )}
      {loading ? (
        <p>Loading live data…</p>
      ) : (
        <>
          <section
            style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(170px,1fr))", gap: 12 }}
          >
            {[
              ["Inventory items", items.filter((item) => item.is_active).length],
              ["In-stock items", inStockCount],
              ["Out of stock", outCount],
              ["Posted transactions", summary?.posted ?? "—"],
              ["Gross sales", summary ? "ETB " + summary.gross : "—"],
              ["Customer returns", summary ? "ETB " + summary.credits : "—"],
              ["Net sales", summary ? "ETB " + summary.net : "—"],
              ["Sale balances due", summary ? "ETB " + summary.receivable : "—"],
              ["Refunds before outside settlement", summary ? "ETB " + summary.refund_due : "—"],
              ["Priced supplier returns", summary ? "ETB " + summary.supplier_returns : "—"],
            ].map(([label, value]) => (
              <article
                key={String(label)}
                style={{ border: "1px solid #e2e8f0", borderRadius: 12, padding: 16, background: "white" }}
              >
                <small style={{ color: "#64748b" }}>{label}</small>
                <div style={{ fontSize: 24, marginTop: 8 }}>{value}</div>
              </article>
            ))}
          </section>
          <section
            style={{
              marginTop: 18,
              border: "1px solid #e2e8f0",
              borderRadius: 12,
              overflow: "auto",
              background: "white",
            }}
          >
            <h2 style={{ padding: "0 16px" }}>Current inventory</h2>
            <table style={{ width: "100%", minWidth: 620, borderCollapse: "collapse" }}>
              <thead>
                <tr>
                  {["Product", "Category", "Stock", "State"].map((label) => (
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
                {items
                  .filter((item) => item.is_active)
                  .map((item) => (
                    <tr key={item.inventory_item_id}>
                      <td style={{ padding: 12, borderBottom: "1px solid #f1f5f9" }}>
                        {ownerName(item)}
                        {item.product_variant_id && (
                          <small style={{ display: "block", color: "#64748b" }}>
                            {variants.find((v) => v.product_variant_id === item.product_variant_id)?.label ??
                              item.product_variant_id.slice(0, 8)}
                          </small>
                        )}
                      </td>
                      <td style={{ padding: 12, borderBottom: "1px solid #f1f5f9" }}>
                        {categoryById.get(
                          productById.get(
                            item.product_id ??
                              variants.find(
                                (variant) => variant.product_variant_id === item.product_variant_id,
                              )?.product_id ??
                              "",
                          )?.category_id ?? "",
                        ) ?? "—"}
                      </td>
                      <td style={{ padding: 12, borderBottom: "1px solid #f1f5f9" }}>
                        {item.current_stock}{" "}
                        {units.find((u) => u.unit_id === item.stock_unit_id)?.symbol ?? "Unknown unit"}
                      </td>
                      <td style={{ padding: 12, borderBottom: "1px solid #f1f5f9" }}>
                        {Number(item.current_stock) === 0 ? "Out of stock" : "In stock"}
                      </td>
                    </tr>
                  ))}
              </tbody>
            </table>
          </section>
        </>
      )}
    </main>
  );
}
