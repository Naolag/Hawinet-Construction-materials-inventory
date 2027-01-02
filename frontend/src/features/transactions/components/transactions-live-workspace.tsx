"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { PackagePlus, ShoppingCart, Undo2, Truck, TrendingUp, TrendingDown } from "lucide-react";
import { backendApi, submitOnce } from "@/lib/supabase/backend-api";

type TxType = "RECEIPT" | "SALE" | "CUSTOMER_RETURN" | "SUPPLIER_RETURN" | "ADJUSTMENT_IN" | "ADJUSTMENT_OUT";
type TxLine = {
  stock_quantity: string;
  returnable_stock: string | null;
  transaction_item_id: string;
  inventory_item_id: string;
  unit_id: string;
  quantity: string;
  unit_price: string | null;
  original_transaction_item_id: string | null;
};
type Payment = {
  recorded_by: string | null;
  payment_id: string;
  amount: string;
  payment_method: string | null;
  payment_date: string;
};
type Transaction = {
  created_by: string | null;
  posted_by: string | null;
  posted_at: string | null;
  cancelled_by: string | null;
  cancelled_at: string | null;
  reverses_id: string | null;
  reversed_by_id: string | null;
  inventory_transaction_id: string;
  transaction_type: TxType;
  transaction_date: string;
  reference_number: string | null;
  notes: string | null;
  status: "DRAFT" | "POSTED" | "VOID";
  items: TxLine[];
  payments: Payment[];
  total: string | null;
  paid_total: string;
  credit_total: string;
  refund_due: string;
  balance_due: string | null;
};
type Product = { product_id: string; name: string | null };
type Variant = {
  product_variant_id: string;
  product_id: string;
  label: string | null;
};
type Unit = { unit_id: string; name: string; symbol: string };
type ItemUnit = {
  inventory_item_unit_id: string;
  unit_id: string;
  can_purchase: boolean;
  can_sell: boolean;
  is_active: boolean;
  selling_price: string | null;
};
type InventoryItem = {
  stock_unit_id: string;
  inventory_item_id: string;
  product_id: string | null;
  product_variant_id: string | null;
  is_active: boolean;
  current_stock: string;
  units: ItemUnit[];
};
type LineForm = {
  inventory_item_id: string;
  unit_id: string;
  quantity: string;
  unit_price: string;
  original_transaction_item_id: string;
};
const types: Array<{ value: TxType; label: string }> = [
  { value: "RECEIPT", label: "Stock receipt" },
  { value: "SALE", label: "Sale" },
  { value: "CUSTOMER_RETURN", label: "Customer return" },
  { value: "SUPPLIER_RETURN", label: "Supplier return" },
  { value: "ADJUSTMENT_IN", label: "Stock increase" },
  { value: "ADJUSTMENT_OUT", label: "Stock decrease" },
];
const field: React.CSSProperties = {
  display: "block",
  width: "100%",
  boxSizing: "border-box",
  padding: "9px 11px",
  border: "1px solid #cbd5e1",
  borderRadius: 8,
  marginTop: 6,
  font: "inherit",
};

type SalesItem = InventoryItem &
  Product & {
    label: string | null;
    stock_name: string;
    stock_symbol: string;
    units: (ItemUnit & Unit)[];
  };
type Totals = {
  net: string;
  gross: string;
  credits: string;
  receivable: string;
  refund_due: string;
};
const money = new Intl.NumberFormat("en-ET", {
  minimumFractionDigits: 2,
  maximumFractionDigits: 6,
});
export default function TransactionsLiveWorkspace({ worker = false }: { worker?: boolean }) {
  const base = worker ? "/sales" : "/inventory";
  const [totals, setTotals] = useState<Totals | null>(null);
  const choices = worker ? types.filter((t) => t.value === "SALE" || t.value === "CUSTOMER_RETURN") : types;
  const [rows, setRows] = useState<Transaction[]>([]);
  const [items, setItems] = useState<InventoryItem[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [variants, setVariants] = useState<Variant[]>([]);
  const [units, setUnits] = useState<Unit[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [query, setQuery] = useState("");
  const [group, setGroup] = useState("All Transactions");
  const [statusFilter, setStatusFilter] = useState("");
  const [dateFilter, setDateFilter] = useState("");
  const [page, setPage] = useState(1);
  const [showTypePicker, setShowTypePicker] = useState(false);
  const [type, setType] = useState<TxType>(worker ? "SALE" : "RECEIPT");
  const [reference, setReference] = useState("");
  const [notes, setNotes] = useState("");
  const [lines, setLines] = useState<LineForm[]>([
    {
      inventory_item_id: "",
      unit_id: "",
      quantity: "",
      unit_price: "",
      original_transaction_item_id: "",
    },
  ]);
  const [payment, setPayment] = useState("");
  const [paymentMethod, setPaymentMethod] = useState("Cash");
  const [details, setDetails] = useState<Transaction | null>(null);
  const [reason, setReason] = useState("");
  const [editing, setEditing] = useState("");
  const isReturn = type === "CUSTOMER_RETURN" || type === "SUPPLIER_RETURN";
  const [draftOpen, setDraftOpen] = useState(false);

  async function history(base: string) {
    const documents: Transaction[] = [];
    for (let offset = 0; ; offset += 100) {
      const batch = await backendApi<Transaction[]>(base + "/transactions?limit=100&offset=" + offset);
      documents.push(...batch);
      if (batch.length < 100)
        return Array.from(new Map(documents.map((row) => [row.inventory_transaction_id, row])).values());
    }
  }
  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      if (worker) {
        const [documents, catalog, summary] = await Promise.all([
          history(base),
          backendApi<SalesItem[]>("/sales/catalog"),
          backendApi<Totals>("/sales/summary"),
        ]);
        setRows(documents);
        setItems(catalog);
        setProducts(catalog);
        setTotals(summary);
        setUnits(
          catalog.flatMap((item) => [
            {
              unit_id: item.stock_unit_id,
              name: item.stock_name,
              symbol: item.stock_symbol,
            },
            ...item.units,
          ]),
        );
        setVariants(
          catalog.flatMap((item) =>
            item.product_variant_id
              ? [
                  {
                    product_variant_id: item.product_variant_id,
                    product_id: item.product_id,
                    label: item.label,
                  },
                ]
              : [],
          ),
        );
        return;
      }
      const [txRows, inventoryRows, productRows, unitRows] = await Promise.all([
        history(base),
        backendApi<InventoryItem[]>("/inventory/items"),
        backendApi<Product[]>("/products"),
        backendApi<Unit[]>("/measurement-units"),
      ]);
      const variantRows = await backendApi<Variant[]>("/inventory/variant-labels");
      setRows(txRows);
      setItems(inventoryRows);
      setProducts(productRows);
      setUnits(unitRows);
      setVariants(variantRows);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load transaction data.");
    } finally {
      setLoading(false);
    }
  }, [worker, base]);
  useEffect(() => {
    void load();
  }, [load]);

  const productById = useMemo(
    () => new Map(products.map((product) => [product.product_id, product.name ?? "Product"])),
    [products],
  );
  const unitById = useMemo(
    () => new Map(units.map((unit) => [unit.unit_id, `${unit.name} (${unit.symbol})`])),
    [units],
  );
  const itemName = (item: InventoryItem) => {
    const productId =
      item.product_id ??
      variants.find((variant) => variant.product_variant_id === item.product_variant_id)?.product_id;
    return `${productById.get(productId ?? "") ?? "Product"}${item.product_variant_id ? ` · ${variants.find((v) => v.product_variant_id === item.product_variant_id)?.label ?? item.product_variant_id.slice(0, 8)}` : ""}`;
  };
  const incomplete = (item: InventoryItem) =>
    !!item.product_variant_id &&
    !variants.find((v) => v.product_variant_id === item.product_variant_id)?.label;
  const origins = rows.filter(
    (row) =>
      row.status === "POSTED" &&
      ((type === "CUSTOMER_RETURN" && row.transaction_type === "SALE") ||
        (type === "SUPPLIER_RETURN" && row.transaction_type === "RECEIPT")),
  );
  const groups: Record<TxType,string> = {RECEIPT:"Stock Intake",SALE:"Sales",CUSTOMER_RETURN:"Returns",SUPPLIER_RETURN:"Returns",ADJUSTMENT_IN:"Adjustments",ADJUSTMENT_OUT:"Adjustments"};
  const groupNames=["All Transactions","Stock Intake","Sales","Returns","Adjustments"];
  const monthKey=(value:Date|string)=>new Intl.DateTimeFormat("en-CA",{timeZone:"Africa/Addis_Ababa",year:"numeric",month:"2-digit"}).format(new Date(value));
  const filtered = rows.filter(row=>
    `${row.inventory_transaction_id} ${row.reference_number??""} ${types.find(t=>t.value===row.transaction_type)?.label} ${row.items.map(l=>{const item=items.find(i=>i.inventory_item_id===l.inventory_item_id);return item?itemName(item):"";}).join(" ")}`.toLowerCase().includes(query.toLowerCase()) &&
    (worker||((group==="All Transactions"||groups[row.transaction_type]===group)&&(!statusFilter||row.status===statusFilter)&&(!dateFilter||monthKey(row.transaction_date)===monthKey(new Date()))))
  );
  const pageSize=7,pageCount=Math.max(1,Math.ceil(filtered.length/pageSize)),currentPage=Math.min(page,pageCount);
  const visible=worker?filtered:filtered.slice((currentPage-1)*pageSize,currentPage*pageSize);
  const chooserIcons={RECEIPT:PackagePlus,SALE:ShoppingCart,CUSTOMER_RETURN:Undo2,SUPPLIER_RETURN:Truck,ADJUSTMENT_IN:TrendingUp,ADJUSTMENT_OUT:TrendingDown};
  const descriptions={RECEIPT:"Record materials received from a supplier.",SALE:"Record products sold to a customer.",CUSTOMER_RETURN:"Record products returned by a customer.",SUPPLIER_RETURN:"Record products returned to a supplier.",ADJUSTMENT_IN:"Correct stock with an authorized increase.",ADJUSTMENT_OUT:"Correct stock with an authorized decrease."};


  function updateLine(index: number, patch: Partial<LineForm>) {
    setLines((current) => current.map((line, idx) => (idx === index ? { ...line, ...patch } : line)));
  }
  function editDraft(row: Transaction) {
    setEditing(row.inventory_transaction_id);
    setType(row.transaction_type);
    setReference(row.reference_number ?? "");
    setNotes(row.notes ?? "");
    setLines(
      row.items.map((line) => ({
        inventory_item_id: line.inventory_item_id,
        unit_id: line.unit_id,
        quantity: line.quantity,
        unit_price: line.unit_price ?? "",
        original_transaction_item_id: line.original_transaction_item_id ?? "",
      })),
    );
    setPayment("");
    setError("");
    setDraftOpen(true);
  }
  async function cancelDraft(id: string) {
    if (!window.confirm("Cancel this draft? No stock will move.")) return;
    setBusy(true);
    try {
      await backendApi(base + "/transactions/" + id, { method: "DELETE" });
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not cancel draft.");
    } finally {
      setBusy(false);
    }
  }
  function openNew() {
    setEditing("");
    setType(worker ? "SALE" : "RECEIPT");
    setReference("");
    setNotes("");
    setPayment("");
    setLines([
      {
        inventory_item_id: "",
        unit_id: "",
        quantity: "",
        unit_price: "",
        original_transaction_item_id: "",
      },
    ]);
    setError("");
    setDraftOpen(true);
  }
  async function create(post: boolean) {
    if (type.startsWith("ADJUSTMENT_") && !notes.trim()) {
      setError("Explain the adjustment in Notes.");
      return;
    }
    if (!post && type === "SALE" && Number(payment) > 0) {
      setError("Remove the payment to save a draft, or post the sale with payment.");
      return;
    }
    if (
      !lines.length ||
      lines.some(
        (line) =>
          !line.inventory_item_id ||
          !line.unit_id ||
          !line.quantity ||
          Number(line.quantity) <= 0 ||
          ((type === "CUSTOMER_RETURN" || type === "SUPPLIER_RETURN") && !line.original_transaction_item_id),
      )
    ) {
      setError("Complete each item line. Return lines also need an original posted item.");
      return;
    }
    setBusy(true);
    setError("");
    try {
      const body = {
        reference_number: reference.trim() || null,
        notes: notes.trim() || null,
        items: lines.map((line) => ({
          inventory_item_id: line.inventory_item_id,
          unit_id: line.unit_id,
          quantity: line.quantity,
          unit_price: isReturn ? null : line.unit_price || null,
          original_transaction_item_id: isReturn ? line.original_transaction_item_id : null,
        })),
      };
      if (editing) {
        await backendApi(base + "/transactions/" + editing, {
          method: "PATCH",
          body: JSON.stringify(body),
        });
      } else {
        await submitOnce(base + "/submit", {
          ...body,
          transaction_type: type,
          post,
          initial_payment:
            post && type === "SALE" && payment && Number(payment) !== 0
              ? { amount: payment, payment_method: paymentMethod }
              : null,
        });
      }
      setDraftOpen(false);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save transaction.");
    } finally {
      setBusy(false);
    }
  }
  async function postDraft(id: string) {
    setBusy(true);
    setError("");
    try {
      await backendApi(`${base}/transactions/${id}/post`, { method: "POST" });
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not post transaction.");
    } finally {
      setBusy(false);
    }
  }
  async function reverse(row: Transaction) {
    if (!reason.trim() || busy) return;
    if (
      !window.confirm(
        "Post a full correction for " +
          (row.reference_number || row.inventory_transaction_id) +
          "? This changes stock. No money will be transferred.",
      )
    )
      return;
    setBusy(true);
    setError("");
    try {
      await submitOnce(base + "/transactions/" + row.inventory_transaction_id + "/reverse", {
        reason: reason.trim(),
      });
      setDetails(null);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not post correction.");
    } finally {
      setBusy(false);
    }
  }
  async function addPayment(row: Transaction) {
    const balance = Number(row.balance_due ?? 0);
    const amount = window.prompt(`Payment amount (balance due: ${balance.toFixed(2)})`);
    if (amount === null) return;
    if (!Number.isFinite(Number(amount)) || Number(amount) <= 0 || Number(amount) > balance) {
      setError("Enter an amount within the outstanding balance.");
      return;
    }
    const method = window.prompt("Payment method", "Cash");
    if (method === null) return;
    setBusy(true);
    setError("");
    try {
      await submitOnce(`${base}/transactions/${row.inventory_transaction_id}/payments`, {
        amount: amount.trim(),
        payment_method: method,
      });
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not add payment.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className={worker?undefined:"demo-live-workspace transaction-live-workspace"} style={{ maxWidth: 1200, margin: "0 auto", color: "#1e293b" }}>
      {!worker&&showTypePicker?<section className="live-type-chooser"><h2>New Transaction</h2><p>Choose the type of transaction you want to record.</p><div className="live-chooser-grid">{types.map(t=>{const Icon=chooserIcons[t.value];return <button key={t.value} onClick={()=>{setShowTypePicker(false);openNew();setType(t.value);}}><Icon size={22}/><span><strong>{t.label}</strong><small>{descriptions[t.value]}</small></span></button>;})}</div><div className="live-chooser-foot"><button onClick={()=>setShowTypePicker(false)}>Cancel</button></div></section>:<header
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          gap: 12,
          flexWrap: "wrap",
          marginBottom: 18,
        }}
      >
        <div>
          <h1 style={{ margin: 0, fontSize: 28, fontWeight: 500 }}>{worker ? "Sales" : "Transactions"}</h1>
          <p style={{ color: "#64748b" }}>
            {worker
              ? "Record sales, collect payments and process customer returns."
              : "Open a document to review its history or correct a posting."}
          </p>
        </div>
        <div className="sales-actions">
          {worker && (
            <button disabled={loading || busy} onClick={() => void load()}>
              Refresh
            </button>
          )}
          {worker && (
            <button
              disabled={loading || busy}
              onClick={() => {
                openNew();
                setType("CUSTOMER_RETURN");
              }}
            >
              Customer return
            </button>
          )}
          <button className={worker ? "new-sale" : "live-primary"} onClick={worker?openNew:()=>setShowTypePicker(true)}>
            {worker ? "New sale" : "＋ New Transaction"}
          </button>
        </div>
      </header>}
      {!worker&&<section className="live-transaction-summary">{[
        ["All Transactions",rows.length,"All recorded transactions"],
        ["Receipt Transactions",rows.filter(r=>r.status==="POSTED"&&["RECEIPT","CUSTOMER_RETURN","ADJUSTMENT_IN"].includes(r.transaction_type)).length,"Receipts, customer returns & increases"],
        ["Issue Transactions",rows.filter(r=>r.status==="POSTED"&&["SALE","SUPPLIER_RETURN","ADJUSTMENT_OUT"].includes(r.transaction_type)).length,"Sales, supplier returns & decreases"],
        ["Drafts",rows.filter(r=>r.status==="DRAFT").length,"Awaiting posting"],
      ].map(([label,value,note])=><article key={String(label)}><span>{label}</span><strong>{loading?"—":value}</strong><small>{note}</small></article>)}</section>}
      {worker && totals && (
        <section className="sales-totals" aria-label="All posted sales">
          {(
            [
              ["Gross sales", "gross"],
              ["Customer returns", "credits"],
              ["Net sales", "net"],
              ["Balance due", "receivable"],
              ["Refunds before settlement", "refund_due"],
            ] as const
          ).map(([label, key]) => (
            <article key={key}>
              <span>{label}</span>
              <strong>ETB {money.format(Number(totals[key]))}</strong>
            </article>
          ))}
        </section>
      )}
      {error && (
        <p role="alert" style={{ color: "#991b1b", background: "#fef2f2", padding: 12 }}>
          {error}
        </p>
      )}
      {!worker && items.some(incomplete) && (
        <p role="status">
          Some variants need attributes. Complete them in <a href="/products">Products</a> and check their
          stock units before trading.
        </p>
      )}
      {worker&&<input
        style={{ ...field, maxWidth: 420, margin: "0 0 14px" }}
        placeholder={worker ? "Search sales and returns" : "Search transactions"}
        value={query}
        onChange={(event) => setQuery(event.target.value)}
      />}
      <section
        style={{
          border: "1px solid #e2e8f0",
          borderRadius: 12,
          background: "white",
          overflow: "auto",
        }}
      >
        {!worker&&<><nav className="live-transaction-tabs" aria-label="Transaction groups">{groupNames.map(g=><button key={g} aria-current={group===g?"page":undefined} onClick={()=>{setGroup(g);setPage(1);}}>{g}</button>)}</nav><div className="live-table-filters"><input aria-label="Search transactions" placeholder="Search ID, product or reference…" value={query} onChange={e=>{setQuery(e.target.value);setPage(1);}}/><select aria-label="Date filter" value={dateFilter} onChange={e=>{setDateFilter(e.target.value);setPage(1);}}><option value="">All dates</option><option value="month">This month</option></select><select aria-label="Status filter" value={statusFilter} onChange={e=>{setStatusFilter(e.target.value);setPage(1);}}><option value="">All statuses</option><option value="DRAFT">Draft</option><option value="POSTED">Posted</option><option value="VOID">Cancelled</option></select><button onClick={()=>{setQuery("");setGroup("All Transactions");setDateFilter("");setStatusFilter("");setPage(1);}}>Clear</button></div></>}
        {loading ? (
          <p style={{ padding: 18 }}>Loading transactions…</p>
        ) : (
          <table style={{ width: "100%", minWidth: 850, borderCollapse: "collapse" }}>
            <thead>
              <tr>
                {["Date", "Type", "Reference", "Items", "Total", "Paid", "Balance", "Status", "Actions"].map(
                  (label) => (
                    <th
                      key={label}
                      style={{
                        padding: 12,
                        textAlign: "left",
                        borderBottom: "1px solid #e2e8f0",
                      }}
                    >
                      {label}
                    </th>
                  ),
                )}
              </tr>
            </thead>
            <tbody>
              {!filtered.length && (
                <tr>
                  <td colSpan={9} className="sales-empty">
                    {worker?(query?"No matching sales or returns.":"No sales yet. Select New sale to get started."):(rows.length?"No transactions match these filters.":"No transactions yet. Select New Transaction to get started.")}
                  </td>
                </tr>
              )}
              {visible.map((row) => (
                <tr key={row.inventory_transaction_id}>
                  <td style={{ padding: 12, borderBottom: "1px solid #f1f5f9" }}>
                    {new Date(row.transaction_date).toLocaleDateString(undefined, {
                      timeZone: "Africa/Addis_Ababa",
                    })}
                  </td>
                  <td style={{ padding: 12, borderBottom: "1px solid #f1f5f9" }}>
                    {types.find((item) => item.value === row.transaction_type)?.label}
                  </td>
                  <td style={{ padding: 12, borderBottom: "1px solid #f1f5f9" }}>
                    {row.reference_number ?? row.inventory_transaction_id.slice(0, 8)}
                  </td>
                  <td style={{ padding: 12, borderBottom: "1px solid #f1f5f9" }}>{row.items.length}</td>
                  <td style={{ padding: 12, borderBottom: "1px solid #f1f5f9" }}>
                    {row.total ?? "—"}
                    {Number(row.credit_total) > 0 && <small> · Credit {row.credit_total}</small>}
                  </td>
                  <td style={{ padding: 12, borderBottom: "1px solid #f1f5f9" }}>{row.paid_total}</td>
                  <td style={{ padding: 12, borderBottom: "1px solid #f1f5f9" }}>
                    {Number(row.refund_due) > 0 ? `Refund due ${row.refund_due}` : (row.balance_due ?? "—")}
                  </td>
                  <td style={{ padding: 12, borderBottom: "1px solid #f1f5f9" }}>
                    <span className={worker?undefined:"live-pill "+(row.status==="POSTED"?"blue":"")}>{row.status === "VOID" ? "Cancelled" : row.status}</span>
                  </td>
                  <td
                    style={{
                      padding: 12,
                      borderBottom: "1px solid #f1f5f9",
                      whiteSpace: "nowrap",
                    }}
                  >
                    <button
                      disabled={busy}
                      onClick={() => {
                        setError("");
                        setReason("");
                        setDetails(row);
                      }}
                    >
                      Details
                    </button>
                    {row.status === "DRAFT" && (
                      <>
                        <button disabled={busy} onClick={() => editDraft(row)}>
                          Edit
                        </button>
                        <button
                          disabled={busy}
                          onClick={() => void cancelDraft(row.inventory_transaction_id)}
                        >
                          Cancel draft
                        </button>
                        <button disabled={busy} onClick={() => void postDraft(row.inventory_transaction_id)}>
                          Post
                        </button>
                      </>
                    )}
                    {row.status === "POSTED" &&
                      row.transaction_type === "SALE" &&
                      Number(row.balance_due) > 0 && (
                        <button disabled={busy} onClick={() => void addPayment(row)}>
                          Add payment
                        </button>
                      )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        {!worker&&<footer className="live-pagination"><span>{filtered.length?`Showing ${(currentPage-1)*pageSize+1}–${Math.min(currentPage*pageSize,filtered.length)} of ${filtered.length} transactions`:"0 transactions"}</span><div><button disabled={currentPage===1} onClick={()=>setPage(p=>p-1)}>Previous</button><span>{currentPage} / {pageCount}</span><button disabled={currentPage===pageCount} onClick={()=>setPage(p=>p+1)}>Next</button></div></footer>}
      </section>
      <p style={{ color: "#64748b", fontSize: 12 }}>
        Refunds and supplier settlements are handled outside Hawinet. Balances exclude those external
        payments.
      </p>
      {details && (
        <div
          style={{
            position: "fixed",
            inset: 0,
            display: "grid",
            placeItems: "center",
            background: "#0f172a66",
            padding: 14,
            zIndex: 1000,
          }}
        >
          <section
            role="dialog"
            aria-label="Document details"
            aria-modal="true"
            style={{
              width: "min(680px,100%)",
              maxHeight: "90vh",
              overflow: "auto",
              background: "white",
              padding: 22,
              borderRadius: 12,
              overflowWrap: "anywhere",
            }}
          >
            <header
              style={{
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
              }}
            >
              <h2>
                {types.find((t) => t.value === details.transaction_type)?.label} ·{" "}
                {details.reference_number || details.inventory_transaction_id.slice(0, 8)}
              </h2>
              <button disabled={busy} onClick={() => setDetails(null)}>
                Close
              </button>
            </header>
            <small>{details.inventory_transaction_id}</small>
            {details.reverses_id && <p>Corrects {details.reverses_id}</p>}
            {details.reversed_by_id && <p>Reversed by {details.reversed_by_id}</p>}
            {details.notes && <p>{details.notes}</p>}
            <h3>Items</h3>
            {details.items.map((line) => {
              const item = items.find((i) => i.inventory_item_id === line.inventory_item_id);
              return (
                <p key={line.transaction_item_id}>
                  {item ? itemName(item) : line.inventory_item_id} · {line.quantity}{" "}
                  {unitById.get(line.unit_id) ?? line.unit_id}
                  {line.unit_price !== null ? " × ETB " + line.unit_price : ""}
                </p>
              );
            })}
            <h3>History</h3>
            <p>
              Created {new Date(details.transaction_date).toLocaleString()} ·{" "}
              {details.created_by ?? "Legacy record"}
            </p>
            {details.posted_at && (
              <p>
                Posted {new Date(details.posted_at).toLocaleString()} · {details.posted_by ?? "Legacy record"}
              </p>
            )}
            {details.cancelled_at && (
              <p>
                Cancelled {new Date(details.cancelled_at).toLocaleString()} · {details.cancelled_by}
              </p>
            )}
            {details.payments.map((payment) => (
              <p key={payment.payment_id}>
                Paid ETB {payment.amount} · {payment.payment_method} ·{" "}
                {new Date(payment.payment_date).toLocaleString()} · {payment.recorded_by ?? "Legacy record"}
              </p>
            ))}
            {details.status === "POSTED" &&
              !details.reverses_id &&
              !details.reversed_by_id &&
              !details.transaction_type.endsWith("_RETURN") &&
              details.items.every(
                (l) => l.returnable_stock === null || l.returnable_stock === l.stock_quantity,
              ) && (
                <div
                  style={{
                    borderTop: "1px solid #cbd5e1",
                    marginTop: 16,
                    paddingTop: 12,
                  }}
                >
                  <h3>Reverse full document</h3>
                  <p>
                    Posts the opposite stock movement and keeps the original. Any refund must be handled
                    separately.
                  </p>
                  <label>
                    Reason for correction
                    <input
                      style={field}
                      maxLength={500}
                      value={reason}
                      onChange={(e) => setReason(e.target.value)}
                    />
                  </label>
                  <button
                    style={{ marginTop: 12 }}
                    disabled={busy || !reason.trim()}
                    onClick={() => void reverse(details)}
                  >
                    Post correction
                  </button>
                </div>
              )}
            {error && (
              <p role="alert" style={{ color: "#991b1b" }}>
                {error}
              </p>
            )}
          </section>
        </div>
      )}
      {draftOpen && (
        <div
          role="presentation"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) setDraftOpen(false);
          }}
          style={{
            position: "fixed",
            inset: 0,
            zIndex: 1000,
            background: "#0f172a66",
            display: "grid",
            placeItems: "center",
            padding: 14,
          }}
        >
          <section
            role="dialog"
            aria-modal="true"
            style={{
              width: "min(850px, 100%)",
              maxHeight: "92vh",
              overflow: "auto",
              background: "white",
              borderRadius: 12,
              padding: 20,
            }}
          >
            <h2>
              {editing
                ? "Edit draft"
                : worker
                  ? isReturn
                    ? "Customer return"
                    : "New sale"
                  : "New transaction"}
            </h2>
            {error && <p role="alert">{error}</p>}
            <label>
              Type
              <select
                disabled={!!editing}
                style={field}
                value={type}
                onChange={(event) => {
                  setType(event.target.value as TxType);
                  setLines([
                    {
                      inventory_item_id: "",
                      unit_id: "",
                      quantity: "",
                      unit_price: "",
                      original_transaction_item_id: "",
                    },
                  ]);
                  setPayment("");
                }}
              >
                {choices.map((entry) => (
                  <option key={entry.value} value={entry.value}>
                    {entry.label}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Reference number
              <input style={field} value={reference} onChange={(event) => setReference(event.target.value)} />
            </label>
            <label>
              Notes
              <textarea style={field} value={notes} onChange={(event) => setNotes(event.target.value)} />
            </label>
            {lines.map((line, index) => {
              const inventoryItem = items.find((item) => item.inventory_item_id === line.inventory_item_id);
              const validUnits =
                inventoryItem?.units.filter(
                  (unit) =>
                    unit.is_active &&
                    (type.startsWith("ADJUSTMENT_") ||
                      (type === "RECEIPT" || type === "SUPPLIER_RETURN" ? unit.can_purchase : unit.can_sell)),
                ) ?? [];
              const originLines = origins
                .flatMap((origin) => origin.items.map((original) => ({ original, origin })))
                .filter(
                  ({ original }) =>
                    original.inventory_item_id === line.inventory_item_id &&
                    Number(original.returnable_stock) > 0,
                );
              return (
                <fieldset
                  key={index}
                  style={{
                    border: "1px solid #e2e8f0",
                    borderRadius: 10,
                    padding: 12,
                    marginTop: 14,
                  }}
                >
                  <legend>Item {index + 1}</legend>
                  <label>
                    Inventory item
                    <select
                      style={field}
                      value={line.inventory_item_id}
                      onChange={(event) =>
                        updateLine(index, {
                          inventory_item_id: event.target.value,
                          unit_id: "",
                          unit_price: "",
                          original_transaction_item_id: "",
                        })
                      }
                    >
                      <option value="">Choose inventory item</option>
                      {items
                        .filter((item) => item.is_active)
                        .map((item) => (
                          <option
                            disabled={incomplete(item)}
                            key={item.inventory_item_id}
                            value={item.inventory_item_id}
                          >
                            {itemName(item)} · stock {item.current_stock}
                            {worker ? " " + (unitById.get(item.stock_unit_id) ?? "") : ""}
                          </option>
                        ))}
                    </select>
                  </label>
                  <label>
                    Unit
                    <select
                      style={field}
                      value={line.unit_id}
                      onChange={(event) =>
                        updateLine(index, {
                          unit_id: event.target.value,
                          ...(worker
                            ? {
                                unit_price:
                                  validUnits.find((u) => u.unit_id === event.target.value)?.selling_price ??
                                  "",
                              }
                            : {}),
                        })
                      }
                    >
                      <option value="">Choose configured unit</option>
                      {validUnits.map((unit) => (
                        <option key={unit.unit_id} value={unit.unit_id}>
                          {unitById.get(unit.unit_id) ?? unit.unit_id}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label>
                    Quantity
                    <input
                      style={field}
                      type="number"
                      min="0.000001"
                      step="any"
                      value={line.quantity}
                      onChange={(event) => updateLine(index, { quantity: event.target.value })}
                    />
                  </label>
                  {!isReturn && (
                    <label>
                      Unit price
                      <input
                        style={field}
                        type="number"
                        min="0"
                        step="any"
                        value={line.unit_price}
                        onChange={(event) => updateLine(index, { unit_price: event.target.value })}
                      />
                    </label>
                  )}
                  {(type === "CUSTOMER_RETURN" || type === "SUPPLIER_RETURN") && (
                    <label>
                      Original posted item
                      <select
                        style={field}
                        value={line.original_transaction_item_id}
                        onChange={(event) =>
                          updateLine(index, {
                            original_transaction_item_id: event.target.value,
                          })
                        }
                      >
                        <option value="">Select original item</option>
                        {originLines.map(({ original, origin }) => (
                          <option key={original.transaction_item_id} value={original.transaction_item_id}>
                            {origin.reference_number ?? origin.inventory_transaction_id.slice(0, 8)} ·{" "}
                            {original.returnable_stock} {unitById.get(inventoryItem?.stock_unit_id ?? "")}{" "}
                            remaining · {original.transaction_item_id.slice(0, 8)}
                          </option>
                        ))}
                      </select>
                    </label>
                  )}
                  <button
                    onClick={() =>
                      setLines((current) =>
                        current.length === 1 ? current : current.filter((_, idx) => idx !== index),
                      )
                    }
                  >
                    Remove line
                  </button>
                </fieldset>
              );
            })}
            <button
              style={{ marginTop: 12 }}
              onClick={() =>
                setLines((current) => [
                  ...current,
                  {
                    inventory_item_id: "",
                    unit_id: "",
                    quantity: "",
                    unit_price: "",
                    original_transaction_item_id: "",
                  },
                ])
              }
            >
              Add item
            </button>
            {!editing && type === "SALE" && (
              <>
                <label>
                  Initial payment
                  <input
                    style={field}
                    type="number"
                    min="0"
                    value={payment}
                    onChange={(event) => setPayment(event.target.value)}
                  />
                </label>
                <label>
                  Payment method
                  <select
                    style={field}
                    value={paymentMethod}
                    onChange={(event) => setPaymentMethod(event.target.value)}
                  >
                    <option>Cash</option>
                    <option>Bank transfer</option>
                    <option>Mobile money</option>
                    <option>Other</option>
                  </select>
                </label>
              </>
            )}
            <div
              style={{
                display: "flex",
                justifyContent: "end",
                gap: 8,
                marginTop: 18,
              }}
            >
              <button onClick={() => setDraftOpen(false)}>Cancel</button>
              <button disabled={busy} onClick={() => void create(false)}>
                Save Draft
              </button>
              {!editing && (
                <button disabled={busy} onClick={() => void create(true)}>
                  {busy ? "Saving…" : worker ? (isReturn ? "Post return" : "Post sale") : "Post Transaction"}
                </button>
              )}
            </div>
          </section>
        </div>
      )}
    </main>
  );
}
