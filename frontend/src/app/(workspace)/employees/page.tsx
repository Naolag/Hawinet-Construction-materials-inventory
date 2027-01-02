"use client";

import { useCallback, useEffect, useState } from "react";
import { Check, RefreshCw, UserRound, X } from "lucide-react";
import { backendApi } from "@/lib/supabase/backend-api";

type Decision = "approved" | "rejected" | "revoked";
type Worker = {
  user_id: string;
  full_name: string;
  email: string;
  status: Decision | "pending";
  requested_at: string;
  decided_at: string | null;
  revision: number;
};

export default function Employees() {
  const [workers, setWorkers] = useState<Worker[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const load = useCallback(async () => {
    try {
      setWorkers(await backendApi<Worker[]>("/workers"));
      setError("");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not load requests.");
    } finally {
      setLoading(false);
    }
  }, []);
  useEffect(() => {
    void load();
    const timer = setInterval(() => {
      if (!document.hidden) void load();
    }, 30000);
    return () => clearInterval(timer);
  }, [load]);
  async function decide(worker: Worker, status: Decision) {
    if (busy) return;
    if (
      status !== "approved" &&
      !window.confirm(
        (status === "revoked"
          ? "Revoke sales access for "
          : "Reject the request from ") +
          worker.email +
          "?",
      )
    )
      return;
    setBusy(worker.user_id);
    setMessage("");
    setError("");
    try {
      await backendApi("/workers/" + worker.user_id, {
        method: "PATCH",
        body: JSON.stringify({ status, revision: worker.revision }),
      });
      setMessage(
        worker.full_name +
          " · " +
          (status === "approved"
            ? "Sales access granted"
            : status === "rejected"
              ? "Request declined"
              : "Sales access revoked"),
      );
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not update access.");
    } finally {
      setBusy("");
    }
  }
  const pending = workers.filter((w) => w.status === "pending");
  const history = workers.filter((w) => w.status !== "pending");
  function row(worker: Worker) {
    return (
      <article className="access-row" key={worker.user_id}>
        <span className="person-badge">
          <UserRound size={19} />
        </span>
        <div className="identity">
          <strong>{worker.full_name}</strong>
          <span>{worker.email}</span>
          <small>
            {worker.status === "pending" ? "Requested" : "Reviewed"}{" "}
            {new Date(worker.decided_at ?? worker.requested_at).toLocaleString(
              undefined,
              { timeZone: "Africa/Addis_Ababa" },
            )}
          </small>
        </div>
        <span className={"worker-state " + worker.status}>{worker.status}</span>
        <div className="review-actions">
          {worker.status === "pending" && (
            <button
              className="small-action"
              disabled={!!busy}
              onClick={() => decide(worker, "rejected")}
            >
              <X size={15} />
              Reject
            </button>
          )}
          {worker.status === "approved" ? (
            <button
              className="small-action revoke"
              disabled={!!busy}
              onClick={() => decide(worker, "revoked")}
            >
              Revoke access
            </button>
          ) : (
            <button
              className="small-action grant"
              disabled={!!busy || !worker.email}
              onClick={() => decide(worker, "approved")}
            >
              <Check size={15} />
              {worker.status === "pending" ? "Approve" : "Grant access"}
            </button>
          )}
        </div>
      </article>
    );
  }
  return (
    <section className="employee-access">
      <header>
        <div>
          <h1>Employee Management</h1>
          <p>
            Approve workers for sales, payments and customer returns. Only
            managers can manage stock and staff.
          </p>
        </div>
        <button className="small-action" disabled={!!busy} onClick={load}>
          <RefreshCw size={15} />
          Refresh
        </button>
      </header>
      {error && (
        <p className="auth-alert" role="alert">
          {error}
        </p>
      )}
      {message && (
        <p role="status" className="access-notice">
          {message}
        </p>
      )}
      {loading ? (
        <p>Loading requests…</p>
      ) : !error || workers.length > 0 ? (
        <>
          <section className="access-panel">
            <h2>
              Pending approval <span>{pending.length}</span>
            </h2>
            {pending.length ? pending.map(row) : <p>No pending requests.</p>}
          </section>
          <section className="access-panel">
            <h2>
              Reviewed workers <span>{history.length}</span>
            </h2>
            {history.length ? (
              history.map(row)
            ) : (
              <p>Approved, rejected and revoked accounts will appear here.</p>
            )}
          </section>
        </>
      ) : null}
    </section>
  );
}
