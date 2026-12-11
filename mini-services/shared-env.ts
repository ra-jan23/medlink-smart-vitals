// Minimal .env loader for standalone mini-services.
// Bun only auto-loads .env from the current working directory; these services
// run from their own folder, so we explicitly read the repo-root .env.
// SECURITY: real values live in .env (git-ignored) — never hardcode secrets here.
import { readFileSync } from "fs";
import { join } from "path";

const candidates = [
  join(import.meta.dir, "..", ".env"),       // repo root (mini-services/.env → ../)
  join(import.meta.dir, ".env"),             // service-local override
];

for (const p of candidates) {
  try {
    const raw = readFileSync(p, "utf8");
    for (const line of raw.split("\n")) {
      const m = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)\s*$/);
      if (!m) continue;
      const key = m[1];
      let val = m[2].trim();
      if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
        val = val.slice(1, -1);
      }
      if (process.env[key] === undefined) process.env[key] = val;
    }
  } catch {
    /* file missing — env vars may come from the process environment (Docker) */
  }
}

export function requireEnv(name: string, fallback?: string): string {
  const v = process.env[name];
  if (v && v.trim()) return v.trim();
  if (fallback !== undefined) return fallback;
  throw new Error(`Missing required environment variable ${name} — copy .env.example to .env at the repo root.`);
}
