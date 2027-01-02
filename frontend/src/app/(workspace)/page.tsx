"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { UserRoundCheck, ChevronRight } from "lucide-react";
import LiveBusinessOverview from "@/features/reports/components/live-business-overview";
import { backendApi } from "@/lib/supabase/backend-api";

export default function Page() {
  const [pending, setPending] = useState<number | null>(null);
  useEffect(() => {
    async function refresh() {
      try {
        const data = await backendApi<{ pending: number }>("/workers/pending-count");
        setPending(data.pending);
      } catch {
        setPending(null);
      }
    }
    void refresh();
    const timer = setInterval(() => {
      if (!document.hidden) void refresh();
    }, 30000);
    window.addEventListener("focus", refresh);
    return () => {
      clearInterval(timer);
      window.removeEventListener("focus", refresh);
    };
  }, []);
  return (
    <>
      <Link href="/employees" className="worker-inbox">
        <UserRoundCheck size={20} />
        <span aria-live="polite">
          {pending === null
            ? "Worker approvals"
            : pending === 0
              ? "No pending worker requests"
              : pending === 1
                ? "1 worker awaiting approval"
                : pending + " workers awaiting approval"}
        </span>
        <strong>Review workers</strong>
        <ChevronRight size={17} />
      </Link>
      <LiveBusinessOverview />
    </>
  );
}
