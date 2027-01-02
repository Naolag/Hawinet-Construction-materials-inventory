"use client";

import { useCallback, useEffect, useState, type ReactNode } from "react";
import { backendApi } from "@/lib/supabase/backend-api";
import { categoryLabel, categoryPath, orderedCategories, rootCategoryId, type CategoryNode } from "../category-tree";

type Category = CategoryNode & {
  description: string | null;
  created_at: string;
};
type CategoryAttribute = { attribute_id: string; name: string };
const inputStyle: React.CSSProperties = {
  width: "100%",
  boxSizing: "border-box",
  padding: "10px 12px",
  border: "1px solid #cbd5e1",
  borderRadius: 8,
  font: "inherit",
};

export default function CategoriesLivePage() {
  const [categories, setCategories] = useState<Category[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [editing, setEditing] = useState<Category | null>(null);
  const [formOpen, setFormOpen] = useState(false);
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [parentId, setParentId] = useState("");
  const [query, setQuery] = useState("");
  const [attributeCategory, setAttributeCategory] = useState<Category | null>(null);
  const [attributes, setAttributes] = useState<CategoryAttribute[]>([]);
  const [attributesLoading,setAttributesLoading] = useState(false);
  const [attributeError,setAttributeError] = useState("");
  const [newAttribute, setNewAttribute] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      setCategories(await backendApi<Category[]>("/categories"));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load categories.");
    } finally {
      setLoading(false);
    }
  }, []);
  useEffect(() => {
    void load();
  }, [load]);

  function open(category?: Category, parent?: Category) {
    setEditing(category ?? null);
    setName(category?.name ?? "");
    setDescription(category?.description ?? "");
    setParentId(category?.parent_category_id ?? parent?.category_id ?? "");
    setError("");
    setFormOpen(true);
  }
  async function save() {
    if (!name.trim() || busy) return;
    setBusy(true);
    setError("");
    try {
      const body = { name: name.trim(), description: description.trim() || null };
      if (editing)
        await backendApi(`/categories/${editing.category_id}`, {
          method: "PATCH",
          body: JSON.stringify(body),
        });
      else await backendApi("/categories", {
        method: "POST",
        body: JSON.stringify({ ...body, parent_category_id: parentId || null }),
      });
      setEditing(null);
      setFormOpen(false);
      setName("");
      setDescription("");
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save category.");
    } finally {
      setBusy(false);
    }
  }
  async function showAttributes(category: Category) {
    setAttributeCategory(category);
    setAttributes([]);
    setNewAttribute("");
    setAttributeError("");
    setAttributesLoading(true);
    try {
      setAttributes(await backendApi<CategoryAttribute[]>(`/categories/${category.category_id}/attributes`));
    } catch (err) {
      setAttributeError(err instanceof Error ? err.message : "Could not load category attributes.");
    } finally {
      setAttributesLoading(false);
    }
  }
  async function addAttribute() {
    if (!attributeCategory || attributeCategory.parent_category_id || !newAttribute.trim() || busy) return;
    setBusy(true);
    setAttributeError("");
    try {
      await backendApi(`/categories/${attributeCategory.category_id}/attributes/by-name`, {
        method: "POST",
        body: JSON.stringify({ name: newAttribute.trim() }),
      });
      setNewAttribute("");
      setAttributes(
        await backendApi<CategoryAttribute[]>(`/categories/${attributeCategory.category_id}/attributes`),
      );
    } catch (err) {
      setAttributeError(err instanceof Error ? err.message : "Could not add category attribute.");
    } finally {
      setBusy(false);
    }
  }

  const ordered = orderedCategories(categories);
  const filtered = ordered.filter((category) =>
    `${categoryLabel(categories,category.category_id)} ${category.description ?? ""}`.toLowerCase().includes(query.toLowerCase()),
  );
  const attributeRoot = attributeCategory ? categories.find(c => c.category_id === rootCategoryId(categories, attributeCategory.category_id)) : undefined;
  return (
    <main className="demo-live-workspace" style={{ maxWidth: 1100, margin: "0 auto", color: "#1e293b" }}>
      <header
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          gap: 12,
          flexWrap: "wrap",
          marginBottom: 20,
        }}
      >
        <div>
          <h1 style={{ margin: 0, fontSize: 28, fontWeight: 500 }}>Categories</h1>
          <p style={{ color: "#64748b" }}>Manage categories, subcategories and their shared attributes.</p>
        </div>
        <button className="live-primary" onClick={() => open()}>Add Category</button>
      </header>
      {error && (
        <p role="alert" style={{ color: "#991b1b" }}>
          {error}
        </p>
      )}
      <input
        style={{ ...inputStyle, maxWidth: 420, marginBottom: 14 }}
        placeholder="Search categories"
        value={query}
        onChange={(event) => setQuery(event.target.value)}
      />
      <section
        style={{ border: "1px solid #e2e8f0", borderRadius: 12, background: "white", overflow: "auto" }}
      >
        {loading ? (
          <p style={{ padding: 20 }}>Loading categories…</p>
        ) : (
          <table style={{ width: "100%", minWidth: 650, borderCollapse: "collapse" }}>
            <thead>
              <tr>
                {["Category", "Description", "Created", "Actions"].map((label) => (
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
              {filtered.map((category) => (
                <tr key={category.category_id}>
                  <td style={{ padding: 12, paddingLeft: 12 + 18 * Math.min(5, (categoryPath(categories,category.category_id)?.length ?? 1)-1), borderBottom: "1px solid #f1f5f9" }}>
                    <strong>{category.parent_category_id ? "↳ " : ""}{category.name}</strong>
                    {category.parent_category_id && <small style={{display:"block",color:"#64748b",fontSize:11,marginTop:3}}>{categoryLabel(categories,category.parent_category_id)}</small>}
                  </td>
                  <td style={{ padding: 12, borderBottom: "1px solid #f1f5f9" }}>
                    {category.description || "—"}
                  </td>
                  <td style={{ padding: 12, borderBottom: "1px solid #f1f5f9" }}>
                    {new Date(category.created_at).toLocaleDateString()}
                  </td>
                  <td style={{ padding: 12, borderBottom: "1px solid #f1f5f9", whiteSpace: "nowrap" }}>
                    <button onClick={() => open(category)}>Edit</button>{" "}
                    <button onClick={() => void showAttributes(category)}>{category.parent_category_id ? "Inherited attributes" : "Attributes"}</button>{" "}
                    <button onClick={() => open(undefined,category)}>Add subcategory</button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
      {formOpen && (
        <Dialog title={editing ? "Edit Category" : parentId ? "Add Subcategory" : "Add Category"} close={() => { if (!busy) setFormOpen(false); }}>
          {error && <p role="alert" style={{color:"#991b1b"}}>{error}</p>}
          {!editing ? <label style={{ display: "block", margin: "12px 0" }}>
            Parent category
            <select style={inputStyle} value={parentId} onChange={e=>setParentId(e.target.value)} disabled={busy}>
              <option value="">None — main category</option>
              {ordered.map(c=><option key={c.category_id} value={c.category_id}>{categoryLabel(categories,c.category_id)}</option>)}
            </select>
          </label> : <p style={{color:"#64748b"}}>Parent: {editing.parent_category_id ? categoryLabel(categories,editing.parent_category_id) : "None — main category"}</p>}
          <label style={{ display: "block", margin: "12px 0" }}>
            Name
            <input style={inputStyle} value={name} onChange={(event) => setName(event.target.value)} />
          </label>
          <label style={{ display: "block", margin: "12px 0" }}>
            Description
            <textarea
              style={inputStyle}
              value={description}
              onChange={(event) => setDescription(event.target.value)}
            />
          </label>
          <button disabled={busy || !name.trim()} onClick={() => void save()}>
            {busy ? "Saving…" : "Save category"}
          </button>
        </Dialog>
      )}
      {attributeCategory && (
        <Dialog title={`${attributeCategory.name} attributes`} close={() => { if (!busy && !attributesLoading) setAttributeCategory(null); }}>
          {attributeCategory.parent_category_id && <p style={{color:"#64748b"}}>Inherited from {attributeRoot?.name ?? "the main category"}. Subcategories do not own attributes; manage them on the main category.</p>}
          {attributeError && <p role="alert" style={{color:"#991b1b"}}>{attributeError}</p>}
          {attributesLoading ? <p role="status">Loading attributes…</p> : !attributes.length && !attributeError ? <p>No attributes assigned.</p> : null}
          <ul>
            {attributes.map((attribute) => (
              <li key={attribute.attribute_id}>{attribute.name}</li>
            ))}
          </ul>
          {!attributeCategory.parent_category_id && <>
          <label style={{ display: "block", margin: "12px 0" }}>
            Add existing or new attribute
            <input
              style={inputStyle}
              value={newAttribute}
              onChange={(event) => setNewAttribute(event.target.value)}
            />
          </label>
          <button disabled={busy || attributesLoading || !newAttribute.trim()} onClick={() => void addAttribute()}>
            Assign attribute
          </button>
          </>}
        </Dialog>
      )}
    </main>
  );
}

function Dialog({ title, close, children }: { title: string; close: () => void; children: ReactNode }) {
  return (
    <div
      role="presentation"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) close();
      }}
      style={{
        position: "fixed",
        inset: 0,
        background: "#0f172a66",
        display: "grid",
        placeItems: "center",
        padding: 16,
        zIndex: 1000,
      }}
    >
      <section
        role="dialog"
        aria-modal="true"
        aria-label={title}
        style={{
          width: "min(520px, 100%)",
          background: "white",
          borderRadius: 12,
          padding: 22,
          maxHeight: "90vh",
          overflow: "auto",
        }}
      >
        <div style={{ display: "flex", justifyContent: "space-between" }}>
          <h2>{title}</h2>
          <button onClick={close}>Close</button>
        </div>
        {children}
      </section>
    </div>
  );
}
