"use client";

// ---------------------------------------------------------------------------
// Bearer-token store for restricted browser contexts. The sandbox preview
// panel embeds the app in a cross-site iframe, where browsers drop
// SameSite=Lax cookies as third-party cookies — the login response's signed
// session token is kept here instead and attached by apiFetch() as an
// Authorization header, which is not subject to cookie policies.
// Cookies keep working (and stay httpOnly) for normal top-level browsing.
// ---------------------------------------------------------------------------

const KEY = "sv.auth.token";

export function storeToken(token: string | null | undefined): void {
  try {
    if (token) window.localStorage.setItem(KEY, token);
    else window.localStorage.removeItem(KEY);
  } catch {
    /* storage unavailable (e.g. strict private mode) — cookie fallback still applies */
  }
}

export function storedToken(): string | null {
  try {
    return window.localStorage.getItem(KEY);
  } catch {
    return null;
  }
}
