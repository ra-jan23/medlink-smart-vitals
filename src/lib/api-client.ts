"use client";

import { storedToken } from "@/lib/session-token";

// ---------------------------------------------------------------------------
// Client fetch wrapper for all /api calls. Attaches the stored bearer session
// token when present so authentication works even where cookies are blocked
// (cross-site preview iframes); same-origin cookies continue to flow as the
// primary mechanism during normal browsing.
// ---------------------------------------------------------------------------

export async function apiFetch(input: string, init: RequestInit = {}): Promise<Response> {
  const headers = new Headers(init.headers ?? undefined);
  const token = storedToken();
  if (token) headers.set("Authorization", `Bearer ${token}`);
  return fetch(input, {
    ...init,
    headers,
    credentials: init.credentials ?? "same-origin",
  });
}
