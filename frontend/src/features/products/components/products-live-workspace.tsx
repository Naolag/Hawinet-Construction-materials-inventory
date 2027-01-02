"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { backendApi } from "@/lib/supabase/backend-api";
import { loadProductVariants, type ProductRow, type Product, type Variant, type VariantAttribute } from "./catalog-data";

import { categoryLabel, categoryPath, isCategoryWithin, orderedCategories, rootCategoryId, subcategoriesFor, type CategoryNode as Category } from "@/features/categories/category-tree";
type Attribute = { attribute_id: string; name: string };
type InventoryOwner = { product_id: string | null; product_variant_id: string | null; is_active: boolean };
type ProductFormValue = { name: string; category_id: string; brand: string; description: string; withVariants: boolean };
type Dialog = "add" | "edit" | "details" | "variant" | "variant-details" | "edit-value" | "status" | null;
const msg = (e: unknown) => e instanceof Error ? e.message : "Request failed.";
const normal = (s: string) => s.trim().toLowerCase();
const signature = (entries: [string,string][]) => JSON.stringify(entries.map(([k,v])=>[k,normal(v)]).sort(([a],[b])=>a.localeCompare(b)));

function Button({children,onClick,primary=false,disabled=false,type="button",className="",label}: {children:ReactNode;onClick?:()=>void;primary?:boolean;disabled?:boolean;type?:"button"|"submit";className?:string;label?:string}) {
  return <button aria-label={label} type={type} className={`catalog-button ${primary?"primary":""} ${className}`} disabled={disabled} onClick={onClick}>{children}</button>;
}
function Badge({active}:{active:boolean}) {return <span className={`catalog-badge ${active?"active":""}`}><i/>{active?"Active":"Inactive"}</span>;}
function Field({label,children,hint}:{label:string;children:ReactNode;hint?:string}) {return <label className="catalog-field"><span>{label}</span>{children}{hint&&<small>{hint}</small>}</label>;}
function Empty({title,description,action}:{title:string;description:string;action?:ReactNode}) {return <div className="catalog-empty"><div className="catalog-empty-icon">P</div><h3>{title}</h3><p>{description}</p>{action}</div>;}
function Modal({title,subtitle,children,onClose,footer,busy=false,nested=false}:{title:string;subtitle:string;children:ReactNode;onClose:()=>void;footer:ReactNode;busy?:boolean;nested?:boolean}) {
  const ref=useRef<HTMLDivElement>(null), close=useRef(onClose), locked=useRef(busy);
  close.current=onClose;locked.current=busy;
  useEffect(()=>{
    const previous=document.activeElement as HTMLElement|null, old=document.body.style.overflow;
    document.body.style.overflow="hidden";ref.current?.focus();
    function key(e:KeyboardEvent){const dialogs=document.querySelectorAll('[data-catalog-dialog]');if(dialogs[dialogs.length-1]!==ref.current)return;
      if(e.key==="Escape"&&!locked.current){e.preventDefault();e.stopImmediatePropagation();close.current();}
      if(e.key==="Tab"){const els=ref.current?.querySelectorAll<HTMLElement>('button:not(:disabled),input:not(:disabled),select:not(:disabled),textarea:not(:disabled),[tabindex="0"]');if(!els?.length)return;const first=els[0],last=els[els.length-1];if(e.shiftKey&&(document.activeElement===first||document.activeElement===ref.current)){e.preventDefault();last.focus();}else if(!e.shiftKey&&document.activeElement===last){e.preventDefault();first.focus();}}
    }
    document.addEventListener("keydown",key,true);return()=>{document.body.style.overflow=old;document.removeEventListener("keydown",key,true);previous?.focus();};
  },[]);
  if(typeof document==="undefined")return null;
  return createPortal(<div className={`catalog-modal-backdrop ${nested?"nested":""}`} onMouseDown={e=>{if(e.target===e.currentTarget&&!busy)onClose();}}><div ref={ref} data-catalog-dialog tabIndex={-1} role="dialog" aria-modal="true" aria-label={title} className="catalog-modal"><header><div><h2>{title}</h2><p>{subtitle}</p></div><Button className="compact" onClick={onClose} disabled={busy}>Close</Button></header><div className="catalog-modal-body">{children}</div><footer>{footer}</footer></div></div>,document.body);
}

function ProductForm({product,categories,onSave,onClose,busy,error}:{product?:Product;categories:Category[];onSave:(f:ProductFormValue)=>void;onClose:()=>void;busy:boolean;error:string}) {
  const [form,setForm]=useState<ProductFormValue>({name:product?.name??"",category_id:product?.category_id??"",brand:product?.brand??"",description:product?.description??"",withVariants:false});
  const update=<K extends keyof ProductFormValue>(key:K,value:ProductFormValue[K])=>setForm(f=>({...f,[key]:value}));
  const mainCategoryId=rootCategoryId(categories,form.category_id)??form.category_id;
  const subcategories=subcategoriesFor(categories,mainCategoryId);
  const locked=!!product&&(product.variantState!=="ready"||!!product.variants.length);
  const submit=(e:FormEvent)=>{e.preventDefault();if(!busy&&form.name.trim()&&form.category_id)onSave(form);};
  return <Modal title={product?"Edit Product":"Add Product"} subtitle="Define the parent product. Stock is managed separately." busy={busy} onClose={onClose} footer={<><Button onClick={onClose} disabled={busy}>Cancel</Button><button form="catalog-product-form" type="submit" className="catalog-button primary" disabled={busy||!form.name.trim()||!form.category_id}>{busy?"Saving…":product?"Save Changes":"Add Product"}</button></>}>
    <form id="catalog-product-form" className="catalog-form" onSubmit={submit}>
      <Field label="Product Name *"><input required value={form.name} onChange={e=>update("name",e.target.value)} placeholder="e.g. Portland Cement"/></Field>
      <Field label="Category *" hint={locked?"Category is locked because variant data must be preserved.":undefined}>
        <select required disabled={locked||busy} value={mainCategoryId} onChange={e=>update("category_id",e.target.value)}>
          <option value="">Select a category</option>
          {!categories.some(c=>c.category_id===mainCategoryId)&&mainCategoryId&&<option value={mainCategoryId}>Current category (unavailable)</option>}
          {categories.filter(c=>!c.parent_category_id).map(c=><option key={c.category_id} value={c.category_id}>{c.name}</option>)}
        </select>
      </Field>
      {mainCategoryId&&subcategories.length>0&&<Field label="Subcategory (optional)" hint="None keeps this product directly in the main category. Variants always use main-category attributes.">
        <select disabled={locked||busy} value={form.category_id===mainCategoryId?"":form.category_id} onChange={e=>update("category_id",e.target.value||mainCategoryId)}>
          <option value="">None</option>
          {subcategories.map(c=><option key={c.category_id} value={c.category_id}>{categoryPath(categories,c.category_id)?.slice(1).map(n=>n.name).join(" / ")}</option>)}
        </select>
      </Field>}
      <Field label="Brand (optional)"><input value={form.brand} onChange={e=>update("brand",e.target.value)} placeholder="e.g. Dangote"/></Field>
      <Field label="Description (optional)"><textarea value={form.description} onChange={e=>update("description",e.target.value)} placeholder="Add useful product information…"/></Field>
      {!product&&<label className="catalog-checkbox"><input type="checkbox" checked={form.withVariants} onChange={e=>update("withVariants",e.target.checked)}/><span>Add variants after creating this product<small>Optional. You can also add variants later.</small></span></label>}
      {error&&<div className="catalog-error" role="alert">{error}</div>}
    </form>
  </Modal>;
}

export default function ProductsLiveWorkspace() {
  const root=useRef<HTMLDivElement>(null);
  const [width,setWidth]=useState(928),[categories,setCategories]=useState<Category[]>([]),[products,setProducts]=useState<Product[]>([]),[owners,setOwners]=useState<InventoryOwner[]>([]);
  const [loading,setLoading]=useState(true),[busy,setBusy]=useState(false),[error,setError]=useState(""),[toast,setToast]=useState("");
  const [query,setQuery]=useState(""),[category,setCategory]=useState(""),[status,setStatus]=useState("active"),[page,setPage]=useState(1);
  const [selected,setSelected]=useState<string|null>(null),[view,setView]=useState<"products"|"variants">("products"),[dialog,setDialog]=useState<Dialog>(null),[menu,setMenu]=useState<string|null>(null);
  const [variantQuery,setVariantQuery]=useState(""),[variantId,setVariantId]=useState<string|null>(null),[attrs,setAttrs]=useState<Attribute[]>([]),[attrsLoading,setAttrsLoading]=useState(false),[attrsError,setAttrsError]=useState("");
  const [values,setValues]=useState<Record<string,string>>({}),[attributeOpen,setAttributeOpen]=useState(false),[attributeName,setAttributeName]=useState(""),[attributeError,setAttributeError]=useState("");
  const [editField,setEditField]=useState<VariantAttribute|null>(null),[editValue,setEditValue]=useState("");
  const load=useCallback(async()=>{
    setLoading(true);setError("");
    try{
      const [categoryRows,productRows,inventory]=await Promise.all([backendApi<Category[]>("/categories"),backendApi<ProductRow[]>("/products?include_inactive=true"),backendApi<InventoryOwner[]>("/inventory/items?include_inactive=true")]);
      const rows=await Promise.all(productRows.map(p=>loadProductVariants(p,backendApi)));
      setCategories(categoryRows);setProducts(rows);setOwners(inventory);
      return rows;
    }catch(e){setError(msg(e));return null;}finally{setLoading(false);}
  },[]);
  useEffect(()=>{void load();},[load]);
  useEffect(()=>{if(!root.current)return;const observer=new ResizeObserver(entries=>setWidth(entries[0].contentRect.width));observer.observe(root.current);return()=>observer.disconnect();},[]);
  useEffect(()=>{if(!toast)return;const t=setTimeout(()=>setToast(""),4500);return()=>clearTimeout(t);},[toast]);
  const product=products.find(p=>p.product_id===selected), variant=product?.variants.find(v=>v.product_variant_id===variantId);
  const categoryName=(id:string)=>categoryLabel(categories,id);
  const attributeRootId=product?rootCategoryId(categories,product.category_id):null;
  const attributeRoot=categories.find(c=>c.category_id===attributeRootId);
  const productName=(p:Product)=>p.name??"Unnamed product";
  const baseInventory=!!product&&owners.some(i=>i.product_id===product.product_id);
  const narrow=width<570, pageSize=narrow?4:7;
  const filtered=products.filter(p=>(status==="all"||(status==="active")===!!p.is_active)&&(!category||isCategoryWithin(categories,p.category_id,category))&&normal(`${p.name??""} ${p.brand??""} ${categoryName(p.category_id)}`).includes(normal(query)));
  const pageCount=Math.max(1,Math.ceil(filtered.length/pageSize)),currentPage=Math.min(page,pageCount),visible=filtered.slice((currentPage-1)*pageSize,currentPage*pageSize);
  const activeCount=products.filter(p=>p.is_active).length;
  const listVariants=product?.variants.filter(v=>normal(v.attributes.map(a=>a.attribute_name+" "+a.value).join(" ")).includes(normal(variantQuery)))??[];
  const clear=()=>{setQuery("");setCategory("");setStatus("active");setPage(1);};
  const close=()=>{if(!busy){setDialog(null);setError("");}};
  const open=(d:Dialog,p:Product)=>{setSelected(p.product_id);setDialog(d);setMenu(null);setError("");};
  const showVariants=(p:Product)=>{setSelected(p.product_id);setView("variants");setDialog(null);setMenu(null);setVariantQuery("");setError("");};
  const fetchAttrs=useCallback(async(id:string)=>{setAttrsLoading(true);setAttrsError("");try{setAttrs(await backendApi<Attribute[]>(`/categories/${id}/attributes`));}catch(e){setAttrs([]);setAttrsError(msg(e));}finally{setAttrsLoading(false);}},[]);
  const openVariant=(p:Product,repair?:Variant)=>{if(!p.is_active||p.variantState!=="ready")return;setSelected(p.product_id);setView("variants");setVariantId(repair?.product_variant_id??null);setValues({});setAttrs([]);setError("");setAttributeOpen(false);setDialog("variant");void fetchAttrs(rootCategoryId(categories,p.category_id)??p.category_id);};
  const candidateValues=useMemo(()=>{const map=new Map<string,Set<string>>();for(const p of products.filter(p=>!!attributeRootId&&rootCategoryId(categories,p.category_id)===attributeRootId))for(const v of p.variants)for(const a of v.attributes){if(!map.has(a.attribute_id))map.set(a.attribute_id,new Set());map.get(a.attribute_id)?.add(a.value);}return map;},[products,categories,attributeRootId]);
  async function saveProduct(form:ProductFormValue){
    if(busy)return;setBusy(true);setError("");
    try{
      const editing=dialog==="edit"&&product;
      const body={name:form.name.trim(),brand:form.brand.trim()||null,description:form.description.trim()||null,...(!editing||editing.category_id!==form.category_id?{category_id:form.category_id}:{})};
      const saved=await backendApi<ProductRow>(editing?`/products/${editing.product_id}`:"/products",{method:editing?"PATCH":"POST",body:JSON.stringify(body)});
      const newRow:Product=editing?{...editing,...saved}:{...saved,variants:[],variantState:saved.is_active?"ready":"inactive"};
      setProducts(prev=>editing?prev.map(p=>p.product_id===saved.product_id?newRow:p):[newRow,...prev]);
      setSelected(saved.product_id);setDialog(null);setToast(editing?"Product updated.":"Product created.");
      if(!editing&&form.withVariants&&newRow.variantState==="ready")openVariant(newRow);
      // The server has already confirmed the creation. Refresh on the next page visit,
      // rather than risking duplicate POSTs if a follow-up list request fails.
    }catch(e){setError(msg(e));}finally{setBusy(false);}
  }
  async function toggleProduct(){
    if(!product||busy)return;setBusy(true);setError("");
    try{
      let saved:ProductRow;
      if(product.is_active){await backendApi<void>(`/products/${product.product_id}`,{method:"DELETE"});saved={...product,is_active:false};}
      else saved=await backendApi<ProductRow>(`/products/${product.product_id}`,{method:"PATCH",body:JSON.stringify({is_active:true})});
      // Reactivation must reload historical variants instead of treating this product as new.
      const refreshed=await loadProductVariants(saved,backendApi);
      setProducts(prev=>prev.map(p=>p.product_id===product.product_id?refreshed:p));
      setToast(product.is_active?"Product deactivated.":"Product activated.");setDialog(null);
    }catch(e){setError(msg(e));}finally{setBusy(false);}
  }
  async function createVariant(){
    if(!product||busy)return;const entries=Object.entries(values).filter(([id,v])=>attrs.some(a=>a.attribute_id===id)&&v.trim()).map(([id,v])=>[id,v.trim()] as [string,string]);
    if(!entries.length){setError("Choose at least one category attribute value.");return;}
    if(variantId&&entries.length!==1){setError("Choose one defining attribute to complete this existing variant.");return;}
    if(product.variants.some(v=>v.product_variant_id!==variantId&&signature(v.attributes.map(a=>[a.attribute_id,a.value]))===signature(entries))){setError("This combination already exists. Choose different attribute values.");return;}
    setBusy(true);setError("");
    try{
      let created:Variant;
      if(variantId&&variant){
        const saved=await backendApi<VariantAttribute>(`/variants/${variantId}/attributes`,{method:"POST",body:JSON.stringify({attribute_id:entries[0][0],value:entries[0][1]})});
        created={...variant,attributes:[saved]};
      }else{
        const saved=await backendApi<Omit<Variant,"attributes">>(`/products/${product.product_id}/variants`,{method:"POST",body:JSON.stringify({attributes:entries.map(([attribute_id,value])=>({attribute_id,value}))})});
        // A successful POST is final even if the subsequent read fails. Never retry it automatically.
        setDialog(null);setToast("Variant created.");setView("variants");
        try{created={...saved,attributes:await backendApi<VariantAttribute[]>(`/variants/${saved.product_variant_id}/attributes`)};}
        catch{await load();return;}
      }
      setProducts(prev=>prev.map(p=>p.product_id===product.product_id?{...p,variants:variantId?p.variants.map(v=>v.product_variant_id===variantId?created:v):[...p.variants,created]}:p));
      setDialog(null);setToast(variantId?"Variant completed.":"Variant created.");setView("variants");setVariantId(null);
    }catch(e){setError(msg(e));}finally{setBusy(false);}
  }
  async function addAttribute(){
    if(!product||!attributeRootId||!attributeName.trim()||busy)return;setBusy(true);setAttributeError("");
    try{const attr=await backendApi<Attribute>(`/categories/${attributeRootId}/attributes/by-name`,{method:"POST",body:JSON.stringify({name:attributeName.trim()})});setAttrs(prev=>prev.some(a=>a.attribute_id===attr.attribute_id)?prev:[...prev,attr]);setAttributeName("");setAttributeOpen(false);setToast("Attribute created. Your variant selections are preserved.");}
    catch(e){setAttributeError(msg(e));}finally{setBusy(false);}
  }
  async function saveValue(){
    if(!product||!variant||!editField||!editValue.trim()||busy)return;setBusy(true);setError("");
    try{const updated=await backendApi<VariantAttribute>(`/variants/${variant.product_variant_id}/attributes/${editField.variant_attribute_id}`,{method:"PATCH",body:JSON.stringify({value:editValue.trim()})});setProducts(prev=>prev.map(p=>p.product_id===product.product_id?{...p,variants:p.variants.map(v=>v.product_variant_id===variant.product_variant_id?{...v,attributes:v.attributes.map(a=>a.variant_attribute_id===updated.variant_attribute_id?updated:a)}:v)}:p));setDialog("variant-details");setToast("Variant value updated.");}
    catch(e){setError(msg(e));}finally{setBusy(false);}
  }
  const canAddVariant=(p:Product)=>!!p.is_active&&p.variantState==="ready"&&!owners.some(i=>i.product_id===p.product_id);
  const actionMenu=(p:Product)=> <div role="menu" className="catalog-action-menu"><Button onClick={()=>open("details",p)}>View Details</Button><Button onClick={()=>open("edit",p)}>Edit Product</Button><Button onClick={()=>showVariants(p)}>{p.variants.length?"Manage Variants":"View Variants"}</Button><Button onClick={()=>open("status",p)}>{p.is_active?"Deactivate":"Activate"}</Button></div>;
  return <div className="catalog-root" ref={root}>
    {!dialog&&error&&<p className="catalog-error" role="alert">{error} <Button onClick={()=>void load()} disabled={loading}>Retry</Button></p>}
    {view==="products"?<>
      <header className="catalog-head"><div><h1>Products</h1><p>Manage your construction materials and product variants.</p></div><Button primary onClick={()=>{setSelected(null);setDialog("add");setError("");}} disabled={loading||!categories.length}>Add Product</Button></header>
      <section className="catalog-panel catalog-summary" aria-label="Product summary"><span>Total Products</span><strong>{loading?"—":activeCount}</strong><small>Active parent products in your catalog</small></section>
      <section className="catalog-panel" aria-label="Product catalog">
        <div className="catalog-panel-head"><div><h2>Product catalog <span className="catalog-count">{activeCount}</span></h2><p>Parent products only. Manage variants from each product.</p></div></div>
        <div className="catalog-filters"><input aria-label="Search products" placeholder="Search products or brands…" value={query} onChange={e=>{setQuery(e.target.value);setPage(1);}}/><select aria-label="Category" value={category} onChange={e=>{setCategory(e.target.value);setPage(1);}}><option value="">All categories</option>{orderedCategories(categories).map(c=><option key={c.category_id} value={c.category_id}>{categoryName(c.category_id)}</option>)}</select><select aria-label="Product status" value={status} onChange={e=>{setStatus(e.target.value);setPage(1);}}><option value="active">Active</option><option value="inactive">Inactive</option><option value="all">All statuses</option></select><Button className="text-button" onClick={clear}>Clear filters</Button></div>
        {(query||category||status!=="active")&&<p className="catalog-match" aria-live="polite">{filtered.length} matching products</p>}
        {loading?<div role="status" className="catalog-loading"><p>Loading products…</p>{[0,1,2,3,4].map(i=><div key={i}/>)}</div>:error&&!products.length?<Empty title="Could not load catalog" description="Retry to fetch the products." action={<Button primary onClick={()=>void load()}>Retry</Button>}/>:!visible.length?<Empty title={!products.length?"No products yet":"No products found"} description={!products.length?"Create your first parent product to start organizing your catalog.":"Try a different search term or clear the filters."} action={<Button primary disabled={!products.length&&!categories.length} onClick={!products.length?()=>setDialog("add"):clear}>{!products.length?"Add Product":"Clear filters"}</Button>}/>:narrow?<div className="catalog-mobile-list">{visible.map(p=><article key={p.product_id}><div className="catalog-card-top"><div><button className="catalog-name" onClick={()=>open("details",p)}>{productName(p)}</button><small>{p.brand||"No brand specified"}</small></div><span className="catalog-category">{categoryName(p.category_id)}</span></div><div className="catalog-card-actions">{(p.variants.length>0||p.variantState==="error")&&<Button onClick={()=>showVariants(p)} className="text-accent">View Variants</Button>}<Button onClick={()=>open("details",p)}>View Details</Button><Button label={"Actions for "+productName(p)} onClick={()=>setMenu(menu===p.product_id?null:p.product_id)}>•••</Button></div>{menu===p.product_id&&actionMenu(p)}</article>)}</div>:<div className="catalog-table-wrap"><table className="catalog-table"><thead><tr><th scope="col">Product</th><th scope="col">Category</th><th scope="col">Actions</th></tr></thead><tbody>{visible.map(p=><tr key={p.product_id}><td><button className="catalog-name" onClick={()=>open("details",p)}>{productName(p)}</button><small>{p.brand||"No brand specified"}{!p.is_active&&" · Inactive"}</small></td><td><span className="catalog-category">{categoryName(p.category_id)}</span></td><td><div className="catalog-row-actions">{(p.variants.length>0||p.variantState==="error")&&<Button onClick={()=>showVariants(p)} className="compact text-accent">View Variants</Button>}<Button className="compact" onClick={()=>setMenu(menu===p.product_id?null:p.product_id)} label={"Actions for "+productName(p)}>Actions</Button></div>{menu===p.product_id&&actionMenu(p)}</td></tr>)}</tbody></table></div>}
        <footer className="catalog-pagination"><span>{filtered.length?`Showing ${(currentPage-1)*pageSize+1}–${Math.min(currentPage*pageSize,filtered.length)} of ${filtered.length} products`:"0 products"}</span><div><Button disabled={currentPage===1||loading} onClick={()=>setPage(p=>p-1)}>Previous</Button><span>{currentPage} / {pageCount}</span><Button disabled={currentPage>=pageCount||loading} onClick={()=>setPage(p=>p+1)}>Next</Button></div></footer>
      </section>
    </>:product&&<>
      <div><Button onClick={()=>{setView("products");setDialog(null);setError("");}}>Back to Products</Button></div>
      <header className="catalog-head"><div><h1>Product Variants</h1><p>Manage attribute combinations for this parent product.</p></div><Button primary disabled={!canAddVariant(product)} onClick={()=>openVariant(product)}>Add Variant</Button></header>
      <div className="catalog-panel catalog-parent"><div><span>PARENT PRODUCT · {product.product_id}</span><h2>{productName(product)}</h2><p>{product.brand||"No brand"} · {categoryName(product.category_id)}</p></div><div><Badge active={!!product.is_active}/><Button onClick={()=>setDialog("details")}>Product Details</Button></div></div>
      {baseInventory&&<p className="catalog-note">This product already holds base inventory. Use a separate product for variants.</p>}
      <section className="catalog-panel"><div className="catalog-filters variant-filters"><input aria-label="Search variants" placeholder="Search attribute values…" value={variantQuery} onChange={e=>setVariantQuery(e.target.value)}/></div>
        {product.variantState==="inactive"?<Empty title="Variants unavailable for inactive products" description="Existing variants are preserved. Activate this product to view or manage them." action={<Button onClick={()=>setDialog("status")}>Activate Product</Button>}/>:product.variantState==="error"?<Empty title="Could not load variants" description={product.variantError??"Retry to fetch the existing variants."} action={<Button onClick={()=>void load()} disabled={loading}>Retry</Button>}/>:!listVariants.length?<Empty title={product.variants.length?"No matching variants":"No variants available"} description={product.variants.length?"Try another attribute value.":"Add attribute combinations to create this product’s first variant."} action={<Button primary disabled={!canAddVariant(product)} onClick={()=>openVariant(product)}>Add Variant</Button>}/>:<div className="catalog-table-wrap"><table className="catalog-table variant-table"><thead><tr><th>Variant attributes</th><th>Status</th><th>Actions</th></tr></thead><tbody>{listVariants.map(v=><tr key={v.product_variant_id}><td><div className="catalog-attribute-pills">{v.attributes.map(a=><span key={a.variant_attribute_id}><em>{a.attribute_name}: </em>{a.value}</span>)}</div><small>{v.product_variant_id}</small></td><td>{v.attributes.length?<span className="catalog-badge active">Configured</span>:<span className="catalog-badge">Incomplete</span>}</td><td><div className="catalog-row-actions"><Button onClick={()=>{setVariantId(v.product_variant_id);setDialog("variant-details");setError("");}}>View Details</Button><Button disabled={!product.is_active} onClick={()=>{if(v.attributes.length){setVariantId(v.product_variant_id);setDialog("variant-details");setError("");}else openVariant(product,v);}}>{v.attributes.length?"Edit":"Complete variant"}</Button></div></td></tr>)}</tbody></table></div>}
        <div className="catalog-variant-foot">{product.variantState==="ready"?`${listVariants.length} variants · Never listed as separate parent products`:"Variant count unavailable"}</div>
      </section>
    </>}
    {(dialog==="add"||dialog==="edit")&&<ProductForm key={dialog+(selected??"")} product={dialog==="edit"?product:undefined} categories={categories} onSave={form=>void saveProduct(form)} onClose={close} busy={busy} error={error}/>}
    {dialog==="details"&&product&&<Modal title="Product Details" subtitle={product.product_id+" · Parent product"} onClose={close} footer={<><Button onClick={()=>setDialog("edit")}>Edit Product</Button><Button primary onClick={()=>product.variantState!=="ready"||product.variants.length?showVariants(product):openVariant(product)} disabled={product.variantState==="ready"&&!product.variants.length&&!canAddVariant(product)}>{product.variantState!=="ready"?"View Variants":product.variants.length?"Manage Variants":"Add Variant"}</Button></>}>
      <div className="catalog-details-head"><h3>{productName(product)}</h3><Badge active={!!product.is_active}/></div><div className="catalog-detail-grid"><div><small>Brand</small>{product.brand||"Not specified"}</div><div><small>Category</small>{categoryName(product.category_id)}</div></div><div><small className="catalog-label">Description</small><p className="catalog-description">{product.description||"No description added."}</p></div><div className="catalog-note">{product.variantState==="ready"?`${product.variants.length} configured variants. Parent product information is shared across all variants.`:product.variantState==="inactive"?"Variant data is unavailable while this product is inactive. Existing variants are preserved.":"Variant data could not be loaded. Open View Variants to retry."}</div><div><Button onClick={()=>setDialog("status")}>{product.is_active?"Deactivate Product":"Activate Product"}</Button></div>
    </Modal>}
    {dialog==="status"&&product&&<Modal title={product.is_active?"Deactivate Product?":"Activate Product?"} subtitle={productName(product)} busy={busy} onClose={close} footer={<><Button onClick={close} disabled={busy}>Cancel</Button><Button primary disabled={busy} onClick={()=>void toggleProduct()}>{busy?"Saving…":product.is_active?"Deactivate":"Activate"}</Button></>}><p className="catalog-description">{product.is_active?"The product will be hidden from the active catalog. Inventory and transaction history are preserved. Deactivate active inventory first.":"The product will return to the active catalog if its category is active."}</p>{error&&<p className="catalog-error" role="alert">{error}</p>}</Modal>}
    {dialog==="variant"&&product&&<Modal title={variantId?"Complete Variant":"Add Variant"} subtitle={`${productName(product)} · ${product.brand||"No brand"} · ${categoryName(product.category_id)}`} busy={busy} onClose={close} footer={<><Button disabled={busy} onClick={close}>Cancel</Button><Button primary disabled={busy||attrsLoading||!!attrsError||!Object.values(values).some(v=>v.trim())} onClick={()=>void createVariant()}>{busy?"Saving…":variantId?"Complete Variant":"Add Variant"}</Button></>}>
      <p className="catalog-description muted">Attributes are defined by {attributeRoot?.name??"the main category"} and shared with its subcategories. Enter or choose at least one value; the variant is identified by its combination.</p>
      {attrsLoading&&<p role="status">Loading attributes…</p>}{attrsError&&<div className="catalog-error" role="alert">{attrsError}<Button onClick={()=>void fetchAttrs(attributeRootId??product.category_id)}>Retry</Button></div>}
      {attrs.map(a=><Field key={a.attribute_id} label={a.name}><input list={`catalog-values-${a.attribute_id}`} placeholder={`Enter or select ${a.name.toLowerCase()}`} value={values[a.attribute_id]??""} onChange={e=>{setValues(v=>({...v,[a.attribute_id]:e.target.value}));setError("");}}/><datalist id={`catalog-values-${a.attribute_id}`}>{[...(candidateValues.get(a.attribute_id)??[])].map(v=><option key={v} value={v}/>)}</datalist></Field>)}
      <div><Button className="text-accent" disabled={attrsLoading||busy||!attributeRootId} onClick={()=>{setAttributeName("");setAttributeError("");setAttributeOpen(true);}}>+ Create Attribute</Button></div>{error&&<p className="catalog-error" role="alert">{error}</p>}
    </Modal>}
    {attributeOpen&&product&&dialog==="variant"&&<Modal nested title="Create Attribute" subtitle={`Add an optional attribute to ${attributeRoot?.name??"the main category"} and its subcategories.`} busy={busy} onClose={()=>{if(!busy)setAttributeOpen(false);}} footer={<><Button disabled={busy} onClick={()=>setAttributeOpen(false)}>Cancel</Button><Button primary disabled={busy||!attributeName.trim()} onClick={()=>void addAttribute()}>{busy?"Saving…":"Create Attribute"}</Button></>}><Field label="Attribute Name *"><input value={attributeName} onChange={e=>setAttributeName(e.target.value)} placeholder="e.g. Finish"/></Field><p className="catalog-description muted">Attribute values are recorded on variants. Add the value in the variant form after creating the attribute.</p>{attributeError&&<p role="alert" className="catalog-error">{attributeError}</p>}</Modal>}
    {dialog==="variant-details"&&product&&variant&&<Modal title="Variant Details" subtitle={productName(product)+" · "+variant.product_variant_id} onClose={close} footer={<Button onClick={close}>Close</Button>}>
      {variant.attributes.length?variant.attributes.map(a=><div key={a.variant_attribute_id} className="catalog-value-row"><div><small>{a.attribute_name}</small><span>{a.value}</span></div><Button disabled={!product.is_active} onClick={()=>{setEditField(a);setEditValue(a.value);setError("");setDialog("edit-value");}}>Edit value</Button></div>):<><p>This variant is missing defining attributes.</p><Button primary disabled={!product.is_active} onClick={()=>openVariant(product,variant)}>Complete variant</Button></>}
    </Modal>}
    {dialog==="edit-value"&&product&&variant&&editField&&<Modal title="Edit Variant" subtitle={productName(product)+" · "+editField.attribute_name} busy={busy} onClose={()=>{if(!busy)setDialog("variant-details");}} footer={<><Button disabled={busy} onClick={()=>setDialog("variant-details")}>Cancel</Button><Button primary disabled={busy||!editValue.trim()} onClick={()=>void saveValue()}>{busy?"Saving…":"Save Changes"}</Button></>}><Field label={editField.attribute_name+" *"}><input value={editValue} onChange={e=>setEditValue(e.target.value)}/></Field><p className="catalog-description muted">The backend protects variants with transaction history and duplicate attribute combinations. Each attribute is saved independently.</p>{error&&<p role="alert" className="catalog-error">{error}</p>}</Modal>}
    {toast&&typeof document!=="undefined"&&createPortal(<div role="status" className="catalog-toast">{toast}</div>,document.body)}
  </div>;
}
