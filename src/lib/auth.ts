import { createHmac, randomBytes, scryptSync, timingSafeEqual } from "crypto";
import { cookies, headers } from "next/headers";
import { SESSION_SECRET } from "@/lib/env";
import { HttpError } from "@/lib/api";

// ---------------------------------------------------------------------------
// Session handling: stateless HMAC-signed tokens, delivered two ways:
//   1. httpOnly cookies (normal top-level browsing), and
//   2. an `Authorization: Bearer <token>` header returned by the login
//      endpoints and attached by the client's apiFetch() wrapper.
// The bearer path keeps authentication working in restricted contexts —
// e.g. the sandbox preview panel embeds the app in a cross-site iframe where
// browsers drop SameSite=Lax cookies as third-party cookies.
// Separate tokens for clinician sessions and patient-portal sessions.
// ---------------------------------------------------------------------------

export interface SessionUser {
  id: string;
  email: string;
  name: string;
  role: "ADMIN" | "CLINICIAN";
}

export interface PatientSession {
  patientId: string;
  mrn: string;
  name: string;
}

const CLIN_COOKIE = "sv_clinician_session";
const PATIENT_COOKIE = "sv_patient_session";
const MAX_AGE_SEC = 60 * 60 * 24 * 7;

export function hashPassword(pw: string): string {
  const salt = randomBytes(16).toString("hex");
  const hash = scryptSync(pw, salt, 64).toString("hex");
  return `${salt}:${hash}`;
}

export function verifyPassword(pw: string, stored: string): boolean {
  const [salt, hash] = stored.split(":");
  if (!salt || !hash) return false;
  const test = scryptSync(pw, salt, 64);
  const expected = Buffer.from(hash, "hex");
  return expected.length === test.length && timingSafeEqual(expected, test);
}

function sign(body: string): string {
  return createHmac("sha256", SESSION_SECRET).update(body).digest("base64url");
}

export function createToken(payload: Record<string, unknown>): string {
  const body = Buffer.from(JSON.stringify(payload)).toString("base64url");
  return `${body}.${sign(body)}`;
}

/** Signed bearer token for a clinician session (same payload as the cookie). */
export function createClinicianToken(user: SessionUser): string {
  return createToken({ kind: "clinician", ...user, exp: Date.now() + MAX_AGE_SEC * 1000 });
}

/** Signed bearer token for a patient-portal session. */
export function createPatientToken(s: PatientSession): string {
  return createToken({ kind: "patient", ...s, exp: Date.now() + MAX_AGE_SEC * 1000 });
}

/** Parse + validate a raw token string; null when missing/malformed/expired. */
function readPayload(token: string | undefined | null): Record<string, unknown> | null {
  return readToken<Record<string, unknown>>(token);
}

/** Coerce a validated token payload into a clean SessionUser (no kind/exp). */
function toSessionUser(p: Record<string, unknown> | null): SessionUser | null {
  if (!p || typeof p.id !== "string" || typeof p.email !== "string" || typeof p.name !== "string") return null;
  if (p.role !== "ADMIN" && p.role !== "CLINICIAN") return null;
  return { id: p.id, email: p.email, name: p.name, role: p.role };
}

/** Coerce a validated token payload into a clean PatientSession. */
function toPatientSession(p: Record<string, unknown> | null): PatientSession | null {
  if (!p || typeof p.patientId !== "string" || typeof p.mrn !== "string" || typeof p.name !== "string") return null;
  return { patientId: p.patientId, mrn: p.mrn, name: p.name };
}

/**
 * Bearer token from the Authorization header, if one was sent and validates.
 * Tried before cookies so that cookie-blocked contexts still authenticate.
 */
async function bearerPayload(): Promise<Record<string, unknown> | null> {
  try {
    const h = await headers();
    const auth = h.get("authorization");
    if (auth && auth.toLowerCase().startsWith("bearer ")) {
      const raw = auth.slice(7).trim();
      if (raw) return readPayload(raw);
    }
  } catch {
    /* headers() unavailable outside a request scope — fall through */
  }
  return null;
}

export function readToken<T>(token: string | undefined | null): T | null {
  if (!token) return null;
  const [body, sig] = token.split(".");
  if (!body || !sig) return null;
  try {
    const expected = sign(body);
    const a = Buffer.from(sig);
    const b = Buffer.from(expected);
    if (a.length !== b.length || !timingSafeEqual(a, b)) return null;
    const payload = JSON.parse(Buffer.from(body, "base64url").toString());
    if (typeof payload.exp === "number" && payload.exp < Date.now()) return null;
    return payload as T;
  } catch {
    return null;
  }
}

export async function setClinicianSession(user: SessionUser) {
  const jar = await cookies();
  jar.set(CLIN_COOKIE, createToken({ ...user, exp: Date.now() + MAX_AGE_SEC * 1000 }), {
    httpOnly: true,
    sameSite: "lax",
    path: "/",
    maxAge: MAX_AGE_SEC,
  });
}

export async function clearClinicianSession() {
  (await cookies()).delete(CLIN_COOKIE);
}

export async function getClinicianSession(): Promise<SessionUser | null> {
  const bearer = await bearerPayload();
  if (bearer && (bearer.kind === "clinician" || (bearer.kind === undefined && bearer.role !== undefined && bearer.patientId === undefined))) {
    const u = toSessionUser(bearer);
    if (u) return u;
  }
  const jar = await cookies();
  return toSessionUser(readPayload(jar.get(CLIN_COOKIE)?.value));
}

export async function setPatientSession(s: PatientSession) {
  const jar = await cookies();
  jar.set(PATIENT_COOKIE, createToken({ ...s, exp: Date.now() + MAX_AGE_SEC * 1000 }), {
    httpOnly: true,
    sameSite: "lax",
    path: "/",
    maxAge: MAX_AGE_SEC,
  });
}

export async function clearPatientSession() {
  (await cookies()).delete(PATIENT_COOKIE);
}

export async function getPatientSession(): Promise<PatientSession | null> {
  const bearer = await bearerPayload();
  if (bearer && (bearer.kind === "patient" || (bearer.kind === undefined && typeof bearer.patientId === "string"))) {
    const s = toPatientSession(bearer);
    if (s) return s;
  }
  const jar = await cookies();
  return toPatientSession(readPayload(jar.get(PATIENT_COOKIE)?.value));
}

export async function requireClinician(): Promise<SessionUser> {
  const s = await getClinicianSession();
  if (!s) throw new HttpError(401, "Authentication required");
  return s;
}

export async function requireAdmin(): Promise<SessionUser> {
  const s = await requireClinician();
  if (s.role !== "ADMIN") throw new HttpError(403, "Administrator access required");
  return s;
}

export async function requirePatient(): Promise<PatientSession> {
  const s = await getPatientSession();
  if (!s) throw new HttpError(401, "Patient authentication required");
  return s;
}

export const COOKIE_NAMES = { CLIN_COOKIE, PATIENT_COOKIE };
