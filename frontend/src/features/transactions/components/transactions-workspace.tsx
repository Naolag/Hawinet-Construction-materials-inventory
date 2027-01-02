"use client";

import * as React from "react"
import { backendApi } from "@/lib/supabase/backend-api"
type TxType = "Stock Receipt" | "Sale" | "Customer Return" | "Supplier Return" | "Stock Increase" | "Stock Decrease"
type TxStatus = "Draft" | "Posted" | "Voided"
type PaymentStatus = "Paid" | "Partially Paid" | "Unpaid"
type Item = { product: string; variant: string; quantity: string; unit: string; unitPrice: string }
type Tx = { id: string; type: TxType; date: string; reference: string; party: string; items: Item[]; amount: number; status: TxStatus; paymentStatus?: PaymentStatus; paid?: number; paymentMethod?: string; payments?: {date:string;amount:number;method:string}[]; createdBy: string; note?: string; reason?: string; voidReason?: string }
interface Props { style?: React.CSSProperties; accent?: string; textColor?: string; muted?: string; surface?: string; borderColor?: string }

const types: {name:TxType;desc:string;icon:string;color:string;group:string}[] = [
 {name:"Stock Receipt",desc:"Record materials received from a supplier.",icon:"↓",color:"#2563EB",group:"Stock Intake"},
 {name:"Sale",desc:"Record products sold to a customer.",icon:"↗",color:"#2563EB",group:"Sales"},
 {name:"Customer Return",desc:"Record products returned by a customer.",icon:"↩",color:"#2563EB",group:"Returns"},
 {name:"Supplier Return",desc:"Record products returned to a supplier.",icon:"↗",color:"#2563EB",group:"Returns"},
 {name:"Stock Increase",desc:"Correct stock with an authorized increase.",icon:"+",color:"#2563EB",group:"Adjustments"},
 {name:"Stock Decrease",desc:"Correct stock with an authorized decrease.",icon:"−",color:"#2563EB",group:"Adjustments"}
]
type ApiTransaction = {
 inventory_transaction_id: string; transaction_type: "RECEIPT" | "SALE" | "CUSTOMER_RETURN" | "SUPPLIER_RETURN" | "ADJUSTMENT_IN" | "ADJUSTMENT_OUT";
 transaction_date: string; reference_number: string | null; notes: string | null; status: "DRAFT" | "POSTED" | "VOID";
 items: { inventory_item_id: string; unit_id: string; quantity: string; unit_price: string | null }[];
 total: string | null; paid_total: string; balance_due: string | null;
 payments: { payment_date: string; amount: string; payment_method: string | null }[];
}
type ApiProduct = { product_id: string; name: string | null; brand: string | null }
type ApiVariant = { product_variant_id: string; product_id: string }
type ApiInventoryItem = { inventory_item_id: string; product_id: string | null; product_variant_id: string | null }
type ApiMeasurementUnit = { unit_id: string; name: string; symbol: string }
const displayType: Record<ApiTransaction["transaction_type"], TxType> = { RECEIPT:"Stock Receipt", SALE:"Sale", CUSTOMER_RETURN:"Customer Return", SUPPLIER_RETURN:"Supplier Return", ADJUSTMENT_IN:"Stock Increase", ADJUSTMENT_OUT:"Stock Decrease" }
const displayStatus: Record<ApiTransaction["status"], TxStatus> = { DRAFT:"Draft", POSTED:"Posted", VOID:"Voided" }
function fromApiTransaction(row: ApiTransaction, itemsById: Map<string, ApiInventoryItem>, productsById: Map<string, ApiProduct>, unitsById: Map<string, ApiMeasurementUnit>, variantProducts: Map<string, string>): Tx {
 const total = Number(row.total || 0), paid = Number(row.paid_total || 0)
 const paymentStatus: PaymentStatus = paid <= 0 ? "Unpaid" : paid >= total ? "Paid" : "Partially Paid"
 return { id: row.inventory_transaction_id, type: displayType[row.transaction_type], date: new Date(row.transaction_date).toLocaleDateString("en-GB", {day:"2-digit",month:"short",year:"numeric"}), reference: row.reference_number || "—", party: "—", items: row.items.map(item => { const inventoryItem=itemsById.get(item.inventory_item_id); const productId=inventoryItem?.product_id || (inventoryItem?.product_variant_id ? variantProducts.get(inventoryItem.product_variant_id) : undefined); const product=productId ? productsById.get(productId) : undefined; const unit=unitsById.get(item.unit_id); return {product:product?.name || (productId ? `Product ${productId.slice(0,8)}` : `Inventory item ${item.inventory_item_id.slice(0,8)}`),variant:inventoryItem?.product_variant_id?"Variant":"",quantity:item.quantity,unit:unit ? `${unit.name} (${unit.symbol})` : `Unit ${item.unit_id.slice(0,8)}`,unitPrice:item.unit_price || ""} }), amount:total, status:displayStatus[row.status], paymentStatus:row.transaction_type === "SALE" ? paymentStatus : undefined, paid, payments:row.payments.map(payment => ({date:new Date(payment.payment_date).toLocaleDateString("en-GB", {day:"2-digit",month:"short",year:"numeric"}),amount:Number(payment.amount),method:payment.payment_method || "—"})), createdBy:"—", note:row.notes || undefined }
}
const sampleCatalog = [
 {name:"Portland Cement",variants:["42.5R · 50 kg","32.5R · 50 kg"],units:["bags","pieces","kg"]},
 {name:"Reinforcement Steel Bar",variants:["12 mm · 12 m"],units:["pieces","bundles","kg"]},
 {name:"Interior Emulsion Paint",variants:["White · 20 L"],units:["buckets","litres"]},
 {name:"Binding Wire",variants:[],units:["kg","rolls"]},
 {name:"Ceramic Floor Tiles",variants:["60 × 60 cm"],units:["boxes","pieces","m²"]},
 {name:"PVC Pipe",variants:["3 inch"],units:["pieces","lengths","metres"]}
]
const money = (v:number) => "ETB " + (v||0).toLocaleString("en-US",{minimumFractionDigits:2,maximumFractionDigits:2})
const css = `.txn-root{font-family:'Varela Round',Inter,Arial,sans-serif;color:var(--ink);width:100%;box-sizing:border-box}.txn-root *{box-sizing:border-box}.txn-btn{border:1px solid var(--line);background:#FFFFFF;border-radius:8px;padding:10px 13px;font:inherit;font-size:12px;color:var(--ink);cursor:pointer}.txn-btn.primary{background:var(--accent);border-color:var(--accent);color:#FFFFFF;font-weight:600}.txn-btn:disabled{opacity:.45;cursor:not-allowed}.txn-panel{background:var(--surface);border:1px solid var(--line);border-radius:12px}.txn-input,.txn-select,.txn-textarea{width:100%;border:1px solid var(--line);border-radius:8px;padding:10px 11px;background:#FFFFFF;color:var(--ink);font:inherit;font-size:12px;outline:none}.txn-input:focus,.txn-select:focus,.txn-textarea:focus{border-color:var(--accent);box-shadow:0 0 0 3px rgba(53,105,232,.09)}.txn-label{display:block;font-size:11px;color:var(--muted);margin-bottom:6px}.txn-tab{border:0;background:transparent;padding:10px 12px;font:inherit;font-size:12px;color:var(--muted);cursor:pointer;border-bottom:2px solid transparent;white-space:nowrap}.txn-tab.active{color:var(--accent);border-bottom-color:var(--accent);font-weight:600}.txn-table{width:100%;border-collapse:collapse;min-width:900px}.txn-table th{text-align:left;color:var(--muted);font-size:10px;font-weight:500;padding:13px 14px;background:#F8FAFC;white-space:nowrap}.txn-table td{padding:14px;border-top:1px solid var(--line);font-size:11px;vertical-align:middle}.txn-table tr:hover td{background:#F8FAFC}.txn-modal-backdrop{position:fixed;inset:0;background:rgba(15,23,42,.35);display:flex;align-items:center;justify-content:center;padding:18px;z-index:9999}.txn-modal{background:#FFFFFF;border-radius:14px;border:1px solid var(--line);width:min(820px,100%);max-height:90vh;overflow:auto;box-shadow:0 20px 70px rgba(20,30,50,.18)}.txn-modal:has(.txn-chooser){background:#F8FAFC;color:#1E293B;border:1px solid #E2E8F0;width:min(922px,100%);border-radius:15px;box-shadow:0 20px 60px rgba(30,41,59,.12)}.txn-inline-chooser{background:#F8FAFC;color:#1E293B;border:1px solid #E2E8F0;border-radius:15px;padding:14px}.txn-inline-chooser .txn-inline-grid{grid-template-columns:repeat(2,minmax(0,1fr))}.txn-inline-chooser .txn-chooser-card{min-height:129px}.txn-inline-chooser .txn-chooser-cancel{margin-top:12px}.txn-inline-chooser .txn-chooser-title{font-size:20px;font-weight:600;margin:4px 0 7px;letter-spacing:-.35px;color:#1E293B}.txn-inline-chooser .txn-chooser-subtitle{font-size:16px;color:#64748B;margin:0}@media(max-width:520px){.txn-inline-chooser .txn-inline-grid{grid-template-columns:1fr!important}}@media(max-width:700px){.txn-inline-chooser{padding:14px;border-radius:13px}.txn-inline-chooser .txn-chooser-card{min-height:112px;padding:12px}.txn-inline-chooser .txn-chooser-title{font-size:19px}.txn-inline-chooser .txn-chooser-subtitle{font-size:13px}}.txn-chooser{padding:14px;color:#1E293B}.txn-chooser-card{min-height:129px;border:1px solid #E2E8F0;border-radius:15px;background:#FFFFFF;color:#1E293B;padding:15px;text-align:left;cursor:pointer;display:flex;flex-direction:column;align-items:flex-start;justify-content:space-between;gap:12px;transition:border-color .16s,background .16s}.txn-chooser-card:hover{border-color:#2563EB;background:#EFF6FF}.txn-chooser-card strong{display:block;font-size:16px;font-weight:600;margin-bottom:7px;color:#1E293B}.txn-chooser-card span:last-child{font-size:12px;color:#64748B;line-height:1.45}.txn-chooser-cancel{background:transparent!important;border-color:transparent!important;color:#1E293B!important;padding:7px 4px!important}.txn-stock-impact{display:flex;align-items:center;gap:9px;border:1px solid var(--line);border-radius:9px;padding:10px 12px;margin:-3px 0 15px;font-size:11px;line-height:1.45}.txn-stock-impact strong{font-size:11px}.txn-stock-impact.increase{background:#EFF6FF;border-color:#DBEAFE;color:#1E293B}.txn-stock-impact.decrease{background:#EFF6FF;border-color:#DBEAFE;color:#1E293B}.txn-stock-impact.neutral{background:#F8FAFC;color:#64748B}.txn-card{border:1px solid var(--line);border-radius:10px;background:#FFFFFF;padding:13px;display:flex;flex-direction:column;gap:10px}.txn-muted{color:var(--muted)}@media(max-width:700px){.txn-desktop{display:none!important}.txn-mobile{display:flex!important}.txn-root{padding:0!important}.txn-tab{padding:10px 9px;font-size:11px}.txn-summary{grid-template-columns:repeat(2,minmax(0,1fr))!important}.txn-head{align-items:flex-start!important;flex-direction:column!important}.txn-head .txn-btn{width:100%}.txn-filter{display:grid!important;grid-template-columns:1fr 1fr!important}.txn-filter input{grid-column:1/-1}.txn-modal-backdrop{padding:8px;align-items:center}.txn-modal{max-height:94vh;border-radius:14px}.txn-modal:has(.txn-chooser){width:100%;max-height:94vh;border-radius:14px}.txn-chooser{padding:14px}.txn-chooser-card{min-height:104px;padding:12px}.txn-chooser-card strong{font-size:14px}.txn-chooser-card span:last-child{font-size:11px}.txn-form-grid{grid-template-columns:1fr!important}.txn-item-grid{grid-template-columns:1fr 1fr}.txn-item-grid .wide{grid-column:1/-1}}@media(min-width:701px) and (max-width:1100px){.txn-modal:has(.txn-chooser){width:min(860px,100%)}.txn-chooser-card{min-height:118px}}@media(min-width:701px){.txn-mobile{display:none!important}}
.txn-modal{width:min(980px,100%);max-height:min(92vh,900px)}
.txn-form-shell{padding:24px}
.txn-form-top{display:flex;justify-content:space-between;align-items:flex-start;gap:16px;margin-bottom:20px}
.txn-form-section{border:1px solid var(--line);border-radius:12px;padding:16px;margin-top:16px;background:#FFFFFF}
.txn-form-section-head{display:flex;justify-content:space-between;align-items:center;gap:12px;margin-bottom:13px}
.txn-item-grid{grid-template-columns:minmax(180px,2fr) minmax(130px,1.2fr) minmax(90px,1fr) minmax(110px,1fr) minmax(120px,1fr) auto}
.txn-form-footer{display:flex;justify-content:space-between;align-items:center;gap:14px;margin-top:18px;padding-top:15px;border-top:1px solid var(--line)}
.txn-form-footer-actions{display:flex;gap:8px;flex-wrap:wrap}
.txn-context-note{display:flex;gap:10px;align-items:flex-start;padding:11px 13px;border-radius:9px;background:#F8FAFC;border:1px solid #E2E8F0;color:#64748B;font-size:11px;line-height:1.5;margin:12px 0}
.txn-form-section .txn-label{font-size:11px}
@media(min-width:701px) and (max-width:1100px){
 .txn-modal{width:min(900px,100%)}
 .txn-form-shell{padding:20px}
 .txn-item-grid{grid-template-columns:repeat(3,minmax(0,1fr))}
 .txn-item-grid .wide{grid-column:1/-1}
}
@media(max-width:700px){
 .txn-modal-backdrop{padding:10px;align-items:flex-start;overflow-y:auto}
 .txn-modal{width:100%;max-height:calc(100dvh - 20px);margin:auto}
 .txn-form-shell{padding:16px}
 .txn-form-top{flex-direction:column;align-items:stretch;margin-bottom:14px}
 .txn-form-top .txn-btn{align-self:flex-start}
 .txn-form-section{padding:12px;margin-top:12px}
 .txn-form-section-head{align-items:flex-start;flex-direction:column}
 .txn-item-grid{grid-template-columns:repeat(2,minmax(0,1fr))}
 .txn-item-grid .wide{grid-column:1/-1}
 .txn-form-footer{align-items:stretch;flex-direction:column}
 .txn-form-footer-actions{display:grid;grid-template-columns:1fr 1fr}
 .txn-form-footer-actions .txn-btn{width:100%}
}
@media(max-width:420px){
 .txn-inline-chooser .txn-inline-grid{grid-template-columns:1fr!important}
 .txn-item-grid{grid-template-columns:1fr}
 .txn-item-grid .wide{grid-column:1}
 .txn-form-footer-actions{grid-template-columns:1fr}
 .txn-form-shell{padding:13px}
}
`
function Pill({children,color="#64748B",bg="#F1F5F9"}:{children:React.ReactNode;color?:string;bg?:string}){return <span style={{display:"inline-flex",alignItems:"center",padding:"5px 8px",borderRadius:6,fontSize:10,fontWeight:600,color,background:bg,whiteSpace:"nowrap"}}>{children}</span>}
function Field({label,children,required}:{label:string;children:React.ReactNode;required?:boolean}){return <label style={{display:"block",minWidth:0}}><span className="txn-label">{label}{required?" *":""}</span>{children}</label>}
function Modal({children,onClose}:{children:React.ReactNode;onClose:()=>void}){return <div className="txn-modal-backdrop" onMouseDown={e=>{if(e.target===e.currentTarget)onClose()}}><div className="txn-modal">{children}</div></div>}

function TypeIcon({type,color}:{type:TxType;color:string}){
 const common={fill:"none",stroke:color,strokeWidth:2,strokeLinecap:"round" as const,strokeLinejoin:"round" as const};
 return <svg width="27" height="27" viewBox="0 0 24 24" aria-hidden="true" {...common}>
  {type==="Stock Receipt"&&<><path d="M12 22V12"/><path d="m3.3 7 8.7 5 8.7-5"/><path d="M12 22 3.3 17V7L12 2l8.7 5v10"/><path d="M7.5 4.6 16.3 9.7"/><path d="M18.5 15v6"/><path d="M15.5 18h6"/></>}
  {type==="Sale"&&<><circle cx="9" cy="21" r="1"/><circle cx="19" cy="21" r="1"/><path d="M2 3h2l2.7 12.4a2 2 0 0 0 2 1.6h9.7a2 2 0 0 0 1.9-1.4L22 8H5"/></>}
  {type==="Customer Return"&&<><path d="M9 14 4 9l5-5"/><path d="M4 9h10a6 6 0 0 1 0 12h-2"/></>}
  {type==="Supplier Return"&&<><rect x="2" y="5" width="13" height="13" rx="2"/><path d="M15 9h4l3 4v5h-7z"/><circle cx="7" cy="19" r="2"/><circle cx="18" cy="19" r="2"/></>}
  {type==="Stock Increase"&&<><path d="m3 17 6-6 4 3 8-9"/><path d="M15 5h6v6"/></>}
  {type==="Stock Decrease"&&<><path d="m3 7 6 6 4-3 8 9"/><path d="M15 19h6v-6"/></>}
 </svg>
}

export default function TransactionsWorkspace(props:Props){
 const accent=props.accent||"#2563EB", ink=props.textColor||"#1E293B", muted=props.muted||"#64748B", surface=props.surface||"#FFFFFF", line=props.borderColor||"#E2E8F0"
 const [showTypePicker,setShowTypePicker]=React.useState(false),[rows,setRows]=React.useState<Tx[]>([]),[loadState,setLoadState]=React.useState<"loading"|"ready"|"error">("loading"),[loadError,setLoadError]=React.useState(""),[tab,setTab]=React.useState("All Transactions"),[query,setQuery]=React.useState(""),[status,setStatus]=React.useState("All statuses"),[dateFilter,setDateFilter]=React.useState("All dates"),[modal,setModal]=React.useState(""),[txType,setTxType]=React.useState<TxType>("Stock Receipt"),[selected,setSelected]=React.useState<Tx|null>(null),[party,setParty]=React.useState(""),[reference,setReference]=React.useState(""),[reason,setReason]=React.useState(""),[note,setNote]=React.useState(""),[items,setItems]=React.useState<Item[]>([{product:"",variant:"",quantity:"",unit:"",unitPrice:""}]),[amountPaid,setAmountPaid]=React.useState(""),[paymentMethod,setPaymentMethod]=React.useState("Cash"),[voidReason,setVoidReason]=React.useState(""),[toast,setToast]=React.useState("")
 React.useEffect(()=>{
  let cancelled=false
  Promise.all([
   backendApi<ApiTransaction[]>("/inventory/transactions"),
   backendApi<ApiInventoryItem[]>("/inventory/items"),
   backendApi<ApiProduct[]>("/products"),
   backendApi<ApiMeasurementUnit[]>("/measurement-units"),
  ]).then(async ([transactions, inventoryItems, products, units])=>{
   const variants=await Promise.all(products.map(product=>backendApi<ApiVariant[]>(`/products/${product.product_id}/variants`).catch(()=>[])))
   const itemsById=new Map(inventoryItems.map(item=>[item.inventory_item_id,item]))
   const productsById=new Map(products.map(product=>[product.product_id,product]))
   const unitsById=new Map(units.map(unit=>[unit.unit_id,unit]))
   const variantProducts=new Map(variants.flat().map(variant=>[variant.product_variant_id,variant.product_id]))
   if(!cancelled){setRows(transactions.map(row=>fromApiTransaction(row,itemsById,productsById,unitsById,variantProducts)));setLoadState("ready")}
  })
   .catch(error=>{if(!cancelled){setLoadError(error instanceof Error?error.message:"Could not load transactions.");setLoadState("error")}})
  return ()=>{cancelled=true}
 },[])
 const [page,setPage]=React.useState(1),[staff,setStaff]=React.useState("All staff"),[editingId,setEditingId]=React.useState<string|null>(null),[narrow,setNarrow]=React.useState(false)
 React.useEffect(()=>{const update=()=>setNarrow(window.innerWidth<=700);update();window.addEventListener("resize",update);return()=>window.removeEventListener("resize",update)},[])
 const groups=["All Transactions","Stock Intake","Sales","Returns","Adjustments"]
 const visible=rows.filter(r=>(tab==="All Transactions"||types.find(t=>t.name===r.type)?.group===tab)&& (status==="All statuses"||r.status===status) && (!query||[r.id,r.type,r.reference,r.party,...r.items.map(i=>i.product)].join(" ").toLowerCase().includes(query.toLowerCase())) && (dateFilter==="All dates"||dateFilter==="This month"&&r.date.includes("Nov 2026")) && (staff==="All staff"||r.createdBy===staff))
 const pageSize=narrow?4:7, pageCount=Math.max(1,Math.ceil(visible.length/pageSize)), pageRows=visible.slice((page-1)*pageSize,page*pageSize)
 const total=rows.length, received=rows.filter(r=>r.status==="Posted"&&(r.type==="Stock Receipt"||r.type==="Customer Return"||r.type==="Stock Increase")).length, issued=rows.filter(r=>r.status==="Posted"&&(r.type==="Sale"||r.type==="Supplier Return"||r.type==="Stock Decrease")).length, drafts=rows.filter(r=>r.status==="Draft").length
 const typeInfo=types.find(t=>t.name===txType)!
 const stockEffect: "increase"|"decrease"|"neutral" = txType==="Stock Receipt"||txType==="Customer Return"||txType==="Stock Increase"?"increase":txType==="Sale"||txType==="Supplier Return"||txType==="Stock Decrease"?"decrease":"neutral"
 const stockEffectText = stockEffect==="increase"?"Posting this transaction will increase the selected product stock.":stockEffect==="decrease"?"Posting this transaction will decrease the selected product stock.":"Stock changes are determined by the selected transaction type."
 const totalAmount=items.reduce((s,i)=>s+(Number(i.quantity)||0)*(Number(i.unitPrice)||0),0)
 const paid=Math.min(totalAmount,Math.max(0,Number(amountPaid)||0)), balance=Math.max(0,totalAmount-paid)
 const paymentStatus:PaymentStatus=paid<=0?"Unpaid":balance<=0?"Paid":"Partially Paid"
 const notify=(s:string)=>{setToast(s);window.setTimeout(()=>setToast(""),2600)}
 const resetForm=(type:TxType)=>{setEditingId(null);setSelected(null);setTxType(type);setParty("");setReference("");setReason("");setNote("");setItems([{product:"",variant:"",quantity:"",unit:"",unitPrice:""}]);setAmountPaid("");setPaymentMethod("Cash");setModal("form")}
 const openDetails=(r:Tx)=>{setSelected(r);setModal("details")}
 const saveTransaction=(post:boolean)=>{const completed=items.filter(i=>i.product.trim()&&Number(i.quantity)>0&&i.unit.trim());if(post){if(completed.length===0){notify("Add at least one complete item before posting.");return}if(completed.length!==items.length){notify("Complete or remove every item row before posting.");return}for(const item of items){const product=sampleCatalog.find(p=>p.name===item.product);if(!product){notify("Select a valid product for every item.");return}if(product.variants.length>0&&!item.variant){notify("Select a variant for "+product.name+".");return}if(!product.units.includes(item.unit)){notify("Select a valid unit for "+product.name+".");return}if(!Number.isFinite(Number(item.quantity))||Number(item.quantity)<=0){notify("Each quantity must be greater than zero.");return}if(item.unitPrice.trim()&&(!Number.isFinite(Number(item.unitPrice))||Number(item.unitPrice)<0)){notify("Unit price must be zero or greater.");return}}}if(!post&&items.every(i=>!i.product.trim()&&!i.quantity.trim())){notify("Draft saved. You can complete it later.");}if((txType==="Stock Increase"||txType==="Stock Decrease")&&post&&!reason.trim()){notify("A reason is required for stock adjustments.");return}if((txType==="Customer Return"||txType==="Supplier Return")&&post&&!reference.trim()){notify("Select the original posted transaction for this return.");return}if(txType==="Sale"&&post&&Number(amountPaid)>totalAmount){notify("Payment cannot exceed the sale total.");return}const now=new Date();const id="TRX-"+String(Date.now()).slice(-5);const tx:Tx={id,type:txType,date:editingId&&selected?selected.date:now.toLocaleDateString("en-GB",{day:"2-digit",month:"short",year:"numeric"}),reference:reference||"—",party:party||"—",items:items.filter(i=>i.product.trim()||i.quantity.trim()||i.unit.trim()),amount:totalAmount,status:post?"Posted":"Draft",createdBy:editingId&&selected?selected.createdBy:"Current user",note,reason,...txType==="Sale"?{paid,paymentStatus,paymentMethod,payments:paid>0?[{date:now.toLocaleDateString("en-GB",{day:"2-digit",month:"short",year:"numeric"}),amount:paid,method:paymentMethod}]:[]}:{} };setRows(old=>editingId?old.map(r=>r.id===editingId?tx:r):[tx,...old]);setSelected(null);setEditingId(null);setModal("");setTab("All Transactions");setPage(1);notify(post?"Transaction posted in prototype.":"Draft saved in prototype.")}
 const updateItem=(index:number,key:keyof Item,value:string)=>setItems(old=>old.map((it,i)=>i===index?{...it,[key]:value}:it))
 const voidTransaction=()=>{if(!selected||!voidReason.trim())return;setRows(old=>old.map(r=>r.id===selected.id?{...r,status:"Voided",voidReason}:r));setSelected({...selected,status:"Voided",voidReason});setModal("details");setVoidReason("");notify("Transaction voided in prototype.")}
 const addPayment=()=>{if(!selected||!selected.amount)return;const extra=Number(amountPaid);if(!extra||extra<=0||extra>(selected.amount-(selected.paid||0))){notify("Enter a valid payment amount within the outstanding balance.");return}const nextPaid=(selected.paid||0)+extra;const next:Tx={...selected,paid:nextPaid,paymentStatus:nextPaid>=selected.amount?"Paid":"Partially Paid"};next.payments=[...(selected.payments||[]),{date:new Date().toLocaleDateString("en-GB",{day:"2-digit",month:"short",year:"numeric"}),amount:extra,method:paymentMethod}];next.paymentMethod=paymentMethod;setRows(old=>old.map(r=>r.id===selected.id?next:r));setSelected(next);setAmountPaid("");setModal("details");notify("Payment added in prototype.")}
 const openPayment=(r:Tx)=>{setSelected(r);setAmountPaid("");setModal("payment")}
 const paymentColor=(p?:PaymentStatus)=>p==="Paid"?["#2563EB","#EFF6FF"]:p==="Partially Paid"?["#1E293B","#EFF6FF"]:["#1E293B","#EFF6FF"]
 const statusColor=(s:TxStatus)=>s==="Posted"?["#2563EB","#EFF6FF"]:s==="Draft"?["#1E293B","#EFF6FF"]:["#64748B","#F1F5F9"]
 const txColor=(t:TxType)=>{const c=types.find(x=>x.name===t)?.color||accent;return [c,c+"18"]}
 const rowActions=(r:Tx)=><div style={{display:"flex",gap:6,flexWrap:"wrap"}}><button className="txn-btn" style={{padding:"6px 9px"}} onClick={()=>openDetails(r)}>View</button></div>
 const cssVars={"--accent":accent,"--ink":ink,"--muted":muted,"--surface":surface,"--line":line} as React.CSSProperties
 return <div className="txn-root" style={{...cssVars,...props.style}}><style>{css}</style>
  <div style={{display:"flex",flexDirection:"column",gap:22}}>
   {showTypePicker?<section className="txn-inline-chooser">
    <div style={{marginBottom:15}}><h2 className="txn-chooser-title">New Transaction</h2><p className="txn-chooser-subtitle">Choose the type of transaction you want to record.</p></div>
    <div className="txn-inline-grid" style={{display:"grid",gridTemplateColumns:"repeat(2,minmax(0,1fr))",gap:10}}>{types.map(t=><button className="txn-chooser-card" key={t.name} onClick={()=>resetForm(t.name)}><TypeIcon type={t.name} color={t.name==="Supplier Return"?"#2563EB":t.name==="Sale"?"#2563EB":t.name==="Stock Decrease"?"#2563EB":t.color}/><span><strong>{t.name}</strong><span>{t.desc}</span></span></button>)}</div>
    <div style={{display:"flex",justifyContent:"end"}}><button className="txn-btn txn-chooser-cancel" onClick={()=>setShowTypePicker(false)}>Cancel</button></div>
   </section>:<header className="txn-head" style={{display:"flex",justifyContent:"space-between",alignItems:"center",gap:16}}>
    <div><h1 style={{fontSize:28,fontWeight:500,margin:"0 0 7px",letterSpacing:"-.5px"}}>Transactions</h1><p style={{fontSize:12,color:muted,margin:0}}>Manage stock movements and transaction records.</p></div>
    <button className="txn-btn primary" disabled style={{padding:"11px 16px",fontSize:12}} title="Transaction creation will be enabled after the live form is mapped to the API">＋ New Transaction</button>
   </header>}
   <div className="txn-summary" style={{display:"grid",gridTemplateColumns:"repeat(4,minmax(0,1fr))",gap:12}}>
    {[["All Transactions",String(total),"All recorded transactions"],["Receipt Transactions",String(received),"Receipts, customer returns & increases"],["Issue Transactions",String(issued),"Sales, supplier returns & decreases"],["Drafts",String(drafts),"Awaiting posting"]].map((m,i)=><div className="txn-panel" key={m[0]} style={{padding:"17px 18px",minWidth:0}}><div style={{fontSize:11,color:muted,marginBottom:10}}>{m[0]}</div><div style={{fontSize:25,fontWeight:600,letterSpacing:"-.5px"}}>{m[1]}</div><div style={{fontSize:10,color:muted,marginTop:6}}>{m[2]}</div></div>)}
   </div>
   {loadState==="loading"&&<div role="status" className="txn-panel" style={{padding:16,fontSize:12,color:muted}}>Loading transactions from the backend…</div>}
   {loadState==="error"&&<div role="alert" className="txn-panel" style={{padding:16,fontSize:12,color:"#B91C1C"}}>Could not load live transactions: {loadError}</div>}
   <section className="txn-panel" style={{overflow:"hidden"}}>
    <div style={{padding:"0 18px",borderBottom:"1px solid "+line,display:"flex",gap:2,overflowX:"auto"}}>{groups.map(g=><button className={"txn-tab"+(tab===g?" active":"")} key={g} onClick={()=>{setTab(g);setPage(1)}}>{g}</button>)}</div>
    <div className="txn-filter" style={{display:"flex",gap:9,padding:16,flexWrap:"wrap",alignItems:"center"}}>
     <input className="txn-input" style={{flex:"1 1 220px",width:"auto"}} placeholder="Search ID, product, supplier or customer…" value={query} onChange={e=>{setQuery(e.target.value);setPage(1)}}/>
     <select className="txn-select" style={{width:"auto",minWidth:130}} value={dateFilter} onChange={e=>setDateFilter(e.target.value)}><option>All dates</option><option>This month</option></select>
     <select className="txn-select" style={{width:"auto",minWidth:130}} value={staff} onChange={e=>{setStaff(e.target.value);setPage(1)}}><option>All staff</option><option>Abebe K.</option><option>Sara T.</option><option>Admin</option><option>Current user</option></select>
     <select className="txn-select" style={{width:"auto",minWidth:130}} value={status} onChange={e=>{setStatus(e.target.value);setPage(1)}}><option>All statuses</option><option>Draft</option><option>Posted</option><option>Voided</option></select>
     <button className="txn-btn" onClick={()=>{setQuery("");setStatus("All statuses");setDateFilter("All dates");setStaff("All staff");setTab("All Transactions");setPage(1)}}>Clear</button>
    </div>
    <div className="txn-desktop" style={{overflowX:"auto"}}>
     <table className="txn-table"><thead><tr>{["Transaction ID","Date","Type","Reference / Party","Items","Total Amount","Payment","Created By","Status","Actions"].map(x=><th key={x}>{x}</th>)}</tr></thead><tbody>
      {pageRows.map(r=><tr key={r.id}><td style={{fontWeight:600,whiteSpace:"nowrap"}}>{r.id}</td><td style={{whiteSpace:"nowrap",color:muted}}>{r.date}</td><td><Pill color={txColor(r.type)[0]} bg={txColor(r.type)[1]}>{r.type}</Pill></td><td><div style={{fontWeight:500}}>{r.party}</div><div style={{fontSize:10,color:muted,marginTop:4}}>{r.reference}</div></td><td>{r.items.length}</td><td style={{whiteSpace:"nowrap"}}>{r.amount?money(r.amount):"—"}</td><td>{r.type==="Sale"&&r.paymentStatus?<Pill color={paymentColor(r.paymentStatus)[0]} bg={paymentColor(r.paymentStatus)[1]}>{r.paymentStatus}</Pill>:"—"}</td><td style={{whiteSpace:"nowrap"}}>{r.createdBy}</td><td><Pill color={statusColor(r.status)[0]} bg={statusColor(r.status)[1]}>{r.status}</Pill></td><td>{rowActions(r)}</td></tr>)}
      {!pageRows.length&&<tr><td colSpan={10} style={{padding:36,textAlign:"center",color:muted}}>{loadState==="ready"&&rows.length===0?"No transactions exist in the connected database yet.":"No transactions match these filters."}</td></tr>}
     </tbody></table>
    </div>
    <div className="txn-mobile" style={{display:"none",padding:"0 12px 12px",flexDirection:"column",gap:9}}>
     {pageRows.map(r=><article className="txn-card" key={r.id} onClick={()=>openDetails(r)}><div style={{display:"flex",justifyContent:"space-between",gap:8,alignItems:"center"}}><strong style={{fontSize:12}}>{r.id}</strong><Pill color={statusColor(r.status)[0]} bg={statusColor(r.status)[1]}>{r.status}</Pill></div><div style={{display:"flex",justifyContent:"space-between",gap:8,alignItems:"center"}}><Pill color={txColor(r.type)[0]} bg={txColor(r.type)[1]}>{r.type}</Pill><span style={{fontSize:10,color:muted}}>{r.date}</span></div><div style={{fontSize:12,fontWeight:500}}>{r.party}</div><div style={{display:"flex",justifyContent:"space-between",fontSize:11}}><span className="txn-muted">{r.items.length} item(s) · {r.reference}</span><strong>{r.amount?money(r.amount):"—"}</strong></div>{r.paymentStatus&&<Pill color={paymentColor(r.paymentStatus)[0]} bg={paymentColor(r.paymentStatus)[1]}>{r.paymentStatus}</Pill>}</article>)}
     {!pageRows.length&&<div style={{padding:28,textAlign:"center",color:muted,fontSize:12}}>{loadState==="ready"&&rows.length===0?"No transactions exist in the connected database yet.":"No transactions match these filters."}</div>}
    </div>
    <footer style={{padding:"13px 17px",borderTop:"1px solid "+line,display:"flex",justifyContent:"space-between",alignItems:"center",gap:10,flexWrap:"wrap",fontSize:10,color:muted}}><span>Showing {visible.length?((page-1)*pageSize+1)+"–"+Math.min(page*pageSize,visible.length):0} of {visible.length} transactions</span><div style={{display:"flex",alignItems:"center",gap:8}}><button className="txn-btn" disabled={page===1} onClick={()=>setPage(p=>p-1)} style={{padding:"7px 10px"}}>Previous</button><span>{page} / {pageCount}</span><button className="txn-btn" disabled={page>=pageCount} onClick={()=>setPage(p=>p+1)} style={{padding:"7px 10px"}}>Next</button></div></footer>
   </section>
   <div style={{fontSize:10,color:muted}}>Live backend records · Read only while the transaction form is being connected.</div>
  </div>
  {modal==="choose"&&<Modal onClose={()=>setModal("")}><div className="txn-chooser">
   <div style={{marginBottom:15}}><h2 style={{fontSize:20,fontWeight:600,margin:"4px 0 7px",letterSpacing:"-.35px",color:"#1E293B"}}>New Transaction</h2><p style={{fontSize:16,color:"#64748B",margin:0}}>Choose the type of transaction you want to record.</p></div>
   <div style={{display:"grid",gridTemplateColumns:"repeat(2,minmax(0,1fr))",gap:10}}>{types.map(t=><button className="txn-chooser-card" key={t.name} onClick={()=>resetForm(t.name)}><TypeIcon type={t.name} color={t.name==="Supplier Return"?"#2563EB":t.name==="Sale"?"#2563EB":t.name==="Stock Decrease"?"#2563EB":t.color}/><span><strong>{t.name}</strong><span>{t.desc}</span></span></button>)}</div>
   <div style={{display:"flex",justifyContent:"end",marginTop:12}}><button className="txn-btn txn-chooser-cancel" onClick={()=>setModal("")}>Cancel</button></div>
  </div></Modal>}
  {modal==="form"&&<Modal onClose={()=>setModal("")}><div className="txn-form-shell">
   <div className="txn-form-top"><div><div style={{fontSize:10,color:accent,fontWeight:700,letterSpacing:".08em",marginBottom:6}}>NEW TRANSACTION · {typeInfo.group.toUpperCase()}</div><h2 style={{fontSize:20,fontWeight:500,margin:"0 0 5px"}}>{txType}</h2><p style={{fontSize:11,color:muted,margin:0}}>Transaction date and ID are generated automatically.</p></div><button className="txn-btn" onClick={()=>{setModal("");setShowTypePicker(true)}}>← Change type</button></div>
   <div className={"txn-stock-impact "+stockEffect}><strong>{stockEffect==="increase"?"↑ Stock increase":stockEffect==="decrease"?"↓ Stock decrease":"Stock movement"}</strong><span>{stockEffectText}</span></div>
   <div style={{display:"grid",gridTemplateColumns:"1fr 1fr",gap:12,marginBottom:16}} className="txn-form-grid">
    {(txType==="Stock Receipt"||txType==="Supplier Return")&&<Field label="Supplier"><input className="txn-input" placeholder="Supplier name (optional)" value={party} onChange={e=>setParty(e.target.value)}/></Field>}
    {(txType==="Sale"||txType==="Customer Return")&&<Field label="Customer"><input className="txn-input" placeholder="Customer name (optional for walk-in)" value={party} onChange={e=>setParty(e.target.value)}/></Field>}
    {txType==="Customer Return"||txType==="Supplier Return"?<Field label={txType==="Customer Return"?"Original posted sale":"Original posted stock receipt"} required><select className="txn-select" value={reference} onChange={e=>{setReference(e.target.value);const original=rows.find(r=>r.id===e.target.value);if(original)setParty(original.party==="—"?"":original.party)}}><option value="">Select original transaction</option>{rows.filter(r=>r.status==="Posted"&&(txType==="Customer Return"?r.type==="Sale":r.type==="Stock Receipt")).map(r=><option key={r.id} value={r.id}>{r.id} · {r.party} · {r.date}</option>)}</select></Field>:<Field label={txType==="Stock Receipt"?"Supplier invoice / delivery reference":txType==="Sale"?"Sale reference":"External reference (optional)"}><input className="txn-input" placeholder={txType==="Stock Receipt"?"Enter invoice or delivery note number":"Enter reference number"} value={reference} onChange={e=>setReference(e.target.value)}/></Field>}
   </div>
   {(txType==="Stock Increase"||txType==="Stock Decrease"||txType==="Customer Return"||txType==="Supplier Return")&&<div style={{marginBottom:16}}><Field label={txType.includes("Return")?"Reason for return":"Adjustment reason"} required><input className="txn-input" placeholder={txType==="Stock Increase"?"e.g. Opening balance correction":txType==="Stock Decrease"?"e.g. Damaged or missing stock":"Enter reason for return"} value={reason} onChange={e=>setReason(e.target.value)}/></Field></div>}
   {(txType==="Sale"||txType==="Supplier Return"||txType==="Stock Decrease")&&<div className="txn-context-note">⚠ Available stock is checked when you post. The transaction cannot reduce inventory below zero.</div>}
   {(txType==="Customer Return"||txType==="Supplier Return")&&<div className="txn-context-note">↳ Return items must come from the selected original transaction. The backend must enforce the remaining returnable quantity so the same quantity cannot be returned twice.</div>}
   <div className="txn-form-section"><div className="txn-form-section-head"><div><strong style={{fontSize:13}}>Items being recorded</strong><div style={{fontSize:10,color:muted,marginTop:4}}>Choose an inventory item, configured unit and quantity for each line.</div></div><button className="txn-btn" onClick={()=>setItems(old=>[...old,{product:"",variant:"",quantity:"",unit:"",unitPrice:""}])}>＋ Add item</button></div>
   <div style={{display:"flex",flexDirection:"column",gap:10}}>
    {items.map((it,i)=><div key={i} style={{border:"1px solid "+line,borderRadius:10,padding:12,display:"grid",gridTemplateColumns:"2fr 1.2fr 1fr 1fr 1fr auto",gap:8,alignItems:"end"}} className="txn-item-grid">
      <div className="wide"><Field label="Product" required><select className="txn-select" value={it.product} onChange={e=>{updateItem(i,"product",e.target.value);updateItem(i,"variant","");updateItem(i,"unit","")}}><option value="">Select product</option>{sampleCatalog.map(p=><option key={p.name} value={p.name}>{p.name}</option>)}</select></Field></div>
      <Field label="Variant">{(()=>{const p=sampleCatalog.find(p=>p.name===it.product);return <select className="txn-select" value={it.variant} disabled={!p||p.variants.length===0} onChange={e=>updateItem(i,"variant",e.target.value)}><option value="">{!p?"Select product first":p.variants.length?"Select variant":"No variants"}</option>{p?.variants.map(v=><option key={v}>{v}</option>)}</select>})()}</Field>
      <Field label="Quantity" required><input className="txn-input" type="number" min="0.01" step="any" placeholder="0" value={it.quantity} onChange={e=>updateItem(i,"quantity",e.target.value)}/></Field>
      <Field label="Unit" required>{(()=>{const p=sampleCatalog.find(p=>p.name===it.product);return <select className="txn-select" value={it.unit} disabled={!p} onChange={e=>updateItem(i,"unit",e.target.value)}><option value="">Select unit</option>{p?.units.map(u=><option key={u}>{u}</option>)}</select>})()}</Field>
      <Field label="Unit price (ETB)"><input className="txn-input" type="number" min="0" step="any" placeholder="Optional" value={it.unitPrice} onChange={e=>updateItem(i,"unitPrice",e.target.value)}/></Field>
      <div className="wide" style={{gridColumn:"1/-2",display:"flex",justifyContent:"space-between",alignItems:"center",paddingTop:4,borderTop:"1px solid "+line}}><span style={{fontSize:10,color:muted}}>Line total</span><strong style={{fontSize:12}}>{money((Number(it.quantity)||0)*(Number(it.unitPrice)||0))}</strong></div><button className="txn-btn" onClick={()=>setItems(old=>old.length===1?old:old.filter((_,idx)=>idx!==i))} title="Remove item" style={{color:"#1E293B",padding:"9px"}}>×</button>
     </div>)}
   </div>
   <div className="txn-context-note">ⓘ Stock is stored against the inventory item: parent product when it has no variants, or the selected variant when variants exist. The selected unit is converted using its configured conversion factor when the transaction is posted.</div>
   </div>
   <div style={{fontSize:10,color:muted,marginTop:8}}>Unit conversions follow the product configuration. If unit price is omitted, the configured default product price is used.</div>
   {txType==="Sale"&&<div style={{border:"1px solid "+line,borderRadius:10,padding:14,marginTop:16,display:"flex",flexDirection:"column",gap:12}}>
    <strong style={{fontSize:13}}>Payment information</strong>
    <div style={{display:"grid",gridTemplateColumns:"repeat(3,minmax(0,1fr))",gap:10}} className="txn-form-grid"><div><div className="txn-label">Sale total</div><strong style={{fontSize:13}}>{money(totalAmount)}</strong></div><Field label="Amount paid now"><input className="txn-input" type="number" min="0" max={totalAmount} placeholder="0.00" value={amountPaid} onChange={e=>setAmountPaid(e.target.value)}/></Field><div><div className="txn-label">Outstanding</div><strong style={{fontSize:13,color:balance>0?"#1E293B":"#2563EB"}}>{money(balance)}</strong></div></div>
    <div style={{display:"grid",gridTemplateColumns:"1fr 1fr",gap:10}} className="txn-form-grid"><Field label="Payment method"><select className="txn-select" value={paymentMethod} onChange={e=>setPaymentMethod(e.target.value)}><option>Cash</option><option>Bank transfer</option><option>Mobile money</option><option>Other</option></select></Field><div><div className="txn-label">Payment status</div><Pill color={paymentColor(paymentStatus)[0]} bg={paymentColor(paymentStatus)[1]}>{paymentStatus}</Pill></div></div>
   </div>}
   <div style={{marginTop:15}}><Field label="Notes"><textarea className="txn-textarea" rows={2} placeholder="Optional notes" value={note} onChange={e=>setNote(e.target.value)}/></Field></div>
   <div className="txn-form-footer"><div><div style={{fontSize:10,color:muted}}>Transaction total</div><strong style={{fontSize:20}}>{money(totalAmount)}</strong><div style={{fontSize:10,color:muted,marginTop:3}}>Stock changes only when posted.</div></div><div className="txn-form-footer-actions"><button className="txn-btn" onClick={()=>saveTransaction(false)}>Save Draft</button><button className="txn-btn primary" onClick={()=>saveTransaction(true)}>Post Transaction</button></div></div>
  </div></Modal>}
  {modal==="details"&&selected&&<Modal onClose={()=>setModal("")}><div style={{padding:22}}>
   <div style={{display:"flex",justifyContent:"space-between",alignItems:"start",gap:12}}><div><div style={{fontSize:10,color:muted,marginBottom:6}}>TRANSACTION DETAILS</div><h2 style={{fontSize:20,fontWeight:500,margin:"0 0 7px"}}>{selected.id}</h2><div style={{display:"flex",gap:7,flexWrap:"wrap"}}><Pill color={txColor(selected.type)[0]} bg={txColor(selected.type)[1]}>{selected.type}</Pill><Pill color={statusColor(selected.status)[0]} bg={statusColor(selected.status)[1]}>{selected.status}</Pill></div></div><button className="txn-btn" onClick={()=>setModal("")}>✕</button></div>
   <div style={{display:"grid",gridTemplateColumns:"1fr 1fr",gap:14,marginTop:20}}><div><div className="txn-label">Transaction date</div><div style={{fontSize:12}}>{selected.date}</div></div><div><div className="txn-label">Created by</div><div style={{fontSize:12}}>{selected.createdBy}</div></div><div><div className="txn-label">Party</div><div style={{fontSize:12}}>{selected.party}</div></div><div><div className="txn-label">Reference</div><div style={{fontSize:12}}>{selected.reference}</div></div></div>
   <div style={{marginTop:20}}><strong style={{fontSize:13}}>Items</strong><div style={{border:"1px solid "+line,borderRadius:9,overflow:"hidden",marginTop:9}}>{selected.items.map((it,i)=><div key={i} style={{padding:12,borderBottom:i===selected.items.length-1?"none":"1px solid "+line,display:"flex",justifyContent:"space-between",gap:12}}><div><div style={{fontSize:12,fontWeight:600}}>{it.product}</div><div style={{fontSize:10,color:muted,marginTop:4}}>{it.variant} · {it.quantity} {it.unit}</div></div><div style={{fontSize:11,textAlign:"right"}}>{it.unitPrice?money(Number(it.unitPrice)*Number(it.quantity)):"—"}</div></div>)}</div></div>
   <div style={{display:"flex",justifyContent:"space-between",padding:"14px 0",borderBottom:"1px solid "+line,marginTop:8}}><span style={{fontSize:12,color:muted}}>Transaction total</span><strong>{selected.amount?money(selected.amount):"—"}</strong></div>
   {selected.type==="Sale"&&<div style={{marginTop:14,padding:13,background:"#F8FAFC",borderRadius:9}}><div style={{display:"flex",justifyContent:"space-between",marginBottom:8}}><span style={{fontSize:11,color:muted}}>Amount paid</span><strong style={{fontSize:12}}>{money(selected.paid||0)}</strong></div><div style={{display:"flex",justifyContent:"space-between",marginBottom:8}}><span style={{fontSize:11,color:muted}}>Outstanding</span><strong style={{fontSize:12,color:(selected.amount-(selected.paid||0))>0?"#1E293B":"#2563EB"}}>{money(Math.max(0,selected.amount-(selected.paid||0)))}</strong></div><Pill color={paymentColor(selected.paymentStatus)[0]} bg={paymentColor(selected.paymentStatus)[1]}>{selected.paymentStatus||"Unpaid"}</Pill></div>}
   {selected.payments&&selected.payments.length>0&&<div style={{marginTop:14}}><strong style={{fontSize:12}}>Payment history</strong><div style={{marginTop:8,border:"1px solid "+line,borderRadius:8,overflow:"hidden"}}>{selected.payments.map((p,i)=><div key={i} style={{display:"flex",justifyContent:"space-between",padding:10,borderBottom:i===selected.payments!.length-1?"none":"1px solid "+line,fontSize:10}}><span>{p.date} · {p.method}</span><strong>{money(p.amount)}</strong></div>)}</div></div>}{(selected.note||selected.reason)&&<div style={{marginTop:14,fontSize:11,color:muted}}>Notes / reason: {selected.note||selected.reason}</div>}
   {selected.status==="Voided"&&<div style={{marginTop:14,padding:12,background:"#F8FAFC",borderRadius:8,fontSize:11,color:muted}}>Void reason: {selected.voidReason}</div>}
   <div style={{display:"flex",justifyContent:"end",gap:8,flexWrap:"wrap",marginTop:20}}><button className="txn-btn" onClick={()=>setModal("")}>Close</button></div>
  </div></Modal>}
  {modal==="payment"&&selected&&<Modal onClose={()=>setModal("details")}><div style={{padding:22}}><h2 style={{fontSize:19,fontWeight:500,margin:"0 0 6px"}}>Add Payment</h2><p style={{fontSize:11,color:muted,margin:"0 0 18px"}}>{selected.id} · Outstanding {money(selected.amount-(selected.paid||0))}</p><Field label="Payment amount" required><input className="txn-input" type="number" min="0" max={selected.amount-(selected.paid||0)} placeholder="Enter amount" value={amountPaid} onChange={e=>setAmountPaid(e.target.value)}/></Field><div style={{marginTop:12}}><Field label="Payment method"><select className="txn-select" value={paymentMethod} onChange={e=>setPaymentMethod(e.target.value)}><option>Cash</option><option>Bank transfer</option><option>Mobile money</option><option>Other</option></select></Field></div><div style={{display:"flex",justifyContent:"end",gap:8,marginTop:20}}><button className="txn-btn" onClick={()=>setModal("details")}>Cancel</button><button className="txn-btn primary" onClick={addPayment}>Save Payment</button></div></div></Modal>}
  {modal==="void"&&selected&&<Modal onClose={()=>setModal("details")}><div style={{padding:22}}><h2 style={{fontSize:19,fontWeight:500,margin:"0 0 6px"}}>Void Transaction</h2><p style={{fontSize:11,color:muted,margin:"0 0 16px"}}>Voiding a posted transaction requires authorization and a reason. A real system must also reverse its stock movement safely.</p><Field label="Void reason" required><textarea className="txn-textarea" rows={3} placeholder="Explain why this transaction is being voided" value={voidReason} onChange={e=>setVoidReason(e.target.value)}/></Field><div style={{display:"flex",justifyContent:"end",gap:8,marginTop:18}}><button className="txn-btn" onClick={()=>setModal("details")}>Cancel</button><button className="txn-btn" style={{background:"#1E293B",color:"#FFFFFF",borderColor:"#1E293B"}} disabled={!voidReason.trim()} onClick={voidTransaction}>Confirm Void</button></div></div></Modal>}
  {toast&&<div role="status" style={{position:"fixed",bottom:22,right:22,zIndex:10010,background:"#1E293B",color:"#FFFFFF",padding:"12px 16px",borderRadius:9,fontSize:11,boxShadow:"0 8px 28px rgba(0,0,0,.18)"}}>{toast}</div>}
 </div>
}

