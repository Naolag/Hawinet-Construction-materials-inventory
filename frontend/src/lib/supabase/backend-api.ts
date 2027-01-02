import { createClient } from "@/lib/supabase/client";

export async function backendApi<T>(
  path: string,
  init: RequestInit = {},
): Promise<T> {
  const baseUrl = process.env.NEXT_PUBLIC_API_BASE_URL?.replace(/\/+$/, "");
  if (!baseUrl) throw new Error("Backend API URL is not configured.");

  const { data, error } = await createClient().auth.getSession();
  if (error || !data.session)
    throw new Error("Sign in again to use the backend.");

  const response = await fetch(`${baseUrl}/api/v1${path}`, {
    ...init,
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${data.session.access_token}`,
      ...init.headers,
    },
  });

  if (path.startsWith("/sales/") && [401, 403].includes(response.status)) {
    window.dispatchEvent(new Event("hawinet:access-changed"));
  }
  if (response.status === 204) return undefined as T;
  const payload = await response.json().catch(() => null);
  if (payload === null)
    throw new Error(
      `Backend response unavailable (HTTP ${response.status}). Check history before retrying.`,
    );
  if (!response.ok) {
    const message = Array.isArray(payload.detail)
      ? payload.detail.map((issue: { msg: string }) => issue.msg).join(" ")
      : payload.detail;
    throw new BackendError(
      typeof message === "string" ? message : "Backend request failed.",
      response.status,
    );
  }
  return payload as T;
}

class BackendError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}

// Keep only a digest and request ID across reloads. A lost response can be
// retried with the same key, even when the browser never received a document ID.
export async function submitOnce<T>(path: string, body: object): Promise<T> {
  const { data } = await createClient().auth.getSession();
  if (!data.session) throw new Error("Sign in again.");
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(JSON.stringify(body)),
  );
  const storageKey = `hawinet:${data.session.user.id}:${path}:${Array.from(new Uint8Array(digest)).join("-")}`;
  const request_id = sessionStorage.getItem(storageKey) ?? crypto.randomUUID();
  sessionStorage.setItem(storageKey, request_id);
  try {
    const result = await backendApi<T>(path, {
      method: "POST",
      body: JSON.stringify({ ...body, request_id }),
    });
    sessionStorage.removeItem(storageKey);
    return result;
  } catch (err) {
    if (
      err instanceof BackendError &&
      [400, 401, 403, 404, 409, 422].includes(err.status)
    ) {
      sessionStorage.removeItem(storageKey);
      throw err;
    }
    throw new Error(
      "Submission unconfirmed. Check history or retry with the same details in this tab.",
    );
  }
}
