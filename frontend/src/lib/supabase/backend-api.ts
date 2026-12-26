import { createClient } from "@/lib/supabase/client";

export async function backendApi<T>(path: string, init: RequestInit = {}): Promise<T> {
  const baseUrl = process.env.NEXT_PUBLIC_API_BASE_URL?.replace(/\/+$/, "");
  if (!baseUrl) throw new Error("Backend API URL is not configured.");

  const { data, error } = await createClient().auth.getSession();
  if (error || !data.session) throw new Error("Sign in again to use the backend.");

  const response = await fetch(`${baseUrl}/api/v1${path}`, {
    ...init,
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${data.session.access_token}`,
      ...init.headers,
    },
  });

  if (response.status === 204) return undefined as T;
  const payload = await response.json();
  if (!response.ok) {
    throw new Error(typeof payload.detail === "string" ? payload.detail : "Backend request failed.");
  }
  return payload as T;
}
