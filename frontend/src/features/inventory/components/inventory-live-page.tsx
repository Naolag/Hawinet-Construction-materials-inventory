"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { Boxes, PackageCheck, PackageX, Layers, CircleDollarSign } from "lucide-react";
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
  const [categoryFilter, setCategoryFilter] = useState("");
  const [stockFilter, setStockFilter] = useState("");
  const [modal, setModal] = useState<"new" | "unit" | "prices" | "">("");
  const [owner, setOwner] = useState("");
  const [variantId, setVariantId] = useState("");
  const [stockUnit, setStockUnit] = useState("");
  const [unitItem, setUnitItem] = useState<InventoryItem | null>(null);
  const [newUnit, setNewUnit] = useState("");
  const [priceUnit, setPriceUnit] = useState<ItemUnit | null>(null);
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
  const itemProduct = (item: InventoryItem) => productById.get(item.product_id ?? variants.find(v=>v.product_variant_id===item.product_variant_id)?.product_id ?? "");
  const variantName = (item: InventoryItem) => variants.find(v=>v.product_variant_id===item.product_variant_id)?.label ?? (item.product_variant_id?"Incomplete variant":"Parent product");
  const stockPrice = (item: InventoryItem) => item.units.find(u=>u.unit_id===item.stock_unit_id);
  const money = (v: string | null | undefined) => v==null?"—":"ETB "+Number(v).toLocaleString("en-US",{maximumFractionDigits:6});
  const filtered = items.filter(item =>
    `${ownerName(item)} ${variantName(item)} ${itemProduct(item)?.brand??""} ${item.inventory_item_id}`.toLowerCase().includes(query.toLowerCase()) &&
    (!categoryFilter||itemProduct(item)?.category_id===categoryFilter) &&
    (!stockFilter||(stockFilter==="in"?item.is_active&&Number(item.current_stock)>0:stockFilter==="out"?item.is_active&&Number(item.current_stock)===0:!item.is_active))
  );
  const activeItems=items.filter(i=>i.is_active);
  const knownValuation=activeItems.filter(i=>stockPrice(i)?.purchase_price!=null);
  const valuation=knownValuation.reduce((sum,i)=>sum+Number(i.current_stock)*Number(stockPrice(i)?.purchase_price),0);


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
  function openPrices(item: InventoryItem) {
    const unit=stockPrice(item);if(!unit)return;
    setUnitItem(item);setPriceUnit(unit);setBuy(unit.purchase_price??"");setSell(unit.selling_price??"");setError("");setModal("prices");
  }
  async function saveUnitPrice() {
    if(!unitItem||!priceUnit||busy)return;
    if ([buy,sell].some(v=>v&&(!Number.isFinite(Number(v))||Number(v)<0))) {setError("Prices must be zero or greater.");return;}
    setBusy(true);setError("");
    try {
      await backendApi(`/inventory/items/${unitItem.inventory_item_id}/units/${priceUnit.inventory_item_unit_id}`, {
        method: "PATCH", body: JSON.stringify({purchase_price:buy||null,selling_price:sell||null})
      });
      setModal("");setUnitItem(null);setPriceUnit(null);await load();
    } catch(err){setError(err instanceof Error?err.message:"Could not update unit prices.");}finally{setBusy(false);}
  }
  function openUnit(item: InventoryItem){setUnitItem(item);setNewUnit("");setFactor("1");setBuy("");setSell("");setError("");setModal("unit");}
  const actions=(item:InventoryItem)=><div className="im-actions live-row-actions"><button className="im-link" disabled={busy} onClick={()=>openUnit(item)}>Add unit</button><button className="im-link" disabled={busy||!stockPrice(item)} onClick={()=>openPrices(item)}>Edit prices</button><button className="im-link" disabled={busy} onClick={()=>void setActive(item)}>{item.is_active?"Deactivate":"Activate"}</button></div>;


  const selectedStockCategory =
    modal === "unit" ? unitById.get(unitItem?.stock_unit_id ?? "")?.category_id : null;
  const compatibleUnits = units.filter(
    (unit) =>
      unit.is_active &&
      unit.category_id &&
      (!selectedStockCategory || unit.category_id === selectedStockCategory),
  );
  return (
    <div className="im-root">
      <header className="im-head"><div><h1 className="im-title">Inventory Management</h1><p className="im-sub">Manage stock settings, current balances, measurement units and unit-specific prices.</p></div><div className="im-head-actions"><Link className="im-btn" href="/measurement-units">⚖ Measurement Units</Link><Link className="im-btn" href="/unit-conversions">⇄ Unit Conversions</Link></div></header>
      <div className="im-overview">
        {[
          {icon:Boxes,value:items.length,label:"Total Items"},
          {icon:Layers,value:activeItems.length,label:"Active Items"},
          {icon:CircleDollarSign,value:money(String(valuation)),label:knownValuation.length===activeItems.length?"Stock at current purchase price":"Priced stock only"},
          {icon:PackageCheck,value:activeItems.filter(i=>Number(i.current_stock)>0).length,label:"In Stock"},
          {icon:PackageX,value:activeItems.filter(i=>Number(i.current_stock)===0).length,label:"Out of Stock"},
        ].map(({icon:Icon,value,label})=><div key={label} className="im-overview-card"><span className="im-overview-icon purple"><Icon size={16}/></span><strong>{loading?"—":value}</strong><small>{label}</small></div>)}
      </div>
      {error&&!modal&&<p role="alert" className="live-error">{error}</p>}
      <section className="im-panel">
        <div className="im-panel-head"><div><h2 className="im-panel-title">Inventory Items</h2><p className="im-panel-sub">Stock is tracked by the parent product or each variant.</p></div><span className="im-pill active">{filtered.length} items</span></div>
        <div className="im-tools"><input className="im-input im-search" aria-label="Search inventory items" placeholder="Search product, brand or variant…" value={query} onChange={e=>setQuery(e.target.value)}/><select className="im-select" aria-label="Category" value={categoryFilter} onChange={e=>setCategoryFilter(e.target.value)}><option value="">All categories</option>{categories.map(c=><option key={c.category_id} value={c.category_id}>{c.name}</option>)}</select><select className="im-select" aria-label="Stock status" value={stockFilter} onChange={e=>setStockFilter(e.target.value)}><option value="">All stock</option><option value="in">In stock</option><option value="out">Out of stock</option><option value="inactive">Inactive</option></select><button className="im-btn" onClick={()=>{setQuery("");setCategoryFilter("");setStockFilter("");}}>Clear</button><button className="im-btn primary" disabled={loading} onClick={()=>{setOwner("");setVariantId("");setStockUnit("");setError("");setModal("new");}}>Create Inventory Item</button></div>
        {loading?<p className="im-empty" role="status">Loading inventory…</p>:!filtered.length?<p className="im-empty">No inventory items found.</p>:<>
          <div className="im-desktop-table"><div className="im-table-wrap"><table className="im-table" style={{minWidth:900}}><thead><tr>{["PRODUCT / VARIANT","CATEGORY","AVAILABLE STOCK","STOCK UNIT","PURCHASE PRICE / UNIT","SELLING PRICE / UNIT","STATUS","ACTIONS"].map(h=><th key={h}>{h}</th>)}</tr></thead><tbody>{filtered.map(i=><tr key={i.inventory_item_id}><td><span className="im-primary-cell">{ownerName(i)}</span><span className="im-secondary">{variantName(i)}</span></td><td>{categoryById.get(itemProduct(i)?.category_id??"")??"—"}</td><td><b>{i.current_stock} {unitById.get(i.stock_unit_id)?.symbol??""}</b></td><td>{unitById.get(i.stock_unit_id)?.name??"—"}</td><td>{money(stockPrice(i)?.purchase_price)}</td><td>{money(stockPrice(i)?.selling_price)}</td><td><span className={`im-pill ${i.is_active&&Number(i.current_stock)>0?"ok":"out"}`}>{!i.is_active?"Inactive":Number(i.current_stock)===0?"Out of stock":"In stock"}</span></td><td>{actions(i)}</td></tr>)}</tbody></table></div></div>
          <div className="im-mobile-cards">{filtered.map(i=><article className="im-card" key={i.inventory_item_id}><div className="im-card-top"><div><strong className="im-card-name">{ownerName(i)}</strong><p className="im-card-meta">{variantName(i)}</p></div><span className={`im-pill ${i.is_active&&Number(i.current_stock)>0?"ok":"out"}`}>{!i.is_active?"Inactive":Number(i.current_stock)===0?"Out of stock":"In stock"}</span></div><div className="im-stock-balance"><span>Available stock</span><strong>{i.current_stock} {unitById.get(i.stock_unit_id)?.symbol??""}</strong></div><div className="im-card-grid"><div><label>Purchase price</label><strong>{money(stockPrice(i)?.purchase_price)}</strong></div><div><label>Selling price</label><strong>{money(stockPrice(i)?.selling_price)}</strong></div></div>{actions(i)}</article>)}</div>
        </>}
      </section><p className="im-sub">Stock balances change through posted transactions. Stock valuation uses configured purchase prices, not historical cost.</p>
      {modal && (
        <div
          role="presentation"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget && !busy) setModal("");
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
            className="live-inventory-modal"
            aria-label={modal==="new"?"Create Inventory Item":modal==="prices"?"Edit stock unit prices":"Add item unit conversion"}
            style={{ background: "white", borderRadius: 15, padding: 22, width: "min(520px, 100%)", maxHeight:"90dvh", overflow:"auto" }}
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
            ) : modal === "prices" ? (<>
                <h2>Edit stock unit prices</h2><p className="im-sub">{unitItem?ownerName(unitItem):""}</p>
                <label className="im-field">Purchase price<input style={input} type="number" min="0" step="any" value={buy} onChange={e=>setBuy(e.target.value)}/></label>
                <label className="im-field">Selling price<input style={input} type="number" min="0" step="any" value={sell} onChange={e=>setSell(e.target.value)}/></label>
                <button disabled={busy} onClick={()=>void saveUnitPrice()}>{busy?"Saving…":"Save prices"}</button>
              </>) : (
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
            {error&&<p role="alert" className="live-error">{error}</p>}
            <button disabled={busy} style={{ marginLeft: 10 }} onClick={() => setModal("")}>
              Cancel
            </button>
          </section>
        </div>
      )}
    </div>
  );
}
