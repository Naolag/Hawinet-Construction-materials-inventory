"use client";

import { useCallback, useEffect, useMemo, useState, type CSSProperties } from "react";
import { backendApi } from "@/lib/supabase/backend-api";

type Category = { category_id: string; name: string; description: string | null };
type ProductRow = {
  product_id: string;
  category_id: string;
  name: string | null;
  brand: string | null;
  description: string | null;
  is_active: boolean | null;
  deleted_at: string | null;
};
type VariantRow = { product_variant_id: string; product_id: string };
type VariantAttribute = {
  variant_attribute_id: string;
  attribute_id: string;
  attribute_name: string;
  value: string;
};
type Attribute = { attribute_id: string; name: string };
type ProductView = ProductRow & { variants: Array<VariantRow & { attributes: VariantAttribute[] }> };

const panel: CSSProperties = {
  background: "white",
  border: "1px solid #e2e8f0",
  borderRadius: 12,
  padding: 20,
};
const input: CSSProperties = {
  width: "100%",
  padding: "10px 12px",
  border: "1px solid #cbd5e1",
  borderRadius: 8,
  font: "inherit",
  boxSizing: "border-box",
};

export default function ProductsLiveWorkspace() {
  const [categories, setCategories] = useState<Category[]>([]);
  const [products, setProducts] = useState<ProductView[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState<ProductView | null>(null);
  const [dialog, setDialog] = useState<"product" | "variant" | "attribute" | "">("");
  const [editing, setEditing] = useState<ProductView | null>(null);
  const [name, setName] = useState("");
  const [brand, setBrand] = useState("");
  const [description, setDescription] = useState("");
  const [categoryId, setCategoryId] = useState("");
  const [repairId, setRepairId] = useState("");
  const [attributeName, setAttributeName] = useState("");
  const [attributeValues, setAttributeValues] = useState<Record<string, string>>({});

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const [categoryRows, productRows] = await Promise.all([
        backendApi<Category[]>("/categories"),
        backendApi<ProductRow[]>("/products?include_inactive=true"),
      ]);
      const expanded = await Promise.all(
        productRows.map(async (product) => {
          const variants = product.is_active
            ? await backendApi<VariantRow[]>(`/products/${product.product_id}/variants`)
            : [];
          const withAttributes = await Promise.all(
            variants.map(async (variant) => ({
              ...variant,
              attributes: await backendApi<VariantAttribute[]>(
                `/variants/${variant.product_variant_id}/attributes`,
              ),
            })),
          );
          return { ...product, variants: withAttributes };
        }),
      );
      setCategories(categoryRows);
      setProducts(expanded);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load products.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const categoryById = useMemo(
    () => new Map(categories.map((category) => [category.category_id, category.name])),
    [categories],
  );
  const filtered = products.filter((product) =>
    `${product.name ?? ""} ${product.brand ?? ""} ${categoryById.get(product.category_id) ?? ""}`
      .toLowerCase()
      .includes(query.toLowerCase()),
  );
  const message = (value: string) => setError(value);

  function openProduct(product?: ProductView) {
    setEditing(product ?? null);
    setName(product?.name ?? "");
    setBrand(product?.brand ?? "");
    setDescription(product?.description ?? "");
    setCategoryId(product?.category_id ?? categories[0]?.category_id ?? "");
    setError("");
    setDialog("product");
  }

  async function saveProduct() {
    if (!name.trim() || !categoryId) return;
    setBusy(true);
    setError("");
    try {
      const body = {
        name: name.trim(),
        brand: brand.trim() || null,
        description: description.trim() || null,
        category_id: categoryId,
      };
      if (editing)
        await backendApi(`/products/${editing.product_id}`, { method: "PATCH", body: JSON.stringify(body) });
      else await backendApi("/products", { method: "POST", body: JSON.stringify(body) });
      setDialog("");
      await load();
    } catch (err) {
      message(err instanceof Error ? err.message : "Could not save product.");
    } finally {
      setBusy(false);
    }
  }

  async function setProductActive(product: ProductView, active: boolean) {
    setBusy(true);
    setError("");
    try {
      if (active)
        await backendApi(`/products/${product.product_id}`, {
          method: "PATCH",
          body: JSON.stringify({ is_active: true }),
        });
      else await backendApi<void>(`/products/${product.product_id}`, { method: "DELETE" });
      await load();
    } catch (err) {
      message(err instanceof Error ? err.message : "Could not update product status.");
    } finally {
      setBusy(false);
    }
  }

  async function createVariant() {
    if (!selected) return;
    setBusy(true);
    setError("");
    try {
      const attrs = await backendApi<Attribute[]>(`/categories/${selected.category_id}/attributes`);
      if (!attrs.length) throw new Error("Add at least one attribute to this category first.");
      const values = Object.entries(attributeValues).filter(([, value]) => value.trim());
      if (!values.length || values.some(([id]) => !attrs.some((attribute) => attribute.attribute_id === id)))
        throw new Error("Choose a value for at least one category attribute.");
      if (repairId) {
        if (values.length !== 1)
          throw new Error("Choose one defining attribute to complete this existing variant.");
        await backendApi(`/variants/${repairId}/attributes`, {
          method: "POST",
          body: JSON.stringify({ attribute_id: values[0][0], value: values[0][1].trim() }),
        });
      } else
        await backendApi(`/products/${selected.product_id}/variants`, {
          method: "POST",
          body: JSON.stringify({
            attributes: values.map(([attribute_id, value]) => ({ attribute_id, value: value.trim() })),
          }),
        });
      setDialog("");
      setAttributeValues({});
      setSelected(null);
      await load();
    } catch (err) {
      message(err instanceof Error ? err.message : "Could not save variant.");
    } finally {
      setBusy(false);
    }
  }

  async function editVariantAttribute(variant: VariantRow, attribute: VariantAttribute) {
    const value = window.prompt(`Edit ${attribute.attribute_name}`, attribute.value);
    if (value === null || !value.trim()) return;
    setBusy(true);
    setError("");
    try {
      await backendApi(
        `/variants/${variant.product_variant_id}/attributes/${attribute.variant_attribute_id}`,
        { method: "PATCH", body: JSON.stringify({ value: value.trim() }) },
      );
      const refreshed = await backendApi<VariantAttribute[]>(
        `/variants/${variant.product_variant_id}/attributes`,
      );
      setSelected((current) =>
        current
          ? {
              ...current,
              variants: current.variants.map((row) =>
                row.product_variant_id === variant.product_variant_id
                  ? { ...row, attributes: refreshed }
                  : row,
              ),
            }
          : current,
      );
      setProducts((current) =>
        current.map((product) =>
          product.product_id === selected?.product_id
            ? {
                ...product,
                variants: product.variants.map((row) =>
                  row.product_variant_id === variant.product_variant_id
                    ? { ...row, attributes: refreshed }
                    : row,
                ),
              }
            : product,
        ),
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not update variant attribute.");
    } finally {
      setBusy(false);
    }
  }

  async function createAttribute() {
    if (!selected || !attributeName.trim()) return;
    setBusy(true);
    setError("");
    try {
      await backendApi(`/categories/${selected.category_id}/attributes/by-name`, {
        method: "POST",
        body: JSON.stringify({ name: attributeName.trim() }),
      });
      setAttributeName("");
      setDialog("variant");
    } catch (err) {
      message(err instanceof Error ? err.message : "Could not create category attribute.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <main style={{ maxWidth: 1200, margin: "0 auto", padding: "8px 0 40px", color: "#1e293b" }}>
      <header
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          gap: 16,
          flexWrap: "wrap",
          marginBottom: 20,
        }}
      >
        <div>
          <h1 style={{ margin: 0, fontSize: 28, fontWeight: 500 }}>Products</h1>
          <p style={{ color: "#64748b", margin: "8px 0 0" }}>
            Products and variants loaded from the inventory backend.
          </p>
        </div>
        <button
          onClick={() => openProduct()}
          style={{
            ...input,
            width: "auto",
            background: "#2563eb",
            color: "white",
            borderColor: "#2563eb",
            cursor: "pointer",
          }}
        >
          Add Product
        </button>
      </header>
      {error && (
        <p role="alert" style={{ ...panel, borderColor: "#fca5a5", color: "#991b1b" }}>
          {error}
        </p>
      )}
      <section style={panel}>
        <input
          aria-label="Search products"
          placeholder="Search products, brands, or categories"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          style={{ ...input, maxWidth: 420, marginBottom: 16 }}
        />
        {loading ? (
          <p>Loading products…</p>
        ) : filtered.length ? (
          <div style={{ overflowX: "auto" }}>
            <table style={{ width: "100%", borderCollapse: "collapse", minWidth: 650 }}>
              <thead>
                <tr>
                  {["Product", "Category", "Brand", "Variants", "Status", "Actions"].map((label) => (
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
                {filtered.map((product) => (
                  <tr key={product.product_id}>
                    <td style={{ padding: 12, borderBottom: "1px solid #f1f5f9" }}>
                      {product.name ?? "Unnamed product"}
                    </td>
                    <td style={{ padding: 12, borderBottom: "1px solid #f1f5f9" }}>
                      {categoryById.get(product.category_id) ?? "—"}
                    </td>
                    <td style={{ padding: 12, borderBottom: "1px solid #f1f5f9" }}>{product.brand || "—"}</td>
                    <td style={{ padding: 12, borderBottom: "1px solid #f1f5f9" }}>
                      <button onClick={() => setSelected(product)}>{product.variants.length} · Manage</button>
                    </td>
                    <td style={{ padding: 12, borderBottom: "1px solid #f1f5f9" }}>
                      {product.is_active ? "Active" : "Inactive"}
                    </td>
                    <td style={{ padding: 12, borderBottom: "1px solid #f1f5f9", whiteSpace: "nowrap" }}>
                      <button onClick={() => openProduct(product)}>Edit</button>{" "}
                      <button
                        disabled={busy}
                        onClick={() => void setProductActive(product, !product.is_active)}
                      >
                        {product.is_active ? "Deactivate" : "Reactivate"}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p>No products found.</p>
        )}
      </section>
      {selected && (
        <section style={{ ...panel, marginTop: 18 }}>
          <div style={{ display: "flex", justifyContent: "space-between", gap: 12 }}>
            <div>
              <h2 style={{ margin: 0, fontSize: 20 }}>{selected.name} variants</h2>
              <p style={{ color: "#64748b" }}>Attribute values are saved on each variant.</p>
            </div>
            <div>
              <button
                onClick={() => {
                  setRepairId("");
                  setAttributeValues({});
                  setDialog("variant");
                }}
              >
                Add Variant
              </button>{" "}
              <button onClick={() => setSelected(null)}>Close</button>
            </div>
          </div>
          {selected.variants.length === 0 ? (
            <p>No variants configured.</p>
          ) : (
            selected.variants.map((variant) => (
              <div key={variant.product_variant_id} style={{ borderTop: "1px solid #e2e8f0", padding: 12 }}>
                <div
                  style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12 }}
                >
                  <strong>
                    {variant.attributes
                      .map((attribute) => `${attribute.attribute_name}: ${attribute.value}`)
                      .join(" · ") || "No attributes"}
                  </strong>
                  {!variant.attributes.length && (
                    <button
                      onClick={() => {
                        setRepairId(variant.product_variant_id);
                        setAttributeValues({});
                        setDialog("variant");
                      }}
                    >
                      Complete variant
                    </button>
                  )}
                  <span style={{ color: "#64748b", fontSize: 12 }}>
                    {variant.product_variant_id.slice(0, 8)}
                  </span>
                </div>
                {variant.attributes.map((attribute) => (
                  <div
                    key={attribute.variant_attribute_id}
                    style={{
                      display: "flex",
                      justifyContent: "space-between",
                      paddingTop: 8,
                      color: "#64748b",
                    }}
                  >
                    <span>
                      {attribute.attribute_name}: {attribute.value}
                    </span>
                    <button disabled={busy} onClick={() => void editVariantAttribute(variant, attribute)}>
                      Edit value
                    </button>
                  </div>
                ))}
              </div>
            ))
          )}
        </section>
      )}
      {!!dialog && (
        <div
          role="presentation"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) setDialog("");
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
            style={{ ...panel, width: "min(560px, 100%)", maxHeight: "90vh", overflow: "auto" }}
          >
            {dialog === "product" && (
              <>
                <h2>{editing ? "Edit Product" : "Add Product"}</h2>
                <label style={{ display: "block", margin: "12px 0" }}>
                  Name
                  <input style={input} value={name} onChange={(event) => setName(event.target.value)} />
                </label>
                <label style={{ display: "block", margin: "12px 0" }}>
                  Category
                  <select
                    style={input}
                    value={categoryId}
                    onChange={(event) => setCategoryId(event.target.value)}
                  >
                    {categories.map((category) => (
                      <option key={category.category_id} value={category.category_id}>
                        {category.name}
                      </option>
                    ))}
                  </select>
                </label>
                <label style={{ display: "block", margin: "12px 0" }}>
                  Brand
                  <input style={input} value={brand} onChange={(event) => setBrand(event.target.value)} />
                </label>
                <label style={{ display: "block", margin: "12px 0" }}>
                  Description
                  <textarea
                    style={input}
                    value={description}
                    onChange={(event) => setDescription(event.target.value)}
                  />
                </label>
                <button disabled={busy || !name.trim()} onClick={() => void saveProduct()}>
                  {busy ? "Saving…" : "Save product"}
                </button>
              </>
            )}
            {dialog === "variant" && selected && (
              <>
                <h2>{repairId ? "Complete variant" : "Add variant"}</h2>
                <p>{selected.name}</p>
                {error && (
                  <p role="alert" style={{ color: "#991b1b" }}>
                    {error}
                  </p>
                )}
                <VariantFields
                  key={selected.product_id}
                  categoryId={selected.category_id}
                  values={attributeValues}
                  onChange={setAttributeValues}
                  onCreateAttribute={() => {
                    setError("");
                    setDialog("attribute");
                  }}
                />
                <button disabled={busy} onClick={() => void createVariant()}>
                  {busy ? "Saving…" : "Save variant"}
                </button>
              </>
            )}
            {dialog === "attribute" && (
              <>
                <h2>Create Category Attribute</h2>
                <label style={{ display: "block", margin: "12px 0" }}>
                  Attribute name
                  <input
                    style={input}
                    value={attributeName}
                    onChange={(event) => setAttributeName(event.target.value)}
                  />
                </label>
                <button disabled={busy || !attributeName.trim()} onClick={() => void createAttribute()}>
                  Save attribute
                </button>
              </>
            )}
            {error && dialog !== "variant" && (
              <p role="alert" style={{ color: "#991b1b" }}>
                {error}
              </p>
            )}
            <button style={{ marginLeft: 10 }} onClick={() => setDialog("")}>
              Cancel
            </button>
          </section>
        </div>
      )}
    </main>
  );
}

function VariantFields({
  categoryId,
  values,
  onChange,
  onCreateAttribute,
}: {
  categoryId: string;
  values: Record<string, string>;
  onChange: (values: Record<string, string>) => void;
  onCreateAttribute: () => void;
}) {
  const [attributes, setAttributes] = useState<Attribute[]>([]);
  const [error, setError] = useState("");
  useEffect(() => {
    let active = true;
    backendApi<Attribute[]>(`/categories/${categoryId}/attributes`)
      .then((rows) => {
        if (active) setAttributes(rows);
      })
      .catch((err) => {
        if (active) setError(err instanceof Error ? err.message : "Could not load category attributes.");
      });
    return () => {
      active = false;
    };
  }, [categoryId]);
  return (
    <div>
      {error && <p role="alert">{error}</p>}
      {attributes.map((attribute) => (
        <label key={attribute.attribute_id} style={{ display: "block", margin: "12px 0" }}>
          {attribute.name}
          <input
            style={input}
            value={values[attribute.attribute_id] ?? ""}
            onChange={(event) => onChange({ ...values, [attribute.attribute_id]: event.target.value })}
          />
        </label>
      ))}
      <button onClick={onCreateAttribute}>Create category attribute</button>
    </div>
  );
}
