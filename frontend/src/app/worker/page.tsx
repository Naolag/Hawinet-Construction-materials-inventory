"use client";

import { useCallback, useEffect, useState } from "react";
import { Clock3, LogOut, RefreshCw, ShieldAlert } from "lucide-react";
import { Brand } from "@/components/layout/sidebar";
import { backendApi } from "@/lib/supabase/backend-api";
import { createClient } from "@/lib/supabase/client";
import WorkerInventory from "@/features/workers/components/worker-inventory";
import TransactionsLiveWorkspace from "@/features/transactions/components/transactions-live-workspace";

const messages = {
  pending: [
    "Waiting for manager approval",
    "Your request is with the manager. Sales will open here once approved.",
  ],
  rejected: ["Request declined", "Contact your manager if you believe this was a mistake."],
  revoked: ["Sales access revoked", "Your manager has removed your sales access. Contact them for help."],
  unregistered: [
    "No worker request found",
    "Check that you used your registered email or contact your manager.",
  ],
  offline: ["Unable to check access", "Reconnect and try again. You can also sign out and sign in again."],
  loading: ["Checking access…", ""],
};
type Status = keyof typeof messages | "approved";

export default function Worker() {
  const [status, setStatus] = useState<Status>("loading");
  const [tab, setTab] = useState<"sales" | "inventory">("sales");
  const [email, setEmail] = useState("");
  const [error, setError] = useState("");
  const check = useCallback(async () => {
    try {
      const result = await backendApi<{ status: Status }>("/account/access");
      setStatus(
        result.status === "approved" || Object.hasOwn(messages, result.status)
          ? result.status
          : "unregistered",
      );
    } catch {
      setStatus("offline");
    }
  }, []);
  useEffect(() => {
    void createClient()
      .auth.getSession()
      .then(({ data }) => setEmail(data.session?.user.email ?? ""));
    void check();
    const timer = setInterval(() => {
      if (!document.hidden) void check();
    }, 30000);
    const denied = () => {
      setStatus("loading");
      void check();
    };
    window.addEventListener("focus", check);
    window.addEventListener("hawinet:access-changed", denied);
    return () => {
      clearInterval(timer);
      window.removeEventListener("focus", check);
      window.removeEventListener("hawinet:access-changed", denied);
    };
  }, [check]);
  async function logout() {
    const { error } = await createClient().auth.signOut({ scope: "local" });
    if (error) return setError("Could not sign out. Please retry.");
    window.location.replace("/login");
  }
  return (
    <div className="sales-shell">
      <header className="sales-top">
        <Brand />
        <span className="worker-role">Worker</span>
        <span className="sales-user">{email}</span>
        <button className="small-action" onClick={logout}>
          <LogOut size={15} />
          Sign out
        </button>
      </header>
      {error && (
        <p role="alert" className="auth-alert">
          {error}
        </p>
      )}
      {status === "approved" ? (
        <div className="sales-body">
          <nav aria-label="Worker workspace" className="worker-tabs">
            <button aria-current={tab === "sales" ? "page" : undefined} onClick={() => setTab("sales")}>
              Sales
            </button>
            <button
              aria-current={tab === "inventory" ? "page" : undefined}
              onClick={() => setTab("inventory")}
            >
              Inventory
            </button>
          </nav>
          {tab === "sales" ? <TransactionsLiveWorkspace worker /> : <WorkerInventory />}
        </div>
      ) : (
        <section className="access-message" aria-live="polite">
          {status === "pending" || status === "loading" ? <Clock3 size={32} /> : <ShieldAlert size={32} />}
          <h1>{messages[status][0]}</h1>
          <p>{messages[status][1]}</p>
          {status !== "loading" && (
            <button className="small-action" onClick={check}>
              <RefreshCw size={15} />
              Check status
            </button>
          )}
        </section>
      )}
    </div>
  );
}
