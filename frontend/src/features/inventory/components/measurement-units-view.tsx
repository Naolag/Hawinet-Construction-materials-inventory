"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { backendApi } from "@/lib/supabase/backend-api";

type UnitCategory = {
  category_id: string;
  name: string;
  default_unit_id: string;
};

type MeasurementUnit = {
  unit_id: string;
  name: string;
  symbol: string;
  category_id: string | null;
  created_at: string;
  is_active: boolean;
};

export default function MeasurementUnitsView() {
  const [units, setUnits] = useState<MeasurementUnit[]>([]);
  const [categories, setCategories] = useState<UnitCategory[]>([]);
  const [query, setQuery] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [modalOpen, setModalOpen] = useState(false);
  const [error, setError] = useState("");
  const [editing, setEditing] = useState<MeasurementUnit | null>(null);
  const [name, setName] = useState("");
  const [symbol, setSymbol] = useState("");
  const [categoryId, setCategoryId] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const [unitRows, categoryRows] = await Promise.all([
        backendApi<MeasurementUnit[]>("/measurement-units"),
        backendApi<UnitCategory[]>("/measurement-units/categories"),
      ]);
      setUnits(unitRows);
      setCategories(categoryRows);
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : "Could not load measurement units.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  const categoryNames = useMemo(
    () => new Map(categories.map((category) => [category.category_id, category.name])),
    [categories],
  );
  const filtered = units.filter((unit) =>
    `${unit.name} ${unit.symbol} ${categoryNames.get(unit.category_id ?? "") ?? ""}`
      .toLowerCase().includes(query.toLowerCase()),
  );

  function open(unit?: MeasurementUnit) {
    setModalOpen(true);
    setEditing(unit ?? null);
    setName(unit?.name ?? "");
    setSymbol(unit?.symbol ?? "");
    setCategoryId(unit?.category_id ?? "");
    setError("");
  }

  async function save() {
    if (!name.trim() || !symbol.trim() || (!editing && !categoryId)) return;
    setSaving(true);
    setError("");
    try {
      if (editing) {
        await backendApi<MeasurementUnit>(`/measurement-units/${editing.unit_id}`, {
          method: "PATCH",
          body: JSON.stringify({ name: name.trim(), symbol: symbol.trim() }),
        });
      } else {
        await backendApi<MeasurementUnit>("/measurement-units", {
          method: "POST",
          body: JSON.stringify({ name: name.trim(), symbol: symbol.trim(), category_id: categoryId }),
        });
      }
      setModalOpen(false);
      setEditing(null);
      await load();
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : "Could not save the measurement unit.");
    } finally {
      setSaving(false);
    }
  }

  async function deactivate(unit: MeasurementUnit) {
    if (!window.confirm(`Deactivate ${unit.name}?`)) return;
    setError("");
    try {
      await backendApi<void>(`/measurement-units/${unit.unit_id}`, { method: "DELETE" });
      await load();
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : "Could not deactivate the unit.");
    }
  }

  return (
    <>
      <div className="im-head">
        <div><h1 className="im-title">Measurement Units</h1><p className="im-sub">Maintain shared units and their measurement categories.</p></div>
        <button className="im-btn primary" onClick={() => open()}>＋ Add Measurement Unit</button>
      </div>
      <nav className="im-back-nav"><a href="/inventory">← Back to Inventory Management</a><span>Measurement Units</span></nav>
      <p className="im-callout">Units can be used together for an inventory item only when they belong to the same measurement category.</p>
      {error && <p className="im-callout" role="alert">{error}</p>}
      <section className="im-panel">
        <div className="im-panel-head"><div><h2 className="im-panel-title">Measurement Unit Directory</h2><p className="im-panel-sub">Loaded from the backend; categories and unit IDs are included.</p></div></div>
        <div className="im-tools"><input className="im-input im-search" placeholder="Search unit, symbol or category..." value={query} onChange={(event) => setQuery(event.target.value)} /><button className="im-btn" onClick={() => setQuery("")}>Clear</button></div>
        {loading ? <div className="im-empty">Loading measurement units…</div> : (
          <div className="im-table-wrap"><table className="im-table" style={{ minWidth: 620 }}>
            <thead><tr><th>UNIT</th><th>SYMBOL</th><th>CATEGORY</th><th>CREATED</th><th>ACTIONS</th></tr></thead>
            <tbody>{filtered.map((unit) => <tr key={unit.unit_id}>
              <td><span className="im-primary-cell">{unit.name}</span><span className="im-secondary">{unit.unit_id}</span></td>
              <td>{unit.symbol}</td>
              <td>{categoryNames.get(unit.category_id ?? "") ?? "Uncategorized"}</td>
              <td>{new Date(unit.created_at).toLocaleDateString()}</td>
              <td><button className="im-link" onClick={() => open(unit)}>Edit</button><button className="im-link" onClick={() => void deactivate(unit)}>Deactivate</button></td>
            </tr>)}{filtered.length === 0 && <tr><td colSpan={5}>No measurement units found.</td></tr>}</tbody>
          </table></div>
        )}
      </section>
      {modalOpen && (
        <div className="im-modal-bg" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) setModalOpen(false); }}>
          <section className="im-modal" role="dialog" aria-modal="true" aria-labelledby="unit-modal-title">
            <div className="im-modal-head"><strong id="unit-modal-title">{editing ? "Edit Measurement Unit" : "Add Measurement Unit"}</strong><button className="im-btn" onClick={() => setModalOpen(false)}>✕</button></div>
            <div className="im-modal-body">
              <label className="im-field">Unit name<input value={name} onChange={(event) => setName(event.target.value)} /></label>
              <label className="im-field">Unit symbol<input value={symbol} onChange={(event) => setSymbol(event.target.value)} /></label>
              {!editing && <label className="im-field full">Measurement category<select value={categoryId} onChange={(event) => setCategoryId(event.target.value)}><option value="">Choose a category</option>{categories.map((category) => <option key={category.category_id} value={category.category_id}>{category.name}</option>)}</select></label>}
              {editing && <p className="im-callout">Category: {categoryNames.get(editing.category_id ?? "") ?? "Uncategorized"}. Category assignment is fixed after creation.</p>}
              {error && <p className="im-callout" role="alert">{error}</p>}
            </div>
            <div className="im-modal-foot"><button className="im-btn" onClick={() => { setModalOpen(false); setEditing(null); setName(""); setError(""); }}>Cancel</button><button className="im-btn primary" disabled={saving || !name.trim() || !symbol.trim() || (!editing && !categoryId)} onClick={() => void save()}>{saving ? "Saving…" : "Save unit"}</button></div>
          </section>
        </div>
      )}
    </>
  );
}
