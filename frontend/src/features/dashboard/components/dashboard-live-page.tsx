"use client";

import Link from "next/link";
import { ArrowUpRight, X } from "lucide-react";
import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import { backendApi } from "@/lib/supabase/backend-api";

type Item = { inventory_item_id: string; product_id: string | null; product_variant_id: string | null; stock_unit_id: string; current_stock: string; is_active: boolean };
type Product = { product_id: string; name: string | null; category_id: string };
type Variant = { product_variant_id: string; product_id: string; label: string | null };
type Category = { category_id: string; name: string };
type Unit = { unit_id: string; symbol: string };
type Line = { transaction_item_id: string; inventory_item_id: string; quantity: string; unit_id: string; line_total: string | null };
type Transaction = { inventory_transaction_id: string; transaction_type: string; posted_at: string | null; transaction_date: string; reference_number: string | null; total: string | null; balance_due: string | null; items: Line[] };
type Summary = { receivable: string; refund_due: string; supplier_returns: string; gross: string; credits: string; net: string; posted: number };
type Data = { items: Item[]; products: Product[]; variants: Variant[]; categories: Category[]; units: Unit[]; summary: Summary };
const numeric = (value: string | null | undefined) => Number(value ?? 0);
const money = (value: number) => "ETB " + value.toLocaleString("en-US", { maximumFractionDigits: 2 });
const dateKey = (value: Date | string) => new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Addis_Ababa", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(value));
const shift = (date: string, days: number) => { const d = new Date(date + "T12:00:00Z"); d.setUTCDate(d.getUTCDate() + days); return d.toISOString().slice(0, 10); };
const dateLabel = (date: string) => new Date(date + "T12:00:00Z").toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "Africa/Addis_Ababa" });
function Metric({ label, value, note, accent = false }: { label: string; value: string | number; note?: string; accent?: boolean }) { return <div className="dashboard-metric"><span>{label}</span><strong className={accent ? "accent" : ""}>{value}</strong>{note && <small>{note}</small>}</div>; }
async function postedHistory(): Promise<Transaction[] | null> {
  const result: Transaction[] = [];
  // Existing API orders by creation, not posting date; do not silently truncate the chart.
  for (let offset = 0; offset < 1000; offset += 250) {
    const page = await backendApi<Transaction[]>(`/inventory/transactions?status=POSTED&limit=250&offset=${offset}`);
    result.push(...page);
    if (page.length < 250) return [...new Map(result.map(t => [t.inventory_transaction_id, t])).values()];
  }
  return null;
}

export default function DashboardLivePage({ approvals }: { approvals?: ReactNode }) {
  const [data, setData] = useState<Data | null>(null);
  const [history, setHistory] = useState<Transaction[] | null>(null);
  const [loading, setLoading] = useState(true);
  const [historyLoading, setHistoryLoading] = useState(true);
  const [error, setError] = useState("");
  const [historyError, setHistoryError] = useState("");
  const [week, setWeek] = useState<number | null>(null);
  const [item, setItem] = useState<Item | null>(null);
  const today = dateKey(new Date());
  const load = useCallback(async () => {
    setLoading(true); setHistoryLoading(true); setError(""); setHistoryError(""); setData(null); setHistory(null);
    const historyRequest = postedHistory().then(rows => { setHistory(rows); if (!rows) setHistoryError("The transaction history exceeds the dashboard's current reporting limit. See Transactions for the full history."); }).catch(() => setHistoryError("The transaction history could not be loaded.")).finally(() => setHistoryLoading(false));
    try {
      const [items, products, variants, categories, units, summary] = await Promise.all([
        backendApi<Item[]>("/inventory/items?include_inactive=true"),
        backendApi<Product[]>("/products?include_inactive=true"),
        backendApi<Variant[]>("/inventory/variant-labels"),
        backendApi<Category[]>("/categories"),
        backendApi<Unit[]>("/measurement-units"),
        backendApi<Summary>("/inventory/summary"),
      ]);
      setData({ items, products, variants, categories, units, summary });
    } catch (err) { setError(err instanceof Error ? err.message : "Could not load dashboard."); }
    finally { setLoading(false); }
    await historyRequest;
  }, []);
  useEffect(() => { void load(); }, [load]);
  useEffect(() => {
    if (week === null && !item) return;
    function onKey(e: KeyboardEvent) { if (e.key === "Escape") { setWeek(null); setItem(null); } }
    window.addEventListener("keydown", onKey); return () => window.removeEventListener("keydown", onKey);
  }, [week, item]);
  const analytics = useMemo(() => {
    const itemMap = new Map(data?.items.map(i => [i.inventory_item_id, i]));
    const productMap = new Map(data?.products.map(p => [p.product_id, p]));
    const variantMap = new Map(data?.variants.map(v => [v.product_variant_id, v]));
    const categoryMap = new Map(data?.categories.map(c => [c.category_id, c.name]));
    const unitMap = new Map(data?.units.map(u => [u.unit_id, u.symbol]));
    const productFor = (i: Item | undefined) => productMap.get(i?.product_id ?? variantMap.get(i?.product_variant_id ?? "")?.product_id ?? "");
    const itemName = (i: Item | undefined) => { const v = variantMap.get(i?.product_variant_id ?? ""); return (productFor(i)?.name ?? "Inventory item") + (v?.label ? " · " + v.label : i?.product_variant_id ? " · Variant" : ""); };
    const todayRows = (history ?? []).filter(t => dateKey(t.posted_at ?? t.transaction_date) === today);
    const sales = todayRows.filter(t => t.transaction_type === "SALE");
    const returns = todayRows.filter(t => t.transaction_type === "CUSTOMER_RETURN");
    const gross = sales.reduce((a,t) => a + numeric(t.total), 0);
    const credits = returns.reduce((a,t) => a + numeric(t.total), 0);
    const breakdown = new Map<string, number>();
    for (const t of sales) for (const l of t.items) {
      const category = categoryMap.get(productFor(itemMap.get(l.inventory_item_id))?.category_id ?? "") ?? "Uncategorized";
      breakdown.set(category, (breakdown.get(category) ?? 0) + numeric(l.line_total));
    }
    const sorted = [...breakdown].filter(([,v]) => v > 0).sort((a,b) => b[1]-a[1]);
    const categories = sorted.length > 3 ? [...sorted.slice(0,2), ["Other", sorted.slice(2).reduce((a,[,v])=>a+v,0)] as [string,number]] : sorted;
    const colors = ["#2563EB", "#1E293B", "#64748B"]; let prev = 0;
    const total = categories.reduce((a,[,v])=>a+v,0);
    const gradient = total ? "conic-gradient(" + categories.map(([,v],i) => { const start=prev; prev+=100*v/total; return `${colors[i]} ${start}% ${prev}%`; }).join(",") + ")" : "#E2E8F0";
    const weeks = Array.from({length:7}, (_,i) => {
      const start = shift(today, -48+i*7), end = shift(start, 6);
      const rows = (history ?? []).filter(t => {const date=dateKey(t.posted_at??t.transaction_date); return date>=start&&date<=end;});
      const added = rows.filter(t=>t.transaction_type==="RECEIPT"), sold=rows.filter(t=>t.transaction_type==="SALE");
      return {start,end,added,sold,addedValue:added.reduce((a,t)=>a+numeric(t.total),0),soldValue:sold.reduce((a,t)=>a+numeric(t.total),0)};
    });
    const max=Math.max(1,...weeks.flatMap(w=>[w.addedValue,w.soldValue])); const magnitude=10**Math.floor(Math.log10(max)); const scale=Math.ceil(max/magnitude)*magnitude;
    const active=data?.items.filter(i=>i.is_active)??[];
    const out=active.filter(i=>numeric(i.current_stock)===0);
    return { itemName, unitMap, itemMap, sales, gross, credits, categories, total, gradient, weeks, scale, active, out, inStock:active.filter(i=>numeric(i.current_stock)>0).length, inactive:data?.items.filter(i=>!i.is_active).length??0 };
  },[data,history,today]);
  const known = !historyLoading && history !== null;
  return <div className="dashboard-page live-dashboard">
    <header className="dashboard-page-heading"><div><h1>Dashboard</h1><p>Your business at a glance · {dateLabel(today)} {today.slice(0,4)}</p></div><div className="dashboard-header-actions">{approvals}<button className="hawinet-button" onClick={()=>void load()} disabled={loading||historyLoading}>Refresh</button></div></header>
    {error && <p role="alert" className="live-error">{error}</p>}
    {historyError && <p role="alert" className="live-error">{historyError}</p>}
    {loading && <p role="status" className="live-progress">Loading live dashboard…</p>}
    <section className="dashboard-top-grid">
      <div className="dashboard-sales-column"><h2>Daily Sales</h2><div className="dashboard-sales-grid">
        <Metric label="Daily Revenue" value={known?money(analytics.gross-analytics.credits):"—"} note="Net Sales"/>
        <Metric label="Customer Returns" value={known?money(analytics.credits):"—"} note="Posted credits today"/>
        <Metric label="Total Orders" value={known?analytics.sales.length:"—"} note="Posted sales today"/>
        <div className="dashboard-category-card"><span>Sales by Category</span><div className="dashboard-donut" role="img" aria-label={known&&analytics.total?analytics.categories.map(([n,v])=>n+" "+Math.round(v/analytics.total*100)+"%").join(", "):"No sales breakdown available"} style={{background:known?analytics.gradient:"#E2E8F0"}}/><small>{known?(analytics.total?analytics.categories.map(([n,v])=>n+" "+Math.round(v/analytics.total*100)+"%").join(" · "):"No posted sales today"):"Not available"}</small></div>
      </div><div className="dashboard-unpaid"><span>Unpaid Sales</span><strong>{data?money(numeric(data.summary.receivable)):"—"}</strong><small>Outstanding sales balances · All dates</small></div></div>
      <div className="dashboard-chart-column"><h2>Weekly Stock Movement</h2><div className="dashboard-chart-card"><b>Posted stock value · ETB</b><p>Cobalt: Added Stock Value · Charcoal: Sold Stock Value</p><div className="dashboard-chart-scale">{[0,1/3,2/3,1].map((v,i)=><span key={i}>{known?(analytics.scale*v).toLocaleString("en-US",{maximumFractionDigits:0})+(i===3?" ETB":""):"—"}</span>)}</div><div className="dashboard-bars">{analytics.weeks.map((w,i)=><button className="dashboard-bar-pair" key={w.start} disabled={!known} onClick={()=>setWeek(i)} aria-label={`Open W${i+1} details, ${dateLabel(w.start)} to ${dateLabel(w.end)}`}><span className="dashboard-bar blue" style={{height:known?w.addedValue/analytics.scale*170:0}}/><span className="dashboard-bar dark" style={{height:known?w.soldValue/analytics.scale*170:0}}/><small>W{i+1}</small></button>)}</div><small className="dashboard-chart-foot">W1–W7: {dateLabel(analytics.weeks[0].start)}–{dateLabel(today)} · Select a week for details.</small></div></div>
    </section>
    <section className="dashboard-inventory-section"><h2>Inventory Overview</h2><div className="dashboard-overview-grid">
      <Metric label="Inventory Items" value={data?data.items.length:"—"}/><Metric label="In-Stock Items" value={data?analytics.inStock:"—"}/><Metric label="Inactive Items" value={data?analytics.inactive:"—"}/><Metric label="Out-of-Stock Items" value={data?analytics.out.length:"—"} accent/>
    </div></section>
    <section className="dashboard-attention-card"><div className="dashboard-panel-heading"><div><h2>Stock Requiring Attention</h2><p>Active items with no remaining stock.</p></div><Link href="/inventory">View All Inventory <ArrowUpRight size={14}/></Link></div><div className="dashboard-attention-list">{data&&!analytics.out.length&&<p className="live-progress">No active out-of-stock items.</p>}{analytics.out.map(i=><button key={i.inventory_item_id} className="dashboard-attention-row" onClick={()=>setItem(i)}><b>{analytics.itemName(i)}</b><span>{i.current_stock} {analytics.unitMap.get(i.stock_unit_id)??""}</span><em className="out">Out of stock</em></button>)}</div></section>
    <p className="dashboard-footnote">Posted transactions only · Recorded receipt and sale values · Refunds and supplier returns: <Link href="/reports">View reports</Link>.</p>
    {week!==null&&<div className="dashboard-modal-backdrop" onMouseDown={e=>{if(e.target===e.currentTarget)setWeek(null)}}><section className="dashboard-modal" role="dialog" aria-modal="true" aria-label="Weekly stock movement"><div className="dashboard-modal-heading"><div><small>WEEKLY STOCK MOVEMENT</small><h2>W{week+1} · {dateLabel(analytics.weeks[week].start)}–{dateLabel(analytics.weeks[week].end)}</h2></div><button onClick={()=>setWeek(null)} aria-label="Close"><X size={18}/></button></div>{([["Stock Additions","addedValue","added"],["Stock Sales","soldValue","sold"]] as const).map(([label,value,list])=><div key={label} className="dashboard-modal-line"><span>{label}</span><strong>{money(analytics.weeks[week][value])}</strong>{analytics.weeks[week][list].length===0?<p>No posted transactions.</p>:analytics.weeks[week][list].flatMap(t=>t.items.map(l=><p key={l.transaction_item_id}>{t.reference_number??dateLabel(dateKey(t.posted_at??t.transaction_date))} · {analytics.itemName(analytics.itemMap.get(l.inventory_item_id))} · {l.quantity} {analytics.unitMap.get(l.unit_id)??""} · {l.line_total===null?"Unpriced":money(numeric(l.line_total))}</p>))}</div>)}<p className="dashboard-modal-note">Posted receipts and sales; returns and manual adjustments excluded.</p><button className="dashboard-modal-close" onClick={()=>setWeek(null)}>Close</button></section></div>}
    {item&&<div className="dashboard-modal-backdrop" onMouseDown={e=>{if(e.target===e.currentTarget)setItem(null)}}><section className="dashboard-modal" role="dialog" aria-modal="true" aria-label="Inventory item"><div className="dashboard-modal-heading"><div><small>INVENTORY ITEM</small><h2>{analytics.itemName(item)}</h2></div><button onClick={()=>setItem(null)} aria-label="Close"><X size={18}/></button></div><div className="dashboard-item-detail"><span>Available stock</span><strong>{item.current_stock} {analytics.unitMap.get(item.stock_unit_id)??""}</strong></div><p className="dashboard-modal-note">Status: Out of stock</p><button className="dashboard-modal-close" onClick={()=>setItem(null)}>Close</button></section></div>}
  </div>;
}
