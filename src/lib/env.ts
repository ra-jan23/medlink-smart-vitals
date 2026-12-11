// Central configuration.
// SECURITY: no secrets are hardcoded in the repository (assessment rule:
// "no passwords or API keys in the repo"). Every secret must come from the
// environment — copy .env.example to .env and fill in real values.
// Values that are NOT secrets (ports, URLs) keep safe defaults.
function required(name: string): string {
  const v = process.env[name];
  if (!v || !v.trim()) {
    throw new Error(
      `Missing required environment variable ${name}. ` +
      `Copy .env.example to .env and set it (never commit .env).`,
    );
  }
  return v;
}

export const SESSION_SECRET = required("SESSION_SECRET");
export const DEVICE_API_KEY = required("DEVICE_API_KEY");
export const INTERNAL_EMIT_KEY = required("INTERNAL_EMIT_KEY");
export const REALTIME_PORT = Number(process.env.REALTIME_PORT || 3102);
export const SIMULATOR_URL =
  process.env.SIMULATOR_URL || "http://localhost:3101";
export const SELF_BASE_URL = process.env.SELF_BASE_URL || "http://localhost:3000";
